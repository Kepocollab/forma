//! Zero-crate JSON codec and atomic disk persistence for Shared Entity Store.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use super::model::*;
use crate::json::Json;

const STORE_FILE: &str = "entities.json";
const STORE_TEMP: &str = "entities.json.tmp";
const MAX_STORE_BYTES: usize = 16 * 1024 * 1024;
pub const INVALID_GRAPH: &str = "invalid_entity_graph";
pub const STORAGE_ERR: &str = "storage_unavailable";

pub fn load_store(dir: &Path) -> BTreeMap<String, WorkspaceEntities> {
    let Ok(text) = fs::read_to_string(dir.join(STORE_FILE)) else { return BTreeMap::new(); };
    let Ok(Json::Obj(entries)) = Json::parse(&text) else { return BTreeMap::new(); };
    let mut map = BTreeMap::new();
    for (id, value) in entries {
        if valid_id(&id) {
            if let Ok(graph) = graph_from_json(&value) {
                map.insert(id, WorkspaceEntities::from_graph(graph));
            }
        }
    }
    map
}

pub fn persist_store(dir: &Path, map: &BTreeMap<String, WorkspaceEntities>) -> Result<(), &'static str> {
    let entries: Vec<(String, Json)> = map.iter().map(|(id, ws)| (id.clone(), graph_to_json(&ws.graph))).collect();
    let payload = Json::Obj(entries).to_json_string();
    if payload.len() > MAX_STORE_BYTES { return Err(STORAGE_ERR); }
    fs::create_dir_all(dir).map_err(|_| STORAGE_ERR)?;
    let (temp, target) = (dir.join(STORE_TEMP), dir.join(STORE_FILE));
    fs::write(&temp, payload.as_bytes()).map_err(|_| STORAGE_ERR)?;
    fs::rename(&temp, &target).map_err(|_| STORAGE_ERR)
}

pub fn get_field<'a>(obj: &'a Json, snake: &str, camel: &str) -> Option<&'a Json> {
    obj.get(snake).or_else(|| if snake == camel { None } else { obj.get(camel) })
}

pub fn req_str(obj: &Json, snake: &str, camel: &str) -> Result<String, &'static str> {
    get_field(obj, snake, camel).and_then(Json::as_str).map(str::to_string).ok_or(INVALID_GRAPH)
}

pub fn opt_str(obj: &Json, snake: &str, camel: &str) -> Result<Option<String>, &'static str> {
    match get_field(obj, snake, camel) {
        None | Some(Json::Null) => Ok(None),
        Some(Json::Str(s)) => Ok(Some(s.clone())),
        Some(_) => Err(INVALID_GRAPH),
    }
}

pub fn opt_clear_str(obj: &Json, snake: &str, camel: &str) -> Result<Option<Option<String>>, &'static str> {
    match get_field(obj, snake, camel) {
        None => Ok(None), Some(Json::Null) => Ok(Some(None)),
        Some(Json::Str(s)) => Ok(Some(Some(s.clone()))), Some(_) => Err(INVALID_GRAPH),
    }
}

pub fn opt_bool(obj: &Json, snake: &str, camel: &str) -> Result<Option<bool>, &'static str> {
    match get_field(obj, snake, camel) {
        None | Some(Json::Null) => Ok(None), Some(Json::Bool(b)) => Ok(Some(*b)), Some(_) => Err(INVALID_GRAPH),
    }
}

fn whole(v: &Json) -> Option<u64> {
    match v { Json::Num(n) if n.is_finite() && *n >= 0.0 && n.fract() == 0.0 => Some(*n as u64), _ => None }
}

pub fn opt_num<T: TryFrom<u64>>(obj: &Json, snake: &str, camel: &str) -> Result<Option<T>, &'static str> {
    match get_field(obj, snake, camel) {
        None | Some(Json::Null) => Ok(None),
        Some(v) => whole(v).and_then(|n| T::try_from(n).ok()).map(Some).ok_or(INVALID_GRAPH),
    }
}

