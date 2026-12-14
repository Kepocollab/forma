export type TaskStatus = "pending" | "done";
export type TaskPriority = "high" | "normal" | "low";
export type NoteType = "text" | "checklist" | "memo";
export type NotebookItemKind = "section" | "text" | "bullet" | "task_ref" | "note_ref";
export type PaperStyle = "lined" | "grid" | "dotted" | "blank";
export type CardSize = "XS" | "S" | "M" | "L" | "XL" | "full";
export type LayoutCardKind = "notebook" | "calendar" | "tasks" | "note" | "indicator";
export type NotebookMode = "notebook" | "journal";
export type CalendarView = "day" | "week";

export interface TaskEntity {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  category: string;
  estimatedMinutes?: number;
  emoji?: string;
  createdAt: number;
}

export interface TimeBlockEntity {
  id: string;
  taskId?: string;
  noteId?: string;
  title: string;
  date: string;
  startMin: number;
  endMin: number;
  category: string;
  color?: string;
}

export interface NoteEntity {
  id: string;
  title: string;
  content: string;
  color: string;
  noteType: NoteType;
  linkedTaskId?: string;
  linkedEventId?: string;
  collapsed: boolean;
  inNotebook: boolean;
}

export interface NotebookItem {
  id: string;
  kind: NotebookItemKind;
  text: string;
  entityId?: string;
}

export interface NotebookPage {
  id: string;
  title: string;
  items: NotebookItem[];
}

export interface SavedSheet {
  id: string;
  page: NotebookPage;
  ruling: PaperStyle;
  coverColor: string;
  savedAt: number;
}

export interface LooseSheet {
  id: string;
  page: NotebookPage;
  ruling: PaperStyle;
  x: number;
  y: number;
  z: number;
}

export interface LayoutCard {
  id: string;
  kind: LayoutCardKind;
  entityId?: string;
  size: CardSize;
  order: number;
  visible: boolean;
}

export interface NotebookVisuals {
  activePageId: string;
  coverColor: string;
  paperStyle: PaperStyle;
  spiralColor: string;
  mode: NotebookMode;
}

export interface CalendarVisuals {
  selectedDate: string;
  view: CalendarView;
  categoryColors: Record<string, string>;
}

export interface LayoutVisuals {
  cards: LayoutCard[];
  showProgressIndicator: boolean;
  compactMode: boolean;
}

export interface EntityGraph {
  tasks: TaskEntity[];
  timeBlocks: TimeBlockEntity[];
  notes: NoteEntity[];
  notebookPages: NotebookPage[];
  savedSheets: SavedSheet[];
  looseSheets: LooseSheet[];
  visuals: {
    notebook: NotebookVisuals;
    calendar: CalendarVisuals;
    layout: LayoutVisuals;
  };
}

export type EntityAction =
  | { type: "add_task"; id?: string; title: string; priority?: TaskPriority; category?: string; estimatedMinutes?: number; emoji?: string; status?: TaskStatus; createdAt?: number }
  | { type: "update_task"; taskId: string; title?: string; status?: TaskStatus; priority?: TaskPriority; category?: string; estimatedMinutes?: number; emoji?: string }
  | { type: "toggle_task"; taskId: string; status?: TaskStatus }
  | { type: "delete_task"; taskId: string; confirmed?: boolean }
  | { type: "add_time_block"; id?: string; taskId?: string; noteId?: string; title: string; date: string; startMin: number; endMin: number; category?: string; color?: string }
  | { type: "update_time_block"; blockId: string; title?: string; date?: string; startMin?: number; endMin?: number; category?: string; color?: string }
  | { type: "remove_time_block"; blockId: string }
  | { type: "schedule_task"; taskId: string; date: string; startMin: number; endMin?: number; blockId?: string }
  | { type: "reschedule_pending"; fromDate: string; toDate: string }
  | { type: "trim_schedule_capacity"; date: string; maxMinutes: number; startMin?: number }
  | { type: "add_note"; id?: string; title: string; content?: string; color?: string; noteType?: NoteType; linkedTaskId?: string; linkedEventId?: string; inNotebook?: boolean; addLayoutCard?: boolean; cardSize?: CardSize }
  | { type: "update_note"; noteId: string; title?: string; content?: string; color?: string; noteType?: NoteType; collapsed?: boolean; inNotebook?: boolean }
  | { type: "delete_note"; noteId: string }
  | { type: "add_notebook_page"; id?: string; title: string; items?: NotebookItem[]; switchTo?: boolean }
  | { type: "update_notebook_page"; pageId: string; title: string }
  | { type: "select_notebook_page"; pageId: string }
  | { type: "add_notebook_item"; pageId?: string; item: Omit<NotebookItem, "id"> & { id?: string } }
  | { type: "update_notebook_item"; pageId: string; itemId: string; text?: string; kind?: NotebookItemKind; entityId?: string }
  | { type: "remove_notebook_item"; pageId: string; itemId: string }
  | { type: "tear_off_page"; pageId?: string; saveSheet?: boolean; looseSheet?: boolean; x?: number; y?: number }
  | { type: "move_loose_sheet"; sheetId: string; x: number; y: number; z?: number }
  | { type: "remove_loose_sheet"; sheetId: string }
  | { type: "remove_saved_sheet"; sheetId: string }
  | { type: "drop_sheet_to_notebook"; sheetId: string; source: "saved" | "loose" }
  | { type: "link_entity"; sourceKind: "task" | "note" | "event" | "notebook_item"; sourceId: string; targetKind: "notebook" | "calendar" | "note" | "task" | "event"; targetId?: string; date?: string; startMin?: number; endMin?: number; pageId?: string }
  | { type: "duplicate_entity"; kind: "task" | "time_block" | "note" | "notebook_page"; entityId: string; targetDate?: string; startMin?: number }
  | { type: "move_entity"; kind: "task_ref" | "time_block" | "note" | "loose_sheet" | "layout_card"; entityId: string; targetPageId?: string; fromPageId?: string; targetDate?: string; startMin?: number; endMin?: number; x?: number; y?: number; order?: number }
  | { type: "transform_entity"; kind: "notebook_item" | "note" | "task" | "notebook"; entityId: string; pageId?: string; toKind: "task" | "note" | "checklist" | "memo" | "text" | "journal" | "notebook" }
  | { type: "resize_card"; cardId: string; size: CardSize }
  | { type: "reorder_cards"; cardIds: string[] }
  | { type: "set_card_visibility"; cardId: string; visible: boolean }
  | { type: "add_layout_card"; card: Omit<LayoutCard, "order"> & { order?: number } }
  | { type: "update_notebook_visuals"; coverColor?: string; paperStyle?: PaperStyle; spiralColor?: string; mode?: NotebookMode }
  | { type: "update_calendar_visuals"; selectedDate?: string; view?: CalendarView; categoryColors?: Record<string, string> }
  | { type: "update_layout_visuals"; showProgressIndicator?: boolean; compactMode?: boolean };

export interface DispatchResult {
  graph: EntityGraph;
  conflicts: string[];
  warnings: string[];
  summary: string;
  applied: boolean;
}
