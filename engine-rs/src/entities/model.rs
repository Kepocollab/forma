//! Shared Entity Store data model (Data Layer strictly separate from Visual Layer).

use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_HISTORY: usize = 40;
pub const MAX_ID_LEN: usize = 64;

macro_rules! str_enum {
    ($vis:vis enum $name:ident { $($variant:ident => $str:literal),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        $vis enum $name { $($variant),+ }
        impl $name {
            #[allow(dead_code)]
            pub fn as_str(self) -> &'static str { match self { $(Self::$variant => $str),+ } }
            pub fn from_str(raw: &str) -> Option<Self> { match raw { $($str => Some(Self::$variant),)+ _ => None } }
        }
    };
}

str_enum! { pub enum TaskStatus { Pending => "pending", Done => "done" } }
str_enum! { pub enum TaskPriority { High => "high", Normal => "normal", Low => "low" } }
str_enum! { pub enum NoteType { Text => "text", Checklist => "checklist", Memo => "memo" } }
str_enum! { pub enum NotebookItemKind { Section => "section", Text => "text", Bullet => "bullet", TaskRef => "task_ref", NoteRef => "note_ref" } }
str_enum! { pub enum PaperStyle { Lined => "lined", Grid => "grid", Dotted => "dotted", Blank => "blank" } }
str_enum! { pub enum CalendarView { Day => "day", Week => "week", Month => "month" } }
str_enum! { pub enum CalendarDensity { Comfortable => "comfortable", Compact => "compact" } }
str_enum! { pub enum LayoutKind { Notebook => "notebook", Calendar => "calendar", Tasks => "tasks", Note => "note", Indicator => "indicator" } }
str_enum! { pub enum SemanticMode { Link => "link", Duplicate => "duplicate", Move => "move", Transform => "transform" } }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LayoutSize { Xs, S, M, L, Xl, Full }

impl LayoutSize {
    pub fn as_str(self) -> &'static str {
        match self { Self::Xs => "XS", Self::S => "S", Self::M => "M", Self::L => "L", Self::Xl => "XL", Self::Full => "full" }
    }
    pub fn from_str(raw: &str) -> Option<Self> {
        match raw.to_ascii_lowercase().as_str() {
            "xs" => Some(Self::Xs), "s" => Some(Self::S), "m" => Some(Self::M),
            "l" => Some(Self::L), "xl" => Some(Self::Xl), "full" => Some(Self::Full), _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskEntity {
    pub id: String, pub title: String, pub status: TaskStatus, pub priority: TaskPriority,
    pub category: String, pub estimated_minutes: Option<u32>, pub emoji: Option<String>, pub created_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TimeBlockEntity {
    pub id: String, pub task_id: Option<String>, pub note_id: Option<String>, pub title: String,
    pub date: String, pub start_min: u32, pub end_min: u32, pub category: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteEntity {
    pub id: String, pub title: String, pub content: String, pub color: String, pub note_type: NoteType,
    pub linked_task_id: Option<String>, pub linked_event_id: Option<String>, pub collapsed: bool, pub in_notebook: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotebookItem { pub id: String, pub kind: NotebookItemKind, pub text: String, pub entity_id: Option<String> }

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotebookPage { pub id: String, pub title: String, pub items: Vec<NotebookItem> }

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedSheet { pub id: String, pub page: NotebookPage, pub ruling: String, pub cover_color: String, pub saved_at: u64 }

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LooseSheet { pub id: String, pub page: NotebookPage, pub ruling: String, pub x: i32, pub y: i32, pub z: u32 }

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct EntitiesData {
    pub tasks: Vec<TaskEntity>, pub time_blocks: Vec<TimeBlockEntity>, pub notes: Vec<NoteEntity>,
    pub notebook_pages: Vec<NotebookPage>, pub saved_sheets: Vec<SavedSheet>, pub loose_sheets: Vec<LooseSheet>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotebookVisuals {
    pub cover_color: String, pub paper_color: String, pub spiral_color: String,
    pub paper_style: PaperStyle, pub active_page: usize, pub title: String,
}

impl Default for NotebookVisuals {
    fn default() -> Self {
        Self {
            cover_color: "#1c1f24".into(), paper_color: "#fbfaf7".into(), spiral_color: "#94a3b8".into(),
            paper_style: PaperStyle::Lined, active_page: 0, title: "Notebook".into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CalendarVisuals {
    pub view: CalendarView, pub selected_date: String,
    pub density: CalendarDensity, pub category_colors: Vec<(String, String)>,
}

impl Default for CalendarVisuals {
    fn default() -> Self {
        Self { view: CalendarView::Week, selected_date: "2026-12-14".into(), density: CalendarDensity::Comfortable, category_colors: Vec::new() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LayoutCard {
    pub id: String, pub kind: LayoutKind, pub entity_id: Option<String>,
    pub size: LayoutSize, pub order: usize, pub visible: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct VisualsState { pub notebook: NotebookVisuals, pub calendar: CalendarVisuals, pub layout: Vec<LayoutCard> }

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct EntityGraph { pub entities: EntitiesData, pub visuals: VisualsState }

impl EntityGraph {
    #[allow(dead_code)]
    pub fn is_task_scheduled(&self, task_id: &str) -> bool {
        self.entities.time_blocks.iter().any(|b| b.task_id.as_deref() == Some(task_id))
    }
    pub fn has_id(&self, id: &str) -> bool {
        self.entities.tasks.iter().any(|t| t.id == id) || self.entities.time_blocks.iter().any(|b| b.id == id)
            || self.entities.notes.iter().any(|n| n.id == id) || self.visuals.layout.iter().any(|c| c.id == id)
            || self.entities.notebook_pages.iter().any(|p| p.id == id || p.items.iter().any(|i| i.id == id))
            || self.entities.saved_sheets.iter().any(|s| s.id == id || s.page.id == id)
            || self.entities.loose_sheets.iter().any(|s| s.id == id || s.page.id == id)
    }
    pub fn alloc_id(&self, seq: &mut u64, prefix: &str, req: Option<String>) -> Result<String, &'static str> {
        if let Some(id) = req {
            if !valid_id(&id) { return Err("invalid_id"); }
            if self.has_id(&id) { return Err("duplicate_id"); }
            return Ok(id);
        }
        loop { *seq += 1; let cand = format!("{prefix}-{}", *seq); if !self.has_id(&cand) { return Ok(cand); } }
    }
    pub fn detect_conflicts(&self, skip_id: Option<&str>, date: &str, start: u32, end: u32) -> Vec<String> {
        self.entities.time_blocks.iter()
            .filter(|b| Some(b.id.as_str()) != skip_id && b.date == date && start < b.end_min && b.start_min < end)
            .map(|b| format!("conflict:{}:{}-{} ({})", b.id, b.start_min, b.end_min, b.title)).collect()
    }
    pub fn sync_task_mirrors(&mut self, task_id: &str, title: Option<&str>, category: Option<&str>) {
        for b in &mut self.entities.time_blocks {
            if b.task_id.as_deref() == Some(task_id) {
                if let Some(t) = title { b.title = t.into(); }
                if let Some(c) = category { b.category = c.into(); }
            }
        }
        if let Some(t) = title {
            for p in &mut self.entities.notebook_pages {
                for i in &mut p.items { if i.kind == NotebookItemKind::TaskRef && i.entity_id.as_deref() == Some(task_id) { i.text = t.into(); } }
            }
            for s in &mut self.entities.loose_sheets {
                for i in &mut s.page.items { if i.kind == NotebookItemKind::TaskRef && i.entity_id.as_deref() == Some(task_id) { i.text = t.into(); } }
            }
        }
    }
    pub fn find_nb_item(&self, page_id: &str, item_id: &str) -> Result<(usize, usize), &'static str> {
        let p = self.entities.notebook_pages.iter().position(|p| p.id == page_id).ok_or("page_not_found")?;
        let i = self.entities.notebook_pages[p].items.iter().position(|i| i.id == item_id).ok_or("item_not_found")?;
        Ok((p, i))
    }
    pub fn insert_nb_item(&mut self, page_id: &str, item: NotebookItem, idx: Option<usize>) -> Result<(), &'static str> {
        let page = self.entities.notebook_pages.iter_mut().find(|p| p.id == page_id).ok_or("page_not_found")?;
        let pos = idx.unwrap_or(page.items.len()).min(page.items.len());
        page.items.insert(pos, item);
        Ok(())
    }
}

#[derive(Debug, Clone, Default)]
pub struct WorkspaceEntities {
    pub graph: EntityGraph, pub history: Vec<EntityGraph>, pub redo_stack: Vec<EntityGraph>, pub seq: u64,
}

impl WorkspaceEntities {
    pub fn from_graph(graph: EntityGraph) -> Self { Self { graph, ..Self::default() } }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionResult {
    pub ok: bool, pub mutated: bool, pub conflicts: Vec<String>, pub warnings: Vec<String>, pub created_ids: Vec<String>,
}

impl ActionResult {
    pub fn ok(mutated: bool) -> Self { Self { ok: true, mutated, conflicts: Vec::new(), warnings: Vec::new(), created_ids: Vec::new() } }
    pub fn refuse(msg: impl Into<String>) -> Self {
        Self { ok: false, mutated: false, conflicts: Vec::new(), warnings: vec![msg.into()], created_ids: Vec::new() }
    }
}

#[derive(Debug, Clone, Default)]
pub struct TaskPatch {
    pub title: Option<String>, pub status: Option<TaskStatus>, pub priority: Option<TaskPriority>,
    pub category: Option<String>, pub estimated_minutes: Option<Option<u32>>, pub emoji: Option<Option<String>>,
}

#[derive(Debug, Clone, Default)]
pub struct NotePatch {
    pub title: Option<String>, pub content: Option<String>, pub color: Option<String>, pub note_type: Option<NoteType>,
    pub linked_task_id: Option<Option<String>>, pub linked_event_id: Option<Option<String>>,
    pub collapsed: Option<bool>, pub in_notebook: Option<bool>,
}

#[derive(Debug, Clone, Default)]
pub struct NotebookVisualPatch {
    pub cover_color: Option<String>, pub paper_color: Option<String>, pub spiral_color: Option<String>,
    pub paper_style: Option<PaperStyle>, pub active_page: Option<usize>, pub title: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct CalendarVisualPatch {
    pub view: Option<CalendarView>, pub selected_date: Option<String>,
    pub density: Option<CalendarDensity>, pub category_colors: Option<Vec<(String, String)>>,
}

#[derive(Debug, Clone)]
pub struct TransferRequest {
    pub mode: SemanticMode, pub source_kind: String, pub source_id: String, pub source_page_id: Option<String>,
    pub target_kind: String, pub target_page_id: Option<String>, pub target_index: Option<usize>,
    pub date: Option<String>, pub start_min: Option<u32>, pub end_min: Option<u32>, pub preserve_link: bool,
}

#[derive(Debug, Clone)]
pub enum EntityAction {
    CreateTask { id: Option<String>, title: String, patch: TaskPatch },
    ToggleTask { task_id: String },
    RenameTask { task_id: String, title: String },
    UpdateTask { task_id: String, patch: TaskPatch },
    DeleteTaskPermanent { task_id: String, confirmed: bool },
    ScheduleTask { id: Option<String>, task_id: String, date: String, start_min: u32, end_min: Option<u32> },
    CreateTimeBlock { id: Option<String>, task_id: Option<String>, note_id: Option<String>, title: String, date: String, start_min: u32, end_min: u32, category: String },
    MoveTimeBlock { block_id: String, date: Option<String>, start_min: Option<u32>, end_min: Option<u32> },
    UpdateTimeBlock { block_id: String, title: Option<String>, category: Option<String> },
    DeleteTimeBlock { block_id: String },
    CreateNote { id: Option<String>, patch: NotePatch },
    UpdateNote { note_id: String, patch: NotePatch },
    DeleteNote { note_id: String },
    CreateNotebookPage { id: Option<String>, title: String, items: Vec<NotebookItem> },
    RenameNotebookPage { page_id: String, title: String },
    AddNotebookItem { id: Option<String>, page_id: String, kind: NotebookItemKind, text: String, entity_id: Option<String>, index: Option<usize> },
    UpdateNotebookItem { page_id: String, item_id: String, kind: Option<NotebookItemKind>, text: Option<String>, entity_id: Option<Option<String>> },
    UnlinkTaskFromNotebook { page_id: String, item_id: String },
    DeleteNotebookItem { page_id: String, item_id: String },
    Transfer(TransferRequest),
    TearPage { page_id: Option<String>, to_saved: bool, x: i32, y: i32 },
    PlaceLooseSheet { sheet_id: Option<String>, page: Option<NotebookPage>, ruling: Option<String>, x: i32, y: i32, z: Option<u32> },
    SaveLooseSheet { sheet_id: String },
    DropSheetOnNotebook { sheet_id: String, keep_copy: bool },
    TrashSheet { sheet_id: String },
    UpdateNotebookVisuals(NotebookVisualPatch),
    UpdateCalendarVisuals(CalendarVisualPatch),
    UpsertLayoutCard(LayoutCard),
    RemoveLayoutCard { id: String },
    ReorderLayout { order: Vec<String> },
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_ID_LEN && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn valid_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' { return false; }
    let (Ok(y), Ok(m), Ok(d)) = (date[0..4].parse::<u32>(), date[5..7].parse::<u32>(), date[8..10].parse::<u32>()) else { return false; };
    if !(1..=12).contains(&m) || d == 0 { return false; }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    d <= match m { 2 => if leap { 29 } else { 28 }, 4 | 6 | 9 | 11 => 30, _ => 31 }
}

pub fn now_millis() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|e| e.as_millis().min(u128::from(u64::MAX)) as u64).unwrap_or(0)
}