pub fn opt_clear_u32(obj: &Json, snake: &str, camel: &str) -> Result<Option<Option<u32>>, &'static str> {
    match get_field(obj, snake, camel) {
        None => Ok(None), Some(Json::Null) => Ok(Some(None)),
        Some(v) => whole(v).and_then(|n| u32::try_from(n).ok()).map(|x| Some(Some(x))).ok_or(INVALID_GRAPH),
    }
}

pub fn opt_i32(obj: &Json, snake: &str, camel: &str) -> Result<Option<i32>, &'static str> {
    match get_field(obj, snake, camel) {
        None | Some(Json::Null) => Ok(None),
        Some(Json::Num(n)) if n.is_finite() && n.fract() == 0.0 && *n >= i32::MIN as f64 && *n <= i32::MAX as f64 => Ok(Some(*n as i32)),
        Some(_) => Err(INVALID_GRAPH),
    }
}

fn opt_str_json(value: &Option<String>) -> Json { value.as_ref().map_or(Json::Null, |s| Json::Str(s.clone())) }
fn opt_u32_json(value: Option<u32>) -> Json { value.map_or(Json::Null, |n| Json::Num(f64::from(n))) }

fn item_to_json(i: &NotebookItem) -> Json {
    Json::Obj(vec![("id".into(), Json::Str(i.id.clone())), ("kind".into(), Json::Str(i.kind.as_str().into())),
        ("text".into(), Json::Str(i.text.clone())), ("entity_id".into(), opt_str_json(&i.entity_id))])
}

pub fn item_from_json(v: &Json) -> Result<NotebookItem, &'static str> {
    if !matches!(v, Json::Obj(_)) { return Err(INVALID_GRAPH); }
    let kind_raw = opt_str(v, "kind", "kind")?.unwrap_or_else(|| "text".into());
    Ok(NotebookItem {
        id: opt_str(v, "id", "id")?.unwrap_or_default(),
        kind: NotebookItemKind::from_str(&kind_raw).ok_or(INVALID_GRAPH)?,
        text: opt_str(v, "text", "text")?.unwrap_or_default(),
        entity_id: opt_str(v, "entity_id", "entityId")?,
    })
}

fn page_to_json(p: &NotebookPage) -> Json {
    Json::Obj(vec![("id".into(), Json::Str(p.id.clone())), ("title".into(), Json::Str(p.title.clone())),
        ("items".into(), Json::Arr(p.items.iter().map(item_to_json).collect()))])
}

pub fn page_from_json(v: &Json) -> Result<NotebookPage, &'static str> {
    if !matches!(v, Json::Obj(_)) { return Err(INVALID_GRAPH); }
    let items = match v.get("items") {
        None | Some(Json::Null) => Vec::new(),
        Some(Json::Arr(rows)) => rows.iter().map(item_from_json).collect::<Result<Vec<_>, _>>()?,
        Some(_) => return Err(INVALID_GRAPH),
    };
    Ok(NotebookPage { id: opt_str(v, "id", "id")?.unwrap_or_default(), title: opt_str(v, "title", "title")?.unwrap_or_default(), items })
}

