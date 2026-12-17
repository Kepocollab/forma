//! JSON action parser for Shared Entity Store API requests.

use super::codec::{
    get_field, opt_bool, opt_clear_str, opt_clear_u32, opt_i32, opt_num, opt_str, page_from_json,
    parse_cat_colors, req_str, INVALID_GRAPH,
};
use super::model::*;
use crate::json::Json;

pub const INVALID_ACTION: &str = "invalid_action";

fn parse_task_patch(v: &Json) -> Result<TaskPatch, &'static str> {
    let status = match opt_str(v, "status", "status")? {
        Some(s) => Some(TaskStatus::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
    };
    let priority = match opt_str(v, "priority", "priority")? {
        Some(s) => Some(TaskPriority::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
    };
    Ok(TaskPatch {
        title: opt_str(v, "title", "title")?, status, priority,
        category: opt_str(v, "category", "category")?,
        estimated_minutes: opt_clear_u32(v, "estimated_minutes", "estimatedMinutes")?,
        emoji: opt_clear_str(v, "emoji", "emoji")?,
    })
}

fn parse_note_patch(v: &Json) -> Result<NotePatch, &'static str> {
    let note_type = match opt_str(v, "note_type", "noteType")? {
        Some(s) => Some(NoteType::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
    };
    Ok(NotePatch {
        title: opt_str(v, "title", "title")?, content: opt_str(v, "content", "content")?,
        color: opt_str(v, "color", "color")?, note_type,
        linked_task_id: opt_clear_str(v, "linked_task_id", "linkedTaskId")?,
        linked_event_id: opt_clear_str(v, "linked_event_id", "linkedEventId")?,
        collapsed: opt_bool(v, "collapsed", "collapsed")?, in_notebook: opt_bool(v, "in_notebook", "inNotebook")?,
    })
}

pub fn parse_action(v: &Json) -> Result<EntityAction, &'static str> {
    if !matches!(v, Json::Obj(_)) { return Err(INVALID_ACTION); }
    let kind = opt_str(v, "type", "type")?.or(opt_str(v, "action", "action")?).or(opt_str(v, "kind", "kind")?).ok_or(INVALID_ACTION)?;
    let map_err = |_| INVALID_ACTION;
    match kind.as_str() {
        "create_task" | "createTask" => Ok(EntityAction::CreateTask {
            id: opt_str(v, "id", "id").map_err(map_err)?,
            title: req_str(v, "title", "title").map_err(map_err)?,
            patch: parse_task_patch(v).map_err(map_err)?,
        }),
        "toggle_task" | "toggleTask" => Ok(EntityAction::ToggleTask { task_id: req_str(v, "task_id", "taskId").map_err(map_err)? }),
        "rename_task" | "renameTask" => Ok(EntityAction::RenameTask {
            task_id: req_str(v, "task_id", "taskId").map_err(map_err)?,
            title: req_str(v, "title", "title").map_err(map_err)?,
        }),
        "update_task" | "updateTask" => Ok(EntityAction::UpdateTask {
            task_id: req_str(v, "task_id", "taskId").map_err(map_err)?,
            patch: parse_task_patch(v).map_err(map_err)?,
        }),
        "delete_task_permanent" | "deleteTaskPermanent" => Ok(EntityAction::DeleteTaskPermanent {
            task_id: req_str(v, "task_id", "taskId").map_err(map_err)?,
            confirmed: opt_bool(v, "confirmed", "confirmed").map_err(map_err)?.unwrap_or(false),
        }),
        "schedule_task" | "scheduleTask" => Ok(EntityAction::ScheduleTask {
            id: opt_str(v, "id", "id").map_err(map_err)?,
            task_id: req_str(v, "task_id", "taskId").map_err(map_err)?,
            date: req_str(v, "date", "date").map_err(map_err)?,
            start_min: opt_num::<u32>(v, "start_min", "startMin").map_err(map_err)?.ok_or(INVALID_ACTION)?,
            end_min: opt_num::<u32>(v, "end_min", "endMin").map_err(map_err)?,
        }),
        "create_time_block" | "createTimeBlock" => Ok(EntityAction::CreateTimeBlock {
            id: opt_str(v, "id", "id").map_err(map_err)?,
            task_id: opt_str(v, "task_id", "taskId").map_err(map_err)?,
            note_id: opt_str(v, "note_id", "noteId").map_err(map_err)?,
            title: req_str(v, "title", "title").map_err(map_err)?,
            date: req_str(v, "date", "date").map_err(map_err)?,
            start_min: opt_num::<u32>(v, "start_min", "startMin").map_err(map_err)?.ok_or(INVALID_ACTION)?,
            end_min: opt_num::<u32>(v, "end_min", "endMin").map_err(map_err)?.ok_or(INVALID_ACTION)?,
            category: opt_str(v, "category", "category").map_err(map_err)?.unwrap_or_default(),
        }),
        "move_time_block" | "moveTimeBlock" => Ok(EntityAction::MoveTimeBlock {
            block_id: req_str(v, "block_id", "blockId").map_err(map_err)?,
            date: opt_str(v, "date", "date").map_err(map_err)?,
            start_min: opt_num::<u32>(v, "start_min", "startMin").map_err(map_err)?,
            end_min: opt_num::<u32>(v, "end_min", "endMin").map_err(map_err)?,
        }),
        "update_time_block" | "updateTimeBlock" => Ok(EntityAction::UpdateTimeBlock {
            block_id: req_str(v, "block_id", "blockId").map_err(map_err)?,
            title: opt_str(v, "title", "title").map_err(map_err)?,
            category: opt_str(v, "category", "category").map_err(map_err)?,
        }),
        "delete_time_block" | "deleteTimeBlock" => Ok(EntityAction::DeleteTimeBlock { block_id: req_str(v, "block_id", "blockId").map_err(map_err)? }),
        "create_note" | "createNote" => Ok(EntityAction::CreateNote {
            id: opt_str(v, "id", "id").map_err(map_err)?, patch: parse_note_patch(v).map_err(map_err)?,
        }),
        "update_note" | "updateNote" => Ok(EntityAction::UpdateNote {
            note_id: req_str(v, "note_id", "noteId").map_err(map_err)?, patch: parse_note_patch(v).map_err(map_err)?,
        }),
        "delete_note" | "deleteNote" => Ok(EntityAction::DeleteNote { note_id: req_str(v, "note_id", "noteId").map_err(map_err)? }),
        "create_notebook_page" | "createNotebookPage" => {
            let items = match v.get("items") {
                None | Some(Json::Null) => Vec::new(),
                Some(Json::Arr(rows)) => rows.iter().map(super::codec::item_from_json).collect::<Result<Vec<_>, _>>().map_err(map_err)?,
                Some(_) => return Err(INVALID_ACTION),
            };
            Ok(EntityAction::CreateNotebookPage {
                id: opt_str(v, "id", "id").map_err(map_err)?,
                title: opt_str(v, "title", "title").map_err(map_err)?.unwrap_or_else(|| "Untitled".into()),
                items,
            })
        }
        "rename_notebook_page" | "renameNotebookPage" => Ok(EntityAction::RenameNotebookPage {
            page_id: req_str(v, "page_id", "pageId").map_err(map_err)?,
            title: req_str(v, "title", "title").map_err(map_err)?,
        }),
        "add_notebook_item" | "addNotebookItem" => {
            let allow_kind = v.get("type").is_some() || v.get("action").is_some();
            let kind_str = opt_str(v, "item_kind", "itemKind").map_err(map_err)?
                .or(opt_str(v, "item_type", "itemType").map_err(map_err)?)
                .or_else(|| if allow_kind { opt_str(v, "kind", "kind").ok().flatten() } else { None })
                .unwrap_or_else(|| "text".into());
            Ok(EntityAction::AddNotebookItem {
                id: opt_str(v, "id", "id").map_err(map_err)?,
                page_id: req_str(v, "page_id", "pageId").map_err(map_err)?,
                kind: NotebookItemKind::from_str(&kind_str).ok_or(INVALID_ACTION)?,
                text: opt_str(v, "text", "text").map_err(map_err)?.unwrap_or_default(),
                entity_id: opt_str(v, "entity_id", "entityId").map_err(map_err)?,
                index: opt_num::<usize>(v, "index", "index").map_err(map_err)?,
            })
        }
        "update_notebook_item" | "updateNotebookItem" => {
            let allow_kind = v.get("type").is_some() || v.get("action").is_some();
            let raw_kind = opt_str(v, "item_kind", "itemKind").map_err(map_err)?
                .or_else(|| if allow_kind { opt_str(v, "kind", "kind").ok().flatten() } else { None });
            let item_kind = match raw_kind {
                Some(s) => Some(NotebookItemKind::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
            };
            Ok(EntityAction::UpdateNotebookItem {
                page_id: req_str(v, "page_id", "pageId").map_err(map_err)?,
                item_id: req_str(v, "item_id", "itemId").map_err(map_err)?,
                kind: item_kind, text: opt_str(v, "text", "text").map_err(map_err)?,
                entity_id: opt_clear_str(v, "entity_id", "entityId").map_err(map_err)?,
            })
        }
        "unlink_task_from_notebook" | "unlinkTaskFromNotebook" => Ok(EntityAction::UnlinkTaskFromNotebook {
            page_id: req_str(v, "page_id", "pageId").map_err(map_err)?,
            item_id: req_str(v, "item_id", "itemId").map_err(map_err)?,
        }),
        "delete_notebook_item" | "deleteNotebookItem" => Ok(EntityAction::DeleteNotebookItem {
            page_id: req_str(v, "page_id", "pageId").map_err(map_err)?,
            item_id: req_str(v, "item_id", "itemId").map_err(map_err)?,
        }),
        "transfer" => Ok(EntityAction::Transfer(TransferRequest {
            mode: SemanticMode::from_str(&opt_str(v, "mode", "mode").map_err(map_err)?.unwrap_or_else(|| "link".into())).ok_or(INVALID_ACTION)?,
            source_kind: req_str(v, "source_kind", "sourceKind").map_err(map_err)?,
            source_id: req_str(v, "source_id", "sourceId").map_err(map_err)?,
            source_page_id: opt_str(v, "source_page_id", "sourcePageId").map_err(map_err)?,
            target_kind: req_str(v, "target_kind", "targetKind").map_err(map_err)?,
            target_page_id: opt_str(v, "target_page_id", "targetPageId").map_err(map_err)?,
            target_index: opt_num::<usize>(v, "target_index", "targetIndex").map_err(map_err)?,
            date: opt_str(v, "date", "date").map_err(map_err)?,
            start_min: opt_num::<u32>(v, "start_min", "startMin").map_err(map_err)?,
            end_min: opt_num::<u32>(v, "end_min", "endMin").map_err(map_err)?,
            preserve_link: opt_bool(v, "preserve_link", "preserveLink").map_err(map_err)?.unwrap_or(true),
        })),
        "tear_page" | "tearPage" => {
            let to_saved = opt_bool(v, "to_saved", "toSaved").map_err(map_err)?
                .unwrap_or_else(|| opt_str(v, "to", "to").ok().flatten().as_deref() == Some("saved"));
            Ok(EntityAction::TearPage {
                page_id: opt_str(v, "page_id", "pageId").map_err(map_err)?, to_saved,
                x: opt_i32(v, "x", "x").map_err(map_err)?.unwrap_or(40),
                y: opt_i32(v, "y", "y").map_err(map_err)?.unwrap_or(40),
            })
        }
        "place_loose_sheet" | "placeLooseSheet" => {
            let page = match v.get("page") { None | Some(Json::Null) => None, Some(p) => Some(page_from_json(p).map_err(map_err)?) };
            Ok(EntityAction::PlaceLooseSheet {
                sheet_id: opt_str(v, "sheet_id", "sheetId").map_err(map_err)?, page,
                ruling: opt_str(v, "ruling", "ruling").map_err(map_err)?,
                x: opt_i32(v, "x", "x").map_err(map_err)?.unwrap_or(40),
                y: opt_i32(v, "y", "y").map_err(map_err)?.unwrap_or(40),
                z: opt_num::<u32>(v, "z", "z").map_err(map_err)?,
            })
        }
        "save_loose_sheet" | "saveLooseSheet" => Ok(EntityAction::SaveLooseSheet { sheet_id: req_str(v, "sheet_id", "sheetId").map_err(map_err)? }),
        "drop_sheet_on_notebook" | "dropSheetOnNotebook" => Ok(EntityAction::DropSheetOnNotebook {
            sheet_id: req_str(v, "sheet_id", "sheetId").map_err(map_err)?,
            keep_copy: opt_bool(v, "keep_copy", "keepCopy").map_err(map_err)?.unwrap_or(false),
        }),
        "trash_sheet" | "trashSheet" => Ok(EntityAction::TrashSheet { sheet_id: req_str(v, "sheet_id", "sheetId").map_err(map_err)? }),
        "update_notebook_visuals" | "updateNotebookVisuals" => {
            let paper_style = match opt_str(v, "paper_style", "paperStyle").map_err(map_err)? {
                Some(s) => Some(PaperStyle::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
            };
            Ok(EntityAction::UpdateNotebookVisuals(NotebookVisualPatch {
                cover_color: opt_str(v, "cover_color", "coverColor").map_err(map_err)?,
                paper_color: opt_str(v, "paper_color", "paperColor").map_err(map_err)?,
                spiral_color: opt_str(v, "spiral_color", "spiralColor").map_err(map_err)?,
                paper_style, active_page: opt_num::<usize>(v, "active_page", "activePage").map_err(map_err)?,
                title: opt_str(v, "title", "title").map_err(map_err)?,
            }))
        }
        "update_calendar_visuals" | "updateCalendarVisuals" => {
            let view = match opt_str(v, "view", "view").map_err(map_err)? {
                Some(s) => Some(CalendarView::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
            };
            let density = match opt_str(v, "density", "density").map_err(map_err)? {
                Some(s) => Some(CalendarDensity::from_str(&s).ok_or(INVALID_ACTION)?), None => None,
            };
            let cat = get_field(v, "category_colors", "categoryColors").map(|val| parse_cat_colors(Some(val))).transpose().map_err(map_err)?;
            Ok(EntityAction::UpdateCalendarVisuals(CalendarVisualPatch {
                view, selected_date: opt_str(v, "selected_date", "selectedDate").map_err(map_err)?, density, category_colors: cat,
            }))
        }
        "upsert_layout_card" | "upsertLayoutCard" => {
            let allow_kind = v.get("type").is_some() || v.get("action").is_some();
            let raw_kind = req_str(v, "card_kind", "cardKind")
                .or_else(|_| req_str(v, "card_type", "cardType"))
                .or_else(|_| if allow_kind { req_str(v, "kind", "kind") } else { Err(INVALID_GRAPH) })
                .map_err(map_err)?;
            Ok(EntityAction::UpsertLayoutCard(LayoutCard {
                id: req_str(v, "id", "id").map_err(map_err)?,
                kind: LayoutKind::from_str(&raw_kind).ok_or(INVALID_ACTION)?,
                entity_id: opt_str(v, "entity_id", "entityId").map_err(map_err)?,
                size: LayoutSize::from_str(&opt_str(v, "size", "size").map_err(map_err)?.unwrap_or_else(|| "M".into())).ok_or(INVALID_ACTION)?,
                order: opt_num::<usize>(v, "order", "order").map_err(map_err)?.unwrap_or(0),
                visible: opt_bool(v, "visible", "visible").map_err(map_err)?.unwrap_or(true),
            }))
        }
        "remove_layout_card" | "removeLayoutCard" => Ok(EntityAction::RemoveLayoutCard { id: req_str(v, "id", "id").map_err(map_err)? }),
        "reorder_layout" | "reorderLayout" => match v.get("order") {
            Some(Json::Arr(items)) => Ok(EntityAction::ReorderLayout {
                order: items.iter().map(|i| i.as_str().map(str::to_string).ok_or(INVALID_ACTION)).collect::<Result<Vec<_>, _>>()?,
            }),
            _ => Err(INVALID_GRAPH).map_err(map_err),
        },
        _ => Err(INVALID_ACTION),
    }
}
