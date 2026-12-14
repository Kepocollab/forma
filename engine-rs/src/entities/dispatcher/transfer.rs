//! Non-destructive tear/save/drop sheets and 4-mode cross-widget semantic transfers.

use super::super::model::*;
use super::{created, schedule_task_inner, try_apply};

pub(super) fn apply_sheet(g: &mut EntityGraph, seq: &mut u64, action: EntityAction) -> Result<ActionResult, &'static str> {
    let next_z = |sheets: &[LooseSheet]| sheets.iter().map(|s| s.z).max().unwrap_or(0) + 1;
    match action {
        EntityAction::TearPage { page_id, to_saved, x, y } => {
            let idx = match page_id {
                Some(ref pid) => g.entities.notebook_pages.iter().position(|p| p.id == *pid),
                None => (g.visuals.notebook.active_page < g.entities.notebook_pages.len()).then_some(g.visuals.notebook.active_page),
            }.ok_or("page_not_found")?;
            let page = g.entities.notebook_pages.remove(idx);
            g.visuals.notebook.active_page = if g.entities.notebook_pages.is_empty() { 0 } else { g.visuals.notebook.active_page.min(g.entities.notebook_pages.len() - 1) };
            let (id, ruling) = (g.alloc_id(seq, "sheet", None)?, g.visuals.notebook.paper_style.as_str().to_string());
            if to_saved { g.entities.saved_sheets.push(SavedSheet { id: id.clone(), page, ruling, cover_color: g.visuals.notebook.cover_color.clone(), saved_at: now_millis() }); }
            else { let z = next_z(&g.entities.loose_sheets); g.entities.loose_sheets.push(LooseSheet { id: id.clone(), page, ruling, x, y, z }); }
            Ok(created(id))
        }
        EntityAction::PlaceLooseSheet { sheet_id, page, ruling, x, y, z } => {
            if let Some(ref sid) = sheet_id {
                if let Some(s) = g.entities.loose_sheets.iter_mut().find(|s| &s.id == sid) {
                    (s.x, s.y) = (x, y); if let Some(zv) = z { s.z = zv; } return Ok(ActionResult::ok(true));
                }
                if let Some(pos) = g.entities.saved_sheets.iter().position(|s| &s.id == sid) {
                    let saved = g.entities.saved_sheets.remove(pos);
                    let zv = z.unwrap_or_else(|| next_z(&g.entities.loose_sheets));
                    g.entities.loose_sheets.push(LooseSheet { id: saved.id, page: saved.page, ruling: ruling.unwrap_or(saved.ruling), x, y, z: zv });
                    return Ok(ActionResult::ok(true));
                }
            }
            let id = g.alloc_id(seq, "sheet", sheet_id)?;
            let mut p = page.unwrap_or_else(|| NotebookPage { id: String::new(), title: "Sheet".into(), items: Vec::new() });
            if p.id.is_empty() { p.id = format!("{id}-page"); }
            let zv = z.unwrap_or_else(|| next_z(&g.entities.loose_sheets));
            g.entities.loose_sheets.push(LooseSheet { id: id.clone(), page: p, ruling: ruling.unwrap_or_else(|| g.visuals.notebook.paper_style.as_str().into()), x, y, z: zv });
            Ok(created(id))
        }
        EntityAction::SaveLooseSheet { sheet_id } => {
            let pos = g.entities.loose_sheets.iter().position(|s| s.id == sheet_id).ok_or("sheet_not_found")?;
            let s = g.entities.loose_sheets.remove(pos);
            g.entities.saved_sheets.push(SavedSheet { id: s.id, page: s.page, ruling: s.ruling, cover_color: g.visuals.notebook.cover_color.clone(), saved_at: now_millis() });
            Ok(ActionResult::ok(true))
        }
        EntityAction::DropSheetOnNotebook { sheet_id, keep_copy } => {
            let mut page = if let Some(pos) = g.entities.loose_sheets.iter().position(|s| s.id == sheet_id) { g.entities.loose_sheets.remove(pos).page }
            else if let Some(pos) = g.entities.saved_sheets.iter().position(|s| s.id == sheet_id) {
                if keep_copy { g.entities.saved_sheets[pos].page.clone() } else { g.entities.saved_sheets.remove(pos).page }
            } else { return Err("sheet_not_found"); };
            let active = g.visuals.notebook.active_page;
            if active < g.entities.notebook_pages.len() && g.entities.notebook_pages[active].items.is_empty() {
                if !page.title.is_empty() { g.entities.notebook_pages[active].title = page.title; }
                g.entities.notebook_pages[active].items = page.items;
            } else {
                if page.id.is_empty() || g.entities.notebook_pages.iter().any(|p| p.id == page.id) { page.id = g.alloc_id(seq, "page", None)?; }
                g.entities.notebook_pages.push(page);
                g.visuals.notebook.active_page = g.entities.notebook_pages.len() - 1;
            }
            Ok(ActionResult::ok(true))
        }
        EntityAction::TrashSheet { sheet_id } => {
            let (l, s) = (g.entities.loose_sheets.len(), g.entities.saved_sheets.len());
            g.entities.loose_sheets.retain(|x| x.id != sheet_id);
            g.entities.saved_sheets.retain(|x| x.id != sheet_id);
            if g.entities.loose_sheets.len() == l && g.entities.saved_sheets.len() == s { return Err("sheet_not_found"); }
            Ok(ActionResult::ok(true))
        }
        _ => unreachable!(),
    }
}