fn arr_map<T>(obj: &Json, snake: &str, camel: &str, f: fn(&Json) -> Result<T, &'static str>) -> Result<Vec<T>, &'static str> {
    match get_field(obj, snake, camel) {
        None | Some(Json::Null) => Ok(Vec::new()),
        Some(Json::Arr(rows)) => rows.iter().map(f).collect(),
        Some(_) => Err(INVALID_GRAPH),
    }
}

pub fn graph_to_json(g: &EntityGraph) -> Json {
    let (e, v) = (&g.entities, &g.visuals);
    let tasks = e.tasks.iter().map(|t| Json::Obj(vec![
        ("id".into(), Json::Str(t.id.clone())), ("title".into(), Json::Str(t.title.clone())),
        ("status".into(), Json::Str(t.status.as_str().into())), ("priority".into(), Json::Str(t.priority.as_str().into())),
        ("category".into(), Json::Str(t.category.clone())), ("estimated_minutes".into(), opt_u32_json(t.estimated_minutes)),
        ("emoji".into(), opt_str_json(&t.emoji)), ("created_at".into(), Json::Num(t.created_at as f64)),
    ])).collect();
    let blocks = e.time_blocks.iter().map(|b| Json::Obj(vec![
        ("id".into(), Json::Str(b.id.clone())), ("task_id".into(), opt_str_json(&b.task_id)),
        ("note_id".into(), opt_str_json(&b.note_id)), ("title".into(), Json::Str(b.title.clone())),
        ("date".into(), Json::Str(b.date.clone())), ("start_min".into(), Json::Num(f64::from(b.start_min))),
        ("end_min".into(), Json::Num(f64::from(b.end_min))), ("category".into(), Json::Str(b.category.clone())),
    ])).collect();
    let notes = e.notes.iter().map(|n| Json::Obj(vec![
        ("id".into(), Json::Str(n.id.clone())), ("title".into(), Json::Str(n.title.clone())),
        ("content".into(), Json::Str(n.content.clone())), ("color".into(), Json::Str(n.color.clone())),
        ("note_type".into(), Json::Str(n.note_type.as_str().into())),
        ("linked_task_id".into(), opt_str_json(&n.linked_task_id)), ("linked_event_id".into(), opt_str_json(&n.linked_event_id)),
        ("collapsed".into(), Json::Bool(n.collapsed)), ("in_notebook".into(), Json::Bool(n.in_notebook)),
    ])).collect();
    let pages = e.notebook_pages.iter().map(page_to_json).collect();
    let saved = e.saved_sheets.iter().map(|s| Json::Obj(vec![
        ("id".into(), Json::Str(s.id.clone())), ("page".into(), page_to_json(&s.page)),
        ("ruling".into(), Json::Str(s.ruling.clone())), ("cover_color".into(), Json::Str(s.cover_color.clone())),
        ("saved_at".into(), Json::Num(s.saved_at as f64)),
    ])).collect();
    let loose = e.loose_sheets.iter().map(|s| Json::Obj(vec![
        ("id".into(), Json::Str(s.id.clone())), ("page".into(), page_to_json(&s.page)),
        ("ruling".into(), Json::Str(s.ruling.clone())), ("x".into(), Json::Num(f64::from(s.x))),
        ("y".into(), Json::Num(f64::from(s.y))), ("z".into(), Json::Num(f64::from(s.z))),
    ])).collect();
    let nb = Json::Obj(vec![
        ("cover_color".into(), Json::Str(v.notebook.cover_color.clone())), ("paper_color".into(), Json::Str(v.notebook.paper_color.clone())),
        ("spiral_color".into(), Json::Str(v.notebook.spiral_color.clone())), ("paper_style".into(), Json::Str(v.notebook.paper_style.as_str().into())),
        ("active_page".into(), Json::Num(v.notebook.active_page as f64)), ("title".into(), Json::Str(v.notebook.title.clone())),
    ]);
    let cat_colors = v.calendar.category_colors.iter().map(|(k, c)| (k.clone(), Json::Str(c.clone()))).collect();
    let cal = Json::Obj(vec![
        ("view".into(), Json::Str(v.calendar.view.as_str().into())), ("selected_date".into(), Json::Str(v.calendar.selected_date.clone())),
        ("density".into(), Json::Str(v.calendar.density.as_str().into())), ("category_colors".into(), Json::Obj(cat_colors)),
    ]);
    let layout = v.layout.iter().map(|c| Json::Obj(vec![
        ("id".into(), Json::Str(c.id.clone())), ("kind".into(), Json::Str(c.kind.as_str().into())),
        ("entity_id".into(), opt_str_json(&c.entity_id)), ("size".into(), Json::Str(c.size.as_str().into())),
        ("order".into(), Json::Num(c.order as f64)), ("visible".into(), Json::Bool(c.visible)),
    ])).collect();
    Json::Obj(vec![
        ("entities".into(), Json::Obj(vec![
            ("tasks".into(), Json::Arr(tasks)), ("time_blocks".into(), Json::Arr(blocks)),
            ("notes".into(), Json::Arr(notes)), ("notebook_pages".into(), Json::Arr(pages)),
            ("saved_sheets".into(), Json::Arr(saved)), ("loose_sheets".into(), Json::Arr(loose)),
        ])),
        ("visuals".into(), Json::Obj(vec![("notebook".into(), nb), ("calendar".into(), cal), ("layout".into(), Json::Arr(layout))])),
    ])
}

pub fn graph_from_json(value: &Json) -> Result<EntityGraph, &'static str> {
    let (e, v) = (value.get("entities").ok_or(INVALID_GRAPH)?, value.get("visuals").ok_or(INVALID_GRAPH)?);
    let tasks = arr_map(e, "tasks", "tasks", |t| Ok(TaskEntity {
        id: req_str(t, "id", "id")?, title: req_str(t, "title", "title")?,
        status: TaskStatus::from_str(&opt_str(t, "status", "status")?.unwrap_or_else(|| "pending".into())).ok_or(INVALID_GRAPH)?,
        priority: TaskPriority::from_str(&opt_str(t, "priority", "priority")?.unwrap_or_else(|| "normal".into())).ok_or(INVALID_GRAPH)?,
        category: opt_str(t, "category", "category")?.unwrap_or_default(),
        estimated_minutes: opt_num::<u32>(t, "estimated_minutes", "estimatedMinutes")?,
        emoji: opt_str(t, "emoji", "emoji")?, created_at: opt_num::<u64>(t, "created_at", "createdAt")?.unwrap_or(0),
    }))?;
    let time_blocks = arr_map(e, "time_blocks", "timeBlocks", |b| Ok(TimeBlockEntity {
        id: req_str(b, "id", "id")?, task_id: opt_str(b, "task_id", "taskId")?, note_id: opt_str(b, "note_id", "noteId")?,
        title: req_str(b, "title", "title")?, date: req_str(b, "date", "date")?,
        start_min: opt_num::<u32>(b, "start_min", "startMin")?.ok_or(INVALID_GRAPH)?,
        end_min: opt_num::<u32>(b, "end_min", "endMin")?.ok_or(INVALID_GRAPH)?,
        category: opt_str(b, "category", "category")?.unwrap_or_default(),
    }))?;
    let notes = arr_map(e, "notes", "notes", |n| Ok(NoteEntity {
        id: req_str(n, "id", "id")?, title: opt_str(n, "title", "title")?.unwrap_or_default(),
        content: opt_str(n, "content", "content")?.unwrap_or_default(), color: opt_str(n, "color", "color")?.unwrap_or_default(),
        note_type: NoteType::from_str(&opt_str(n, "note_type", "noteType")?.unwrap_or_else(|| "text".into())).ok_or(INVALID_GRAPH)?,
        linked_task_id: opt_str(n, "linked_task_id", "linkedTaskId")?, linked_event_id: opt_str(n, "linked_event_id", "linkedEventId")?,
        collapsed: opt_bool(n, "collapsed", "collapsed")?.unwrap_or(false), in_notebook: opt_bool(n, "in_notebook", "inNotebook")?.unwrap_or(false),
    }))?;
    let notebook_pages = arr_map(e, "notebook_pages", "notebookPages", page_from_json)?;
    let saved_sheets = arr_map(e, "saved_sheets", "savedSheets", |s| {
        let page = page_from_json(s.get("page").ok_or(INVALID_GRAPH)?)?;
        let id = opt_str(s, "id", "id")?.unwrap_or_else(|| page.id.clone());
        Ok(SavedSheet { id, page, ruling: opt_str(s, "ruling", "ruling")?.unwrap_or_else(|| "lined".into()),
            cover_color: opt_str(s, "cover_color", "coverColor")?.unwrap_or_default(), saved_at: opt_num::<u64>(s, "saved_at", "savedAt")?.unwrap_or(0) })
    })?;
    let loose_sheets = arr_map(e, "loose_sheets", "looseSheets", |s| Ok(LooseSheet {
        id: req_str(s, "id", "id")?, page: page_from_json(s.get("page").ok_or(INVALID_GRAPH)?)?,
        ruling: opt_str(s, "ruling", "ruling")?.unwrap_or_else(|| "lined".into()),
        x: opt_i32(s, "x", "x")?.unwrap_or(0), y: opt_i32(s, "y", "y")?.unwrap_or(0), z: opt_num::<u32>(s, "z", "z")?.unwrap_or(0),
    }))?;
    let mut visuals = VisualsState::default();
    if let Some(nb) = v.get("notebook") {
        let d = NotebookVisuals::default();
        visuals.notebook = NotebookVisuals {
            cover_color: opt_str(nb, "cover_color", "coverColor")?.unwrap_or(d.cover_color),
            paper_color: opt_str(nb, "paper_color", "paperColor")?.unwrap_or(d.paper_color),
            spiral_color: opt_str(nb, "spiral_color", "spiralColor")?.unwrap_or(d.spiral_color),
            paper_style: PaperStyle::from_str(&opt_str(nb, "paper_style", "paperStyle")?.unwrap_or_else(|| "lined".into())).ok_or(INVALID_GRAPH)?,
            active_page: opt_num::<usize>(nb, "active_page", "activePage")?.unwrap_or(0),
            title: opt_str(nb, "title", "title")?.unwrap_or(d.title),
        };
    }
    if let Some(cal) = v.get("calendar") {
        let d = CalendarVisuals::default();
        visuals.calendar = CalendarVisuals {
            view: CalendarView::from_str(&opt_str(cal, "view", "view")?.unwrap_or_else(|| "week".into())).ok_or(INVALID_GRAPH)?,
            selected_date: opt_str(cal, "selected_date", "selectedDate")?.unwrap_or(d.selected_date),
            density: CalendarDensity::from_str(&opt_str(cal, "density", "density")?.unwrap_or_else(|| "comfortable".into())).ok_or(INVALID_GRAPH)?,
            category_colors: parse_cat_colors(get_field(cal, "category_colors", "categoryColors"))?,
        };
    }
    visuals.layout = arr_map(v, "layout", "layout", |c| Ok(LayoutCard {
        id: req_str(c, "id", "id")?, kind: LayoutKind::from_str(&req_str(c, "kind", "kind")?).ok_or(INVALID_GRAPH)?,
        entity_id: opt_str(c, "entity_id", "entityId")?,
        size: LayoutSize::from_str(&opt_str(c, "size", "size")?.unwrap_or_else(|| "M".into())).ok_or(INVALID_GRAPH)?,
        order: opt_num::<usize>(c, "order", "order")?.unwrap_or(0), visible: opt_bool(c, "visible", "visible")?.unwrap_or(true),
    }))?;
    Ok(EntityGraph { entities: EntitiesData { tasks, time_blocks, notes, notebook_pages, saved_sheets, loose_sheets }, visuals })
}

pub fn parse_cat_colors(value: Option<&Json>) -> Result<Vec<(String, String)>, &'static str> {
    match value {
        None | Some(Json::Null) => Ok(Vec::new()),
        Some(Json::Obj(entries)) => entries.iter().map(|(k, v)| match v { Json::Str(s) => Ok((k.clone(), s.clone())), _ => Err(INVALID_GRAPH) }).collect(),
        Some(_) => Err(INVALID_GRAPH),
    }
}
