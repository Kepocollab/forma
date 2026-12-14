import { localToday } from "@/day/clock";
import type { EntityGraph, LayoutCard, NotebookPage } from "./types";

export const NOTEBOOK_COVERS = {
  sage: "#5B7562",
  terracotta: "#B96045",
  slate: "#4B5968",
  espresso: "#4B362A",
  linen: "#C8B8A2",
  obsidian: "#1E222A",
} as const;

export const SPIRAL_COLORS = {
  graphite: "#4A515B",
  silver: "#94A3B8",
  brass: "#B58E4C",
  copper: "#B46A4E",
  obsidian: "#1E222A",
} as const;

export const CATEGORY_COLORS: Record<string, string> = {
  work: "#3B82F6",
  focus: "#0D9488",
  meeting: "#D97706",
  personal: "#5B7562",
  general: "#64748B",
};

export const NOTE_COLORS = {
  yellow: "#F5E8B8",
  sand: "#F5E8B8",
  mist: "#EDF2F7",
  sage: "#E9F0EA",
  amber: "#F5E8B8",
} as const;

export function createBlankPage(id = "page-1", title = "Page 1"): NotebookPage {
  return { id, title, items: [] };
}

export function createDefaultLayoutCards(): LayoutCard[] {
  return [
    { id: "card-notebook", kind: "notebook", size: "M", order: 0, visible: true },
    { id: "card-calendar", kind: "calendar", size: "L", order: 1, visible: true },
    { id: "card-tasks", kind: "tasks", size: "M", order: 2, visible: true },
    { id: "card-indicator", kind: "indicator", size: "S", order: 3, visible: false },
  ];
}

/** Clean honest initial workspace with zero synthetic personal tasks or appointments. */
export function createInitialEntityGraph(today = localToday()): EntityGraph {
  return {
    tasks: [],
    timeBlocks: [],
    notes: [],
    notebookPages: [createBlankPage("page-1", "Page 1")],
    savedSheets: [],
    looseSheets: [],
    visuals: {
      notebook: {
        activePageId: "page-1",
        coverColor: NOTEBOOK_COVERS.slate,
        paperStyle: "lined",
        spiralColor: SPIRAL_COLORS.graphite,
        mode: "notebook",
      },
      calendar: {
        selectedDate: today,
        view: "day",
        categoryColors: { ...CATEGORY_COLORS },
      },
      layout: {
        cards: createDefaultLayoutCards(),
        showProgressIndicator: false,
        compactMode: false,
      },
    },
  };
}

export function cloneEntityGraph(g: EntityGraph): EntityGraph {
  return {
    tasks: g.tasks.map((t) => ({ ...t })),
    timeBlocks: g.timeBlocks.map((b) => ({ ...b })),
    notes: g.notes.map((n) => ({ ...n })),
    notebookPages: g.notebookPages.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i })) })),
    savedSheets: g.savedSheets.map((s) => ({ ...s, page: { ...s.page, items: s.page.items.map((i) => ({ ...i })) } })),
    looseSheets: g.looseSheets.map((s) => ({ ...s, page: { ...s.page, items: s.page.items.map((i) => ({ ...i })) } })),
    visuals: {
      notebook: { ...g.visuals.notebook },
      calendar: { ...g.visuals.calendar, categoryColors: { ...g.visuals.calendar.categoryColors } },
      layout: { ...g.visuals.layout, cards: g.visuals.layout.cards.map((c) => ({ ...c })) },
    },
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const toCamel = (k: string): string => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const norm = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(norm);
  if (!isObj(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) if (val !== null) out[toCamel(k)] = norm(val);
  return out;
};
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.map(norm) as T[]) : []);

/** Safely normalizes local TS or Rust `{ entities, visuals }` payloads onto EntityGraph. */
export function sanitizeEntityGraph(raw: unknown, today = localToday()): EntityGraph | null {
  if (!isObj(raw) || !isObj(raw.visuals)) return null;
  const base = createInitialEntityGraph(today);
  const src = isObj(raw.entities) ? raw.entities : raw;
  if (!Array.isArray(src.tasks)) return null;
  const rawPages = arr<EntityGraph["notebookPages"][number]>(src.notebookPages ?? src.notebook_pages);
  const pages = rawPages.length > 0 ? rawPages : base.notebookPages;
  const v = raw.visuals as Record<string, unknown>;
  const nb = isObj(v.notebook) ? v.notebook : {};
  const cal = isObj(v.calendar) ? v.calendar : {};
  const lay = isObj(v.layout) ? v.layout : {};
  const activeIdx = typeof nb.active_page === "number" ? nb.active_page : 0;
  const reqPageId = typeof nb.activePageId === "string" ? nb.activePageId : pages[activeIdx]?.id;
  const activePageId = reqPageId && pages.some((p) => p.id === reqPageId) ? reqPageId : pages[0]!.id;
  const cards = Array.isArray(v.layout) ? (v.layout as LayoutCard[]) : arr<LayoutCard>(lay.cards);
  return {
    tasks: arr(src.tasks),
    timeBlocks: arr(src.timeBlocks ?? src.time_blocks),
    notes: arr(src.notes),
    notebookPages: pages,
    savedSheets: arr(src.savedSheets ?? src.saved_sheets),
    looseSheets: arr(src.looseSheets ?? src.loose_sheets),
    visuals: {
      notebook: {
        ...base.visuals.notebook,
        ...(typeof nb.coverColor === "string" || typeof nb.cover_color === "string" ? { coverColor: String(nb.coverColor ?? nb.cover_color) } : {}),
        ...(typeof nb.spiralColor === "string" || typeof nb.spiral_color === "string" ? { spiralColor: String(nb.spiralColor ?? nb.spiral_color) } : {}),
        ...(typeof nb.paperStyle === "string" || typeof nb.paper_style === "string" ? { paperStyle: (nb.paperStyle ?? nb.paper_style) as EntityGraph["visuals"]["notebook"]["paperStyle"] } : {}),
        ...(nb.mode === "notebook" || nb.mode === "journal" ? { mode: nb.mode } : {}),
        activePageId,
      },
      calendar: {
        ...base.visuals.calendar,
        ...(cal.view === "day" || cal.view === "week" ? { view: cal.view } : {}),
        ...(typeof cal.selectedDate === "string" || typeof cal.selected_date === "string" ? { selectedDate: String(cal.selectedDate ?? cal.selected_date) } : {}),
        categoryColors: { ...base.visuals.calendar.categoryColors, ...(isObj(cal.categoryColors ?? cal.category_colors) ? ((cal.categoryColors ?? cal.category_colors) as Record<string, string>) : {}) },
      },
      layout: {
        cards: cards.length > 0 ? cards : base.visuals.layout.cards,
        showProgressIndicator: typeof lay.showProgressIndicator === "boolean" ? lay.showProgressIndicator : base.visuals.layout.showProgressIndicator,
        compactMode: typeof lay.compactMode === "boolean" ? lay.compactMode : base.visuals.layout.compactMode,
      },
    },
  };
}