pub(super) fn apply_transfer(g: &mut EntityGraph, seq: &mut u64, tr: TransferRequest) -> Result<ActionResult, &'static str> {
    let target_page = tr.target_page_id.as_deref().or_else(|| g.entities.notebook_pages.get(g.visuals.notebook.active_page).map(|p| p.id.as_str())).map(str::to_string);
    let date = tr.date.clone().unwrap_or_else(|| g.visuals.calendar.selected_date.clone());
    let start = tr.start_min.unwrap_or(540);
    match (tr.source_kind.as_str(), tr.target_kind.as_str()) {
        ("task", "notebook_page") => {
            let pid = target_page.ok_or("target_page_not_found")?;
            let task = g.entities.tasks.iter().find(|t| t.id == tr.source_id).cloned().ok_or("task_not_found")?;
            let (kind, eid, mut out) = match tr.mode {
                SemanticMode::Duplicate => {
                    let nid = g.alloc_id(seq, "task", None)?;
                    g.entities.tasks.push(TaskEntity { id: nid.clone(), created_at: now_millis(), ..task.clone() });
                    (NotebookItemKind::TaskRef, Some(nid.clone()), vec![nid])
                }
                SemanticMode::Transform => (NotebookItemKind::Bullet, tr.preserve_link.then_some(task.id), Vec::new()),
                _ => (NotebookItemKind::TaskRef, Some(task.id), Vec::new()),
            };
            let iid = g.alloc_id(seq, "item", None)?;
            g.insert_nb_item(&pid, NotebookItem { id: iid.clone(), kind, text: task.title, entity_id: eid }, tr.target_index)?;
            out.push(iid);
            Ok(ActionResult { created_ids: out, ..ActionResult::ok(true) })
        }
        ("task", "calendar") => {
            let task = g.entities.tasks.iter().find(|t| t.id == tr.source_id).cloned().ok_or("task_not_found")?;
            match tr.mode {
                SemanticMode::Duplicate => {
                    let nid = g.alloc_id(seq, "task", None)?;
                    g.entities.tasks.push(TaskEntity { id: nid.clone(), created_at: now_millis(), ..task });
                    let mut res = schedule_task_inner(g, seq, None, &nid, &date, start, tr.end_min)?;
                    res.created_ids.insert(0, nid); Ok(res)
                }
                SemanticMode::Transform => {
                    let end = tr.end_min.unwrap_or_else(|| (start + task.estimated_minutes.unwrap_or(30)).min(1440));
                    try_apply(g, seq, EntityAction::CreateTimeBlock { id: None, task_id: None, note_id: None, title: task.title, date, start_min: start, end_min: end, category: task.category })
                }
                _ => schedule_task_inner(g, seq, None, &task.id, &date, start, tr.end_min),
            }
        }
        ("task", "note") => {
            let task = g.entities.tasks.iter().find(|t| t.id == tr.source_id).cloned().ok_or("task_not_found")?;
            let link = (tr.mode != SemanticMode::Duplicate && tr.preserve_link).then_some(task.id);
            try_apply(g, seq, EntityAction::CreateNote { id: None, patch: NotePatch { title: Some(task.title), linked_task_id: Some(link), ..Default::default() } })
        }
        ("notebook_item", "notebook_page") => {
            let (spid, tpid) = (tr.source_page_id.as_deref().ok_or("missing_page_id")?, target_page.ok_or("target_page_not_found")?);
            let (pi, ii) = g.find_nb_item(spid, &tr.source_id)?;
            let item = if tr.mode == SemanticMode::Move { g.entities.notebook_pages[pi].items.remove(ii) } else { g.entities.notebook_pages[pi].items[ii].clone() };
            let id_to_use = if tr.mode == SemanticMode::Move { item.id.clone() } else { g.alloc_id(seq, "item", None)? };
            g.insert_nb_item(&tpid, NotebookItem { id: id_to_use.clone(), ..item }, tr.target_index)?;
            Ok(ActionResult { created_ids: if tr.mode == SemanticMode::Move { Vec::new() } else { vec![id_to_use] }, ..ActionResult::ok(true) })
        }
        ("notebook_item", "task") => {
            let (pi, ii) = g.find_nb_item(tr.source_page_id.as_deref().ok_or("missing_source_page_id")?, &tr.source_id)?;
            let item = g.entities.notebook_pages[pi].items[ii].clone();
            if tr.mode == SemanticMode::Link && item.kind == NotebookItemKind::TaskRef && item.entity_id.is_some() { return Ok(ActionResult::ok(false)); }
            let tid = g.alloc_id(seq, "task", None)?;
            g.entities.tasks.push(TaskEntity { id: tid.clone(), title: item.text, status: TaskStatus::Pending, priority: TaskPriority::Normal, category: String::new(), estimated_minutes: None, emoji: None, created_at: now_millis() });
            if tr.mode == SemanticMode::Move { g.entities.notebook_pages[pi].items.remove(ii); }
            else if matches!(tr.mode, SemanticMode::Link | SemanticMode::Transform) && tr.preserve_link {
                let target = &mut g.entities.notebook_pages[pi].items[ii];
                (target.kind, target.entity_id) = (NotebookItemKind::TaskRef, Some(tid.clone()));
            }
            Ok(created(tid))
        }
        ("notebook_item", "note") => {
            let (pi, ii) = g.find_nb_item(tr.source_page_id.as_deref().ok_or("missing_source_page_id")?, &tr.source_id)?;
            let item = g.entities.notebook_pages[pi].items[ii].clone();
            let res = try_apply(g, seq, EntityAction::CreateNote { id: None, patch: NotePatch { title: Some(item.text), in_notebook: Some(tr.preserve_link), ..Default::default() } })?;
            if tr.mode == SemanticMode::Move { g.entities.notebook_pages[pi].items.remove(ii); }
            else if matches!(tr.mode, SemanticMode::Link | SemanticMode::Transform) && tr.preserve_link {
                let target = &mut g.entities.notebook_pages[pi].items[ii];
                (target.kind, target.entity_id) = (NotebookItemKind::NoteRef, res.created_ids.first().cloned());
            }
            Ok(res)
        }
        ("notebook_item", "calendar") => {
            let (pi, ii) = g.find_nb_item(tr.source_page_id.as_deref().ok_or("missing_source_page_id")?, &tr.source_id)?;
            let item = g.entities.notebook_pages[pi].items[ii].clone();
            if item.kind == NotebookItemKind::TaskRef { if let Some(tid) = item.entity_id { return schedule_task_inner(g, seq, None, &tid, &date, start, tr.end_min); } }
            let end = tr.end_min.unwrap_or_else(|| (start + 30).min(1440));
            try_apply(g, seq, EntityAction::CreateTimeBlock { id: None, task_id: None, note_id: None, title: item.text, date, start_min: start, end_min: end, category: String::new() })
        }
        ("note", "notebook_page") => {
            let pid = target_page.ok_or("target_page_not_found")?;
            let note = g.entities.notes.iter().find(|n| n.id == tr.source_id).cloned().ok_or("note_not_found")?;
            let iid = g.alloc_id(seq, "item", None)?;
            let (kind, eid, title) = match tr.mode {
                SemanticMode::Duplicate => {
                    let (nid, t) = (g.alloc_id(seq, "note", None)?, note.title.clone());
                    g.entities.notes.push(NoteEntity { id: nid.clone(), in_notebook: true, linked_task_id: None, linked_event_id: None, ..note });
                    (NotebookItemKind::NoteRef, Some(nid), t)
                }
                SemanticMode::Transform => (NotebookItemKind::Text, tr.preserve_link.then_some(note.id), if note.content.is_empty() { note.title } else { note.content }),
                _ => {
                    if let Some(n) = g.entities.notes.iter_mut().find(|n| n.id == tr.source_id) { n.in_notebook = true; }
                    (NotebookItemKind::NoteRef, Some(note.id), note.title)
                }
            };
            g.insert_nb_item(&pid, NotebookItem { id: iid.clone(), kind, text: title, entity_id: eid }, tr.target_index)?;
            Ok(created(iid))
        }
        ("note", "task") => {
            let note = g.entities.notes.iter().find(|n| n.id == tr.source_id).cloned().ok_or("note_not_found")?;
            let res = try_apply(g, seq, EntityAction::CreateTask { id: None, title: if note.title.is_empty() { note.content } else { note.title }, patch: TaskPatch::default() })?;
            if tr.mode == SemanticMode::Move { g.entities.notes.retain(|n| n.id != tr.source_id); }
            else if tr.mode != SemanticMode::Duplicate && tr.preserve_link {
                if let Some(n) = g.entities.notes.iter_mut().find(|n| n.id == tr.source_id) { n.linked_task_id = res.created_ids.first().cloned(); }
            }
            Ok(res)
        }
        ("note", "calendar") => {
            let note = g.entities.notes.iter().find(|n| n.id == tr.source_id).cloned().ok_or("note_not_found")?;
            let end = tr.end_min.unwrap_or_else(|| (start + 30).min(1440));
            let res = try_apply(g, seq, EntityAction::CreateTimeBlock { id: None, task_id: None, note_id: (tr.mode != SemanticMode::Duplicate && tr.preserve_link).then_some(note.id), title: if note.title.is_empty() { note.content } else { note.title }, date, start_min: start, end_min: end, category: String::new() })?;
            if tr.mode != SemanticMode::Duplicate && tr.preserve_link {
                if let Some(n) = g.entities.notes.iter_mut().find(|n| n.id == tr.source_id) { n.linked_event_id = res.created_ids.first().cloned(); }
            }
            Ok(res)
        }
        _ => Err("unsupported_transfer"),
    }
}
