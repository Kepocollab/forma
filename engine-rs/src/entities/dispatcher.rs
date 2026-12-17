//! Action Dispatcher, 10 sync/deletion rules, conflict detection, and Undo/Redo.

mod transfer;

use super::model::*;

#[allow(dead_code)]
pub fn dispatch(state: &mut WorkspaceEntities, action: EntityAction) -> ActionResult {
    dispatch_batch(state, vec![action])
}

pub fn dispatch_batch(state: &mut WorkspaceEntities, actions: Vec<EntityAction>) -> ActionResult {
    if actions.is_empty() { return ActionResult::ok(false); }
    let (pre, mut working, mut seq, mut agg) = (state.graph.clone(), state.graph.clone(), state.seq, ActionResult::ok(false));
    for action in actions {
        match try_apply(&mut working, &mut seq, action) {
            Ok(res) => {
                agg.conflicts.extend(res.conflicts);
                agg.warnings.extend(res.warnings);
                agg.created_ids.extend(res.created_ids);
            }
            Err(msg) => return ActionResult::refuse(msg),
        }
    }
    let changed = working != pre;
    if changed {
        state.history.push(pre);
        if state.history.len() > MAX_HISTORY { let cut = state.history.len() - MAX_HISTORY; state.history.drain(..cut); }
        state.redo_stack.clear();
        state.graph = working;
        state.seq = seq;
    }
    agg.mutated = changed;
    agg
}

pub fn undo(state: &mut WorkspaceEntities) -> ActionResult { step_history(state, true) }
pub fn redo(state: &mut WorkspaceEntities) -> ActionResult { step_history(state, false) }

fn step_history(state: &mut WorkspaceEntities, is_undo: bool) -> ActionResult {
    let (from, to, msg) = if is_undo {
        (&mut state.history, &mut state.redo_stack, "Nothing to undo")
    } else {
        (&mut state.redo_stack, &mut state.history, "Nothing to redo")
    };
    let Some(target) = from.pop() else {
        return ActionResult { warnings: vec![msg.into()], ..ActionResult::ok(false) };
    };
    to.push(state.graph.clone());
    if to.len() > MAX_HISTORY { to.remove(0); }
    state.graph = target;
    ActionResult::ok(true)
}

pub(super) fn created(id: String) -> ActionResult { ActionResult { created_ids: vec![id], ..ActionResult::ok(true) } }

pub(super) fn schedule_task_inner(
    g: &mut EntityGraph, seq: &mut u64, req_id: Option<String>, task_id: &str, date: &str, start: u32, end_opt: Option<u32>,
) -> Result<ActionResult, &'static str> {
    if !valid_date(date) || start >= 1440 { return Err("invalid_schedule_time"); }
    let task = g.entities.tasks.iter().find(|t| t.id == task_id).cloned().ok_or("task_not_found")?;
    let mut warnings = Vec::new();
    let end = match end_opt {
        Some(e) if e > start && e <= 1440 => e,
        Some(_) => return Err("invalid_time_range"),
        None => {
            let raw = start.saturating_add(task.estimated_minutes.unwrap_or(30).max(1));
            if raw > 1440 { warnings.push("end_min clamped to 1440".into()); 1440 } else { raw }
        }
    };
    let id = g.alloc_id(seq, "block", req_id)?;
    let conflicts = g.detect_conflicts(None, date, start, end);
    g.entities.time_blocks.push(TimeBlockEntity {
        id: id.clone(), task_id: Some(task.id), note_id: None, title: task.title,
        date: date.into(), start_min: start, end_min: end, category: task.category,
    });
    Ok(ActionResult { ok: true, mutated: true, conflicts, warnings, created_ids: vec![id] })
}

