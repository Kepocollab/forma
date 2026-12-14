//! Unit and integration tests for Shared Entity Store rules, modes, scheduling, and sheets.

mod http_and_persist;

use super::dispatcher::{dispatch, redo, undo};
use super::model::*;

fn state() -> WorkspaceEntities { WorkspaceEntities::default() }

fn add_task(st: &mut WorkspaceEntities, id: &str, title: &str, est: Option<u32>, cat: &str) {
    let r = dispatch(st, EntityAction::CreateTask {
        id: Some(id.into()), title: title.into(),
        patch: TaskPatch { category: Some(cat.into()), estimated_minutes: Some(est), ..Default::default() },
    });
    assert!(r.ok);
}

fn add_page(st: &mut WorkspaceEntities, id: &str, title: &str) {
    assert!(dispatch(st, EntityAction::CreateNotebookPage { id: Some(id.into()), title: title.into(), items: Vec::new() }).ok);
}

#[test]
fn rules_1_to_6_single_source_sync_unlink_and_schedule_completion() {
    let mut st = state();
    add_task(&mut st, "t1", "Write spec", Some(90), "work");
    add_page(&mut st, "p1", "Today");
    assert!(dispatch(&mut st, EntityAction::Transfer(TransferRequest {
        mode: SemanticMode::Link, source_kind: "task".into(), source_id: "t1".into(), source_page_id: None,
        target_kind: "notebook_page".into(), target_page_id: Some("p1".into()), target_index: None,
        date: None, start_min: None, end_min: None, preserve_link: true,
    })).ok);
    assert_eq!(st.graph.entities.tasks.len(), 1);
    let item_id = st.graph.entities.notebook_pages[0].items[0].id.clone();

    // Multiple blocks per single task + default estimated_minutes (90m)
    let b1 = dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b1".into()), task_id: "t1".into(), date: "2026-12-14".into(), start_min: 540, end_min: None });
    let b2 = dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b2".into()), task_id: "t1".into(), date: "2026-12-14".into(), start_min: 780, end_min: Some(840) });
    assert!(b1.conflicts.is_empty() && b2.conflicts.is_empty());
    assert_eq!(st.graph.entities.time_blocks[0].end_min, 630);
    assert_eq!(st.graph.entities.tasks.len(), 1);

    // Rule 2: rename task mirrors onto linked blocks and task_ref
    assert!(dispatch(&mut st, EntityAction::RenameTask { task_id: "t1".into(), title: "Write final spec".into() }).ok);
    assert_eq!(st.graph.entities.time_blocks[0].title, "Write final spec");
    assert_eq!(st.graph.entities.time_blocks[1].title, "Write final spec");
    assert_eq!(st.graph.entities.notebook_pages[0].items[0].text, "Write final spec");

    // Rule 1 & 5: toggle_task flips single task; scheduled blocks stay visible
    assert!(dispatch(&mut st, EntityAction::ToggleTask { task_id: "t1".into() }).ok);
    assert_eq!(st.graph.entities.tasks[0].status, TaskStatus::Done);
    assert_eq!(st.graph.entities.time_blocks.len(), 2);

    // Rule 6: moving calendar selected_date past blocks never auto-completes pending tasks
    add_task(&mut st, "t2", "Review PR", None, "work");
    assert!(dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b3".into()), task_id: "t2".into(), date: "2026-12-01".into(), start_min: 600, end_min: None }).ok);
    assert_eq!(st.graph.entities.time_blocks[2].end_min, 630); // default 30m
    assert!(dispatch(&mut st, EntityAction::UpdateCalendarVisuals(CalendarVisualPatch { selected_date: Some("2026-12-20".into()), ..Default::default() })).ok);
    assert_eq!(st.graph.entities.tasks[1].status, TaskStatus::Pending);

    // Rule 3: unlink_task_from_notebook removes ONLY task_ref
    assert!(dispatch(&mut st, EntityAction::UnlinkTaskFromNotebook { page_id: "p1".into(), item_id }).ok);
    assert!(st.graph.entities.notebook_pages[0].items.is_empty());
    assert_eq!(st.graph.entities.tasks.len(), 2);
    assert_eq!(st.graph.entities.time_blocks.len(), 3);

    // Rule 4: delete 1 of 2 time blocks keeps task scheduled; deleting 2nd unschedules without deleting task
    assert!(dispatch(&mut st, EntityAction::DeleteTimeBlock { block_id: "b1".into() }).ok);
    assert!(st.graph.is_task_scheduled("t1"));
    assert!(dispatch(&mut st, EntityAction::DeleteTimeBlock { block_id: "b2".into() }).ok);
    assert!(!st.graph.is_task_scheduled("t1"));
    assert!(st.graph.entities.tasks.iter().any(|t| t.id == "t1"));
}

#[test]
fn rules_7_to_10_deletion_confirmation_visual_isolation_and_category_sync() {
    let mut st = state();
    add_task(&mut st, "t1", "Focus", Some(60), "deep");
    add_page(&mut st, "p1", "Inbox");
    assert!(dispatch(&mut st, EntityAction::AddNotebookItem {
        id: Some("ref1".into()), page_id: "p1".into(), kind: NotebookItemKind::TaskRef,
        text: "Focus".into(), entity_id: Some("t1".into()), index: None,
    }).ok);
    assert!(dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b_task".into()), task_id: "t1".into(), date: "2026-12-14".into(), start_min: 540, end_min: None }).ok);

    // Rule 10: update_task mirrors category immediately onto linked blocks
    assert!(dispatch(&mut st, EntityAction::UpdateTask {
        task_id: "t1".into(),
        patch: TaskPatch { category: Some("design".into()), priority: Some(TaskPriority::High), estimated_minutes: Some(Some(45)), emoji: Some(Some("🎨".into())), ..Default::default() },
    }).ok);
    assert_eq!(st.graph.entities.time_blocks[0].category, "design");
    assert_eq!(st.graph.entities.tasks[0].priority, TaskPriority::High);
    assert_eq!(st.graph.entities.tasks[0].emoji.as_deref(), Some("🎨"));

    // Rule 7: delete_note deletes ONLY note and its layout card; linked task & event stay intact
    assert!(dispatch(&mut st, EntityAction::CreateNote {
        id: Some("n1".into()),
        patch: NotePatch { title: Some("Idea".into()), linked_task_id: Some(Some("t1".into())), linked_event_id: Some(Some("b_task".into())), ..Default::default() },
    }).ok);
    assert!(dispatch(&mut st, EntityAction::UpsertLayoutCard(LayoutCard {
        id: "card-n1".into(), kind: LayoutKind::Note, entity_id: Some("n1".into()), size: LayoutSize::M, order: 0, visible: true,
    })).ok);
    assert!(dispatch(&mut st, EntityAction::DeleteNote { note_id: "n1".into() }).ok);
    assert!(st.graph.entities.notes.is_empty());
    assert!(st.graph.visuals.layout.is_empty());
    assert_eq!(st.graph.entities.tasks.len(), 1);
    assert_eq!(st.graph.entities.time_blocks.len(), 1);

    // Rule 9: update_notebook_visuals never touches entities
    let entities_before = st.graph.entities.clone();
    assert!(dispatch(&mut st, EntityAction::UpdateNotebookVisuals(NotebookVisualPatch {
        cover_color: Some("#112233".into()), paper_style: Some(PaperStyle::Grid), ..Default::default()
    })).ok);
    assert_eq!(st.graph.entities, entities_before);
    assert_eq!(st.graph.visuals.notebook.paper_style, PaperStyle::Grid);

    // Rule 8: delete_task_permanent requires confirmed == true
    let refused = dispatch(&mut st, EntityAction::DeleteTaskPermanent { task_id: "t1".into(), confirmed: false });
    assert!(!refused.ok && !refused.warnings.is_empty());
    assert_eq!(st.graph.entities.tasks.len(), 1);

    assert!(dispatch(&mut st, EntityAction::DeleteTaskPermanent { task_id: "t1".into(), confirmed: true }).ok);
    assert!(st.graph.entities.tasks.is_empty());
    assert!(st.graph.entities.time_blocks.is_empty());
    assert!(st.graph.entities.notebook_pages[0].items.is_empty());
}

#[test]
fn semantic_modes_and_conflict_detection_never_move_existing_events() {
    let mut st = state();
    add_task(&mut st, "t1", "Original", Some(60), "ops");
    add_page(&mut st, "p1", "Page 1");
    add_page(&mut st, "p2", "Page 2");
    assert!(dispatch(&mut st, EntityAction::AddNotebookItem {
        id: Some("txt1".into()), page_id: "p1".into(), kind: NotebookItemKind::Bullet, text: "Draft launch".into(), entity_id: None, index: None,
    }).ok);

    // Transform notebook text -> task (preserving link)
    let tr = dispatch(&mut st, EntityAction::Transfer(TransferRequest {
        mode: SemanticMode::Transform, source_kind: "notebook_item".into(), source_id: "txt1".into(), source_page_id: Some("p1".into()),
        target_kind: "task".into(), target_page_id: None, target_index: None, date: None, start_min: None, end_min: None, preserve_link: true,
    }));
    assert!(tr.ok);
    assert_eq!(st.graph.entities.notebook_pages[0].items[0].kind, NotebookItemKind::TaskRef);
    let created_tid = tr.created_ids[0].clone();

    // Move task_ref to p2 while keeping TaskEntity & adding another ref on p1 via Link
    assert!(dispatch(&mut st, EntityAction::Transfer(TransferRequest {
        mode: SemanticMode::Link, source_kind: "task".into(), source_id: "t1".into(), source_page_id: None,
        target_kind: "notebook_page".into(), target_page_id: Some("p1".into()), target_index: None,
        date: None, start_min: None, end_min: None, preserve_link: true,
    })).ok);
    assert!(dispatch(&mut st, EntityAction::Transfer(TransferRequest {
        mode: SemanticMode::Move, source_kind: "notebook_item".into(), source_id: "txt1".into(), source_page_id: Some("p1".into()),
        target_kind: "notebook_page".into(), target_page_id: Some("p2".into()), target_index: None,
        date: None, start_min: None, end_min: None, preserve_link: true,
    })).ok);
    assert_eq!(st.graph.entities.notebook_pages[0].items.len(), 1);
    assert_eq!(st.graph.entities.notebook_pages[1].items[0].entity_id.as_deref(), Some(created_tid.as_str()));

    // Duplicate task creates independent clone
    let dup = dispatch(&mut st, EntityAction::Transfer(TransferRequest {
        mode: SemanticMode::Duplicate, source_kind: "task".into(), source_id: "t1".into(), source_page_id: None,
        target_kind: "calendar".into(), target_page_id: None, target_index: None,
        date: Some("2026-12-14".into()), start_min: Some(600), end_min: None, preserve_link: false,
    }));
    assert!(dup.ok && dup.created_ids.len() == 2);
    assert!(dispatch(&mut st, EntityAction::RenameTask { task_id: "t1".into(), title: "Changed".into() }).ok);
    assert_eq!(st.graph.entities.time_blocks[0].title, "Original"); // independent clone!

    // Overlap conflict detection without moving existing block (600..660)
    let touch = dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b_touch".into()), task_id: "t1".into(), date: "2026-12-14".into(), start_min: 660, end_min: Some(720) });
    assert!(touch.conflicts.is_empty());
    let overlap = dispatch(&mut st, EntityAction::ScheduleTask { id: Some("b_over".into()), task_id: "t1".into(), date: "2026-12-14".into(), start_min: 630, end_min: Some(690) });
    assert_eq!(overlap.conflicts.len(), 2);
    assert_eq!(st.graph.entities.time_blocks[0].start_min, 600);
    assert_eq!(st.graph.entities.time_blocks[1].start_min, 660);
}

#[test]
fn non_destructive_tear_save_and_drop_on_notebook() {
    let mut st = state();
    add_page(&mut st, "p_empty", "Blank");
    add_page(&mut st, "p_full", "Full");
    assert!(dispatch(&mut st, EntityAction::AddNotebookItem {
        id: Some("i1".into()), page_id: "p_full".into(), kind: NotebookItemKind::Text, text: "Keep me".into(), entity_id: None, index: None,
    }).ok);

    // Tear p_full -> loose -> save -> drop onto p_empty populates p_empty
    let torn = dispatch(&mut st, EntityAction::TearPage { page_id: Some("p_full".into()), to_saved: false, x: 120, y: 80 });
    let sheet_id = torn.created_ids[0].clone();
    assert!(dispatch(&mut st, EntityAction::SaveLooseSheet { sheet_id: sheet_id.clone() }).ok);
    assert_eq!(st.graph.entities.saved_sheets.len(), 1);
    assert!(dispatch(&mut st, EntityAction::DropSheetOnNotebook { sheet_id, keep_copy: true }).ok);
    assert_eq!(st.graph.entities.notebook_pages.len(), 1);
    assert_eq!(st.graph.entities.notebook_pages[0].items[0].text, "Keep me");

    // Dropping when active page ALREADY has content NEVER overwrites it — inserts & selects new page
    let placed = dispatch(&mut st, EntityAction::PlaceLooseSheet {
        sheet_id: Some("s_new".into()),
        page: Some(NotebookPage { id: "sp".into(), title: "Dropped".into(), items: vec![NotebookItem { id: "di".into(), kind: NotebookItemKind::Bullet, text: "New item".into(), entity_id: None }] }),
        ruling: None, x: 10, y: 20, z: None,
    });
    assert!(placed.ok);
    assert!(dispatch(&mut st, EntityAction::DropSheetOnNotebook { sheet_id: "s_new".into(), keep_copy: false }).ok);
    assert_eq!(st.graph.entities.notebook_pages.len(), 2);
    assert_eq!(st.graph.visuals.notebook.active_page, 1);
    assert_eq!(st.graph.entities.notebook_pages[0].items[0].text, "Keep me");
    assert_eq!(st.graph.entities.notebook_pages[1].items[0].text, "New item");
    assert!(dispatch(&mut st, EntityAction::TrashSheet { sheet_id: torn.created_ids[0].clone() }).ok);
    assert!(st.graph.entities.saved_sheets.is_empty());
    let _ = (undo(&mut st), redo(&mut st));
}

#[test]
fn permanent_task_delete_unlinks_note_shared_block_and_move_block_checks_conflicts() {
    let mut st = state();
    add_task(&mut st, "t1", "Shared", Some(60), "ops");
    assert!(dispatch(&mut st, EntityAction::CreateNote {
        id: Some("n1".into()), patch: NotePatch { title: Some("Meeting".into()), ..Default::default() },
    }).ok);
    assert!(dispatch(&mut st, EntityAction::CreateTimeBlock {
        id: Some("b_shared".into()), task_id: Some("t1".into()), note_id: Some("n1".into()),
        title: "Shared".into(), date: "2026-12-14".into(), start_min: 540, end_min: 600, category: "ops".into(),
    }).ok);
    assert!(dispatch(&mut st, EntityAction::CreateTimeBlock {
        id: Some("b_other".into()), task_id: None, note_id: None,
        title: "Standup".into(), date: "2026-12-14".into(), start_min: 660, end_min: 690, category: "team".into(),
    }).ok);

    // Moving b_shared into b_other flags conflict without moving b_other
    let mv = dispatch(&mut st, EntityAction::MoveTimeBlock {
        block_id: "b_shared".into(), date: None, start_min: Some(645), end_min: None,
    });
    assert_eq!(mv.conflicts.len(), 1);
    assert_eq!(st.graph.entities.time_blocks[1].start_min, 660);

    // Deleting t1 permanently keeps b_shared (because note_id is Some) with task_id = None
    assert!(dispatch(&mut st, EntityAction::DeleteTaskPermanent { task_id: "t1".into(), confirmed: true }).ok);
    assert!(st.graph.entities.tasks.is_empty());
    assert_eq!(st.graph.entities.time_blocks.len(), 2);
    assert_eq!(st.graph.entities.time_blocks[0].task_id, None);
    assert_eq!(st.graph.entities.time_blocks[0].note_id.as_deref(), Some("n1"));
}