pub(super) fn try_apply(g: &mut EntityGraph, seq: &mut u64, action: EntityAction) -> Result<ActionResult, &'static str> {
    match action {
        EntityAction::CreateTask { id, title, patch } => {
            let clean = title.trim();
            if clean.is_empty() { return Err("empty_task_title"); }
            let id = g.alloc_id(seq, "task", id)?;
            g.entities.tasks.push(TaskEntity {
                id: id.clone(), title: clean.into(), status: patch.status.unwrap_or(TaskStatus::Pending),
                priority: patch.priority.unwrap_or(TaskPriority::Normal), category: patch.category.unwrap_or_default(),
                estimated_minutes: patch.estimated_minutes.unwrap_or(None), emoji: patch.emoji.unwrap_or(None), created_at: now_millis(),
            });
            Ok(created(id))
        }
        EntityAction::ToggleTask { task_id } => {
            let t = g.entities.tasks.iter_mut().find(|t| t.id == task_id).ok_or("task_not_found")?;
            t.status = if t.status == TaskStatus::Pending { TaskStatus::Done } else { TaskStatus::Pending };
            Ok(ActionResult::ok(true))
        }
        EntityAction::RenameTask { task_id, title } => {
            try_apply(g, seq, EntityAction::UpdateTask { task_id, patch: TaskPatch { title: Some(title), ..Default::default() } })
        }
        EntityAction::UpdateTask { task_id, patch } => {
            if let Some(ref title) = patch.title { if title.trim().is_empty() { return Err("empty_task_title"); } }
            let t = g.entities.tasks.iter_mut().find(|t| t.id == task_id).ok_or("task_not_found")?;
            let next_title = patch.title.as_deref().map(str::trim).map(str::to_string);
            if let Some(ref title) = next_title { t.title = title.clone(); }
            if let Some(s) = patch.status { t.status = s; }
            if let Some(p) = patch.priority { t.priority = p; }
            if let Some(ref c) = patch.category { t.category = c.clone(); }
            if let Some(m) = patch.estimated_minutes { t.estimated_minutes = m; }
            if let Some(e) = patch.emoji { t.emoji = e; }
            g.sync_task_mirrors(&task_id, next_title.as_deref(), patch.category.as_deref());
            Ok(ActionResult::ok(true))
        }
        EntityAction::DeleteTaskPermanent { task_id, confirmed } => {
            if !confirmed { return Err("Confirmation required before permanently deleting task"); }
            let before = g.entities.tasks.len();
            g.entities.tasks.retain(|t| t.id != task_id);
            if g.entities.tasks.len() == before { return Err("task_not_found"); }
            for p in &mut g.entities.notebook_pages { p.items.retain(|i| !(i.kind == NotebookItemKind::TaskRef && i.entity_id.as_deref() == Some(&task_id))); }
            for s in &mut g.entities.loose_sheets { s.page.items.retain(|i| !(i.kind == NotebookItemKind::TaskRef && i.entity_id.as_deref() == Some(&task_id))); }
            for n in &mut g.entities.notes { if n.linked_task_id.as_deref() == Some(&task_id) { n.linked_task_id = None; } }
            g.entities.time_blocks.retain_mut(|b| if b.task_id.as_deref() == Some(&task_id) {
                if b.note_id.is_some() { b.task_id = None; true } else { false }
            } else { true });
            g.visuals.layout.retain(|c| !(c.kind == LayoutKind::Tasks && c.entity_id.as_deref() == Some(&task_id)));
            Ok(ActionResult::ok(true))
        }
        EntityAction::ScheduleTask { id, task_id, date, start_min, end_min } => schedule_task_inner(g, seq, id, &task_id, &date, start_min, end_min),
        EntityAction::CreateTimeBlock { id, task_id, note_id, title, date, start_min, end_min, category } => {
            if !valid_date(&date) || start_min >= end_min || end_min > 1440 || title.trim().is_empty() { return Err("invalid_time_block"); }
            let id = g.alloc_id(seq, "block", id)?;
            let conflicts = g.detect_conflicts(None, &date, start_min, end_min);
            g.entities.time_blocks.push(TimeBlockEntity { id: id.clone(), task_id, note_id, title: title.trim().into(), date, start_min, end_min, category });
            Ok(ActionResult { conflicts, ..created(id) })
        }
        EntityAction::MoveTimeBlock { block_id, date, start_min, end_min } => {
            let idx = g.entities.time_blocks.iter().position(|b| b.id == block_id).ok_or("time_block_not_found")?;
            let (od, os, oe) = { let b = &g.entities.time_blocks[idx]; (b.date.clone(), b.start_min, b.end_min) };
            let (nd, ns) = (date.unwrap_or(od), start_min.unwrap_or(os));
            let ne = end_min.unwrap_or_else(|| ns.saturating_add(oe.saturating_sub(os)));
            if !valid_date(&nd) || ns >= ne || ne > 1440 { return Err("invalid_time_range"); }
            let conflicts = g.detect_conflicts(Some(&block_id), &nd, ns, ne);
            let b = &mut g.entities.time_blocks[idx];
            (b.date, b.start_min, b.end_min) = (nd, ns, ne);
            Ok(ActionResult { conflicts, ..ActionResult::ok(true) })
        }
        EntityAction::UpdateTimeBlock { block_id, title, category } => {
            let b = g.entities.time_blocks.iter_mut().find(|b| b.id == block_id).ok_or("time_block_not_found")?;
            if let Some(t) = title { if t.trim().is_empty() { return Err("empty_title"); } b.title = t.trim().into(); }
            if let Some(c) = category { b.category = c; }
            Ok(ActionResult::ok(true))
        }
        EntityAction::DeleteTimeBlock { block_id } => {
            let before = g.entities.time_blocks.len();
            g.entities.time_blocks.retain(|b| b.id != block_id);
            if g.entities.time_blocks.len() == before { return Err("time_block_not_found"); }
            for n in &mut g.entities.notes { if n.linked_event_id.as_deref() == Some(&block_id) { n.linked_event_id = None; } }
            Ok(ActionResult::ok(true))
        }
        EntityAction::CreateNote { id, patch } => {
            let id = g.alloc_id(seq, "note", id)?;
            g.entities.notes.push(NoteEntity {
                id: id.clone(), title: patch.title.unwrap_or_default(), content: patch.content.unwrap_or_default(),
                color: patch.color.unwrap_or_else(|| "#fef08a".into()), note_type: patch.note_type.unwrap_or(NoteType::Text),
                linked_task_id: patch.linked_task_id.unwrap_or(None), linked_event_id: patch.linked_event_id.unwrap_or(None),
                collapsed: patch.collapsed.unwrap_or(false), in_notebook: patch.in_notebook.unwrap_or(false),
            });
            Ok(created(id))
        }
        EntityAction::UpdateNote { note_id, patch } => {
            let n = g.entities.notes.iter_mut().find(|n| n.id == note_id).ok_or("note_not_found")?;
            if let Some(v) = patch.title { n.title = v; }
            if let Some(v) = patch.content { n.content = v; }
            if let Some(v) = patch.color { n.color = v; }
            if let Some(v) = patch.note_type { n.note_type = v; }
            if let Some(v) = patch.linked_task_id { n.linked_task_id = v; }
            if let Some(v) = patch.linked_event_id { n.linked_event_id = v; }
            if let Some(v) = patch.collapsed { n.collapsed = v; }
            if let Some(v) = patch.in_notebook { n.in_notebook = v; }
            Ok(ActionResult::ok(true))
        }
        EntityAction::DeleteNote { note_id } => {
            let before = g.entities.notes.len();
            g.entities.notes.retain(|n| n.id != note_id);
            if g.entities.notes.len() == before { return Err("note_not_found"); }
            g.visuals.layout.retain(|c| !(c.kind == LayoutKind::Note && c.entity_id.as_deref() == Some(&note_id)));
            for p in &mut g.entities.notebook_pages { p.items.retain(|i| !(i.kind == NotebookItemKind::NoteRef && i.entity_id.as_deref() == Some(&note_id))); }
            for b in &mut g.entities.time_blocks { if b.note_id.as_deref() == Some(&note_id) { b.note_id = None; } }
            Ok(ActionResult::ok(true))
        }
        EntityAction::CreateNotebookPage { id, title, mut items } => {
            let id = g.alloc_id(seq, "page", id)?;
            for item in &mut items { if item.id.is_empty() { item.id = g.alloc_id(seq, "item", None)?; } }
            g.entities.notebook_pages.push(NotebookPage { id: id.clone(), title, items });
            Ok(created(id))
        }
        EntityAction::RenameNotebookPage { page_id, title } => {
            g.entities.notebook_pages.iter_mut().find(|p| p.id == page_id).ok_or("page_not_found")?.title = title;
            Ok(ActionResult::ok(true))
        }
        EntityAction::AddNotebookItem { id, page_id, kind, text, entity_id, index } => {
            let id = g.alloc_id(seq, "item", id)?;
            g.insert_nb_item(&page_id, NotebookItem { id: id.clone(), kind, text, entity_id }, index)?;
            Ok(created(id))
        }
        EntityAction::UpdateNotebookItem { page_id, item_id, kind, text, entity_id } => {
            let (pi, ii) = g.find_nb_item(&page_id, &item_id)?;
            let i = &mut g.entities.notebook_pages[pi].items[ii];
            if let Some(k) = kind { i.kind = k; }
            if let Some(t) = text { i.text = t; }
            if let Some(e) = entity_id { i.entity_id = e; }
            Ok(ActionResult::ok(true))
        }
        EntityAction::UnlinkTaskFromNotebook { page_id, item_id } => {
            let (pi, ii) = g.find_nb_item(&page_id, &item_id)?;
            if g.entities.notebook_pages[pi].items[ii].kind != NotebookItemKind::TaskRef { return Err("item_not_a_task_ref"); }
            g.entities.notebook_pages[pi].items.remove(ii);
            Ok(ActionResult::ok(true))
        }
        EntityAction::DeleteNotebookItem { page_id, item_id } => {
            let (pi, ii) = g.find_nb_item(&page_id, &item_id)?;
            g.entities.notebook_pages[pi].items.remove(ii);
            Ok(ActionResult::ok(true))
        }
        EntityAction::Transfer(tr) => transfer::apply_transfer(g, seq, tr),
        EntityAction::UpdateNotebookVisuals(p) => {
            let (mut warnings, nb) = (Vec::new(), &mut g.visuals.notebook);
            if let Some(v) = p.cover_color { nb.cover_color = v; }
            if let Some(v) = p.paper_color { nb.paper_color = v; }
            if let Some(v) = p.spiral_color { nb.spiral_color = v; }
            if let Some(v) = p.paper_style { nb.paper_style = v; }
            if let Some(v) = p.title { nb.title = v; }
            if let Some(ap) = p.active_page {
                let max = g.entities.notebook_pages.len().saturating_sub(1);
                if ap > max { warnings.push("active_page clamped".into()); nb.active_page = max; } else { nb.active_page = ap; }
            }
            Ok(ActionResult { warnings, ..ActionResult::ok(true) })
        }
        EntityAction::UpdateCalendarVisuals(p) => {
            let cal = &mut g.visuals.calendar;
            if let Some(v) = p.view { cal.view = v; }
            if let Some(d) = p.selected_date { if !valid_date(&d) { return Err("invalid_date"); } cal.selected_date = d; }
            if let Some(d) = p.density { cal.density = d; }
            if let Some(c) = p.category_colors { cal.category_colors = c; }
            Ok(ActionResult::ok(true))
        }
        EntityAction::UpsertLayoutCard(card) => {
            if !valid_id(&card.id) { return Err("invalid_id"); }
            if let Some(ex) = g.visuals.layout.iter_mut().find(|c| c.id == card.id) { *ex = card; } else { g.visuals.layout.push(card); }
            Ok(ActionResult::ok(true))
        }
        EntityAction::RemoveLayoutCard { id } => {
            let before = g.visuals.layout.len(); g.visuals.layout.retain(|c| c.id != id);
            if g.visuals.layout.len() == before { return Err("layout_card_not_found"); }
            Ok(ActionResult::ok(true))
        }
        EntityAction::ReorderLayout { order } => {
            for (idx, id) in order.iter().enumerate() { if let Some(c) = g.visuals.layout.iter_mut().find(|c| &c.id == id) { c.order = idx; } }
            g.visuals.layout.sort_by_key(|c| c.order);
            Ok(ActionResult::ok(true))
        }
        sheet_action => transfer::apply_sheet(g, seq, sheet_action),
    }
}
