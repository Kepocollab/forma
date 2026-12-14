import { createBlankPage } from "./defaults";
import type { DispatchResult, EntityAction, EntityGraph, NotebookItem, NotebookPage, NoteEntity, TaskEntity, TimeBlockEntity } from "./types";

const DAY_MAX = 1440;
const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v)));
const fmtMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function nextId(prefix: string, existing: readonly string[], requested?: string): string {
  const taken = new Set(existing);
  if (requested?.trim() && !taken.has(requested.trim())) return requested.trim();
  const rx = new RegExp(`^${prefix}-(\\d+)$`);
  let n = existing.reduce((m, id) => { const h = rx.exec(id); return h?.[1] ? Math.max(m, Number(h[1])) : m; }, 0) + 1;
  while (taken.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

export const taskTimeBlocks = (g: EntityGraph, taskId: string): TimeBlockEntity[] => g.timeBlocks.filter((b) => b.taskId === taskId);
export const isTaskScheduled = (g: EntityGraph, taskId: string): boolean => g.timeBlocks.some((b) => b.taskId === taskId);
export const taskNotebookRefs = (g: EntityGraph, taskId: string): Array<{ pageId: string; item: NotebookItem }> =>
  g.notebookPages.flatMap((p) => p.items.filter((it) => it.kind === "task_ref" && it.entityId === taskId).map((item) => ({ pageId: p.id, item })));
export const linkedNotesForEvent = (g: EntityGraph, eventId: string): NoteEntity[] => g.notes.filter((n) => n.linkedEventId === eventId);
export const linkedNotesForTask = (g: EntityGraph, taskId: string): NoteEntity[] => g.notes.filter((n) => n.linkedTaskId === taskId);
export const taskRepresentationCount = (g: EntityGraph, taskId: string): number =>
  (g.tasks.some((t) => t.id === taskId) ? 1 : 0) + taskTimeBlocks(g, taskId).length + taskNotebookRefs(g, taskId).length + linkedNotesForTask(g, taskId).length;
export const taskRepresentationLabel = (g: EntityGraph, taskId: string, lang: "fr" | "en" = "fr"): string => {
  const n = taskRepresentationCount(g, taskId);
  return lang === "fr" ? `${n} représentation${n > 1 ? "s" : ""} · Une seule tâche` : `${n} representation${n === 1 ? "" : "s"} · Single task`;
};
export const findTimeConflicts = (blocks: readonly TimeBlockEntity[], c: TimeBlockEntity, ignoreId?: string): string[] =>
  blocks.filter((b) => b.id !== ignoreId && b.date === c.date && c.startMin < b.endMin && b.startMin < c.endMin)
    .map((b) => `${b.id}: ${b.title} (${fmtMin(b.startMin)}–${fmtMin(b.endMin)})`);

const activePage = (g: EntityGraph, id?: string): NotebookPage => g.notebookPages.find((p) => p.id === (id ?? g.visuals.notebook.activePageId)) ?? g.notebookPages[0]!;
const isPageEmpty = (p: NotebookPage) => p.items.length === 0 || p.items.every((it) => it.text.trim() === "" && !it.entityId);
const ok = (graph: EntityGraph, summary: string, conflicts: string[] = []): DispatchResult => ({ graph, conflicts, warnings: [], summary, applied: true });
const warn = (graph: EntityGraph, msg: string): DispatchResult => ({ graph, conflicts: [], warnings: [msg], summary: msg, applied: false });
const withLayout = (g: EntityGraph, patch: Partial<EntityGraph["visuals"]["layout"]>): EntityGraph => ({ ...g, visuals: { ...g.visuals, layout: { ...g.visuals.layout, ...patch } } });
const withNb = (g: EntityGraph, patch: Partial<EntityGraph["visuals"]["notebook"]>): EntityGraph => ({ ...g, visuals: { ...g.visuals, notebook: { ...g.visuals.notebook, ...patch } } });
const mapPage = (g: EntityGraph, pageId: string, fn: (p: NotebookPage) => NotebookPage): EntityGraph =>
  ({ ...g, notebookPages: g.notebookPages.map((p) => (p.id === pageId ? fn(p) : p)) });
const addBlock = (g: EntityGraph, b: TimeBlockEntity, summary: string) => ok({ ...g, timeBlocks: [...g.timeBlocks, b] }, summary, findTimeConflicts(g.timeBlocks, b));

function updateTask(g: EntityGraph, a: Extract<EntityAction, { type: "update_task" }>): DispatchResult {
  const prev = g.tasks.find((t) => t.id === a.taskId);
  if (!prev) return warn(g, "Task not found.");
  const title = a.title?.trim() || prev.title;
  const category = a.category?.trim() || prev.category;
  const est = a.estimatedMinutes !== undefined ? clamp(a.estimatedMinutes, 5, 720) : prev.estimatedMinutes;
  const next: TaskEntity = { ...prev, title, category, status: a.status ?? prev.status, priority: a.priority ?? prev.priority, ...(est !== undefined ? { estimatedMinutes: est } : {}), ...(a.emoji !== undefined ? { emoji: a.emoji || undefined } : {}) };
  const linked = taskTimeBlocks(g, prev.id);
  const resize = a.estimatedMinutes !== undefined && linked.length === 1;
  const timeBlocks = g.timeBlocks.map((b) => (b.taskId !== prev.id ? b : { ...b, title, category, endMin: resize && est ? clamp(b.startMin + est, b.startMin + 5, DAY_MAX) : b.endMin }));
  const notebookPages = g.notebookPages.map((p) => ({ ...p, items: p.items.map((it) => (it.kind === "task_ref" && it.entityId === prev.id ? { ...it, text: title } : it)) }));
  const updated = resize && linked[0] ? timeBlocks.find((b) => b.id === linked[0]!.id) : undefined;
  return ok({ ...g, tasks: g.tasks.map((t) => (t.id === prev.id ? next : t)), timeBlocks, notebookPages }, `Updated "${title}".`, updated ? findTimeConflicts(timeBlocks, updated, updated.id) : []);
}

function trimCapacity(g: EntityGraph, date: string, maxMinutes: number, startMin?: number): DispatchResult {
  const budget = Math.max(0, Math.round(maxMinutes));
  const rank = new Map(g.tasks.map((t) => [t.id, PRIORITY_RANK[t.priority]]));
  const fixed = g.timeBlocks.filter((b) => b.date === date && !b.taskId);
  const taskDay = g.timeBlocks.filter((b) => b.date === date && Boolean(b.taskId));
  if (taskDay.reduce((s, b) => s + (b.endMin - b.startMin), 0) <= budget) return ok(g, "Schedule already within capacity.");
  const ordered = [...taskDay].sort((a, b) => (rank.get(a.taskId!) ?? 2) - (rank.get(b.taskId!) ?? 2) || a.startMin - b.startMin);
  let used = 0;
  let cursor = clamp(startMin ?? Math.min(...taskDay.map((b) => b.startMin), 540), 0, DAY_MAX - 15);
  const kept: TimeBlockEntity[] = [];
  for (const blk of ordered) {
    const rem = budget - used;
    if (rem < 15) break;
    const span = Math.min(rem, Math.max(15, blk.endMin - blk.startMin));
    for (let hit = fixed.find((f) => cursor < f.endMin && f.startMin < cursor + span); hit; hit = fixed.find((f) => cursor < f.endMin && f.startMin < cursor + span)) cursor = hit.endMin;
    if (cursor + span > DAY_MAX) break;
    kept.push({ ...blk, startMin: cursor, endMin: cursor + span });
    cursor += span;
    used += span;
  }
  return ok({ ...g, timeBlocks: [...g.timeBlocks.filter((b) => b.date !== date), ...fixed, ...kept] }, `Trimmed schedule to ${used} min.`);
}

function tearOff(g: EntityGraph, a: Extract<EntityAction, { type: "tear_off_page" }>): DispatchResult {
  const page = activePage(g, a.pageId);
  const clone: NotebookPage = { ...page, items: page.items.map((it) => ({ ...it })) };
  const savedSheets = a.saveSheet !== false ? [...g.savedSheets, { id: nextId("sheet", g.savedSheets.map((s) => s.id)), page: clone, ruling: g.visuals.notebook.paperStyle, coverColor: g.visuals.notebook.coverColor, savedAt: Date.now() }] : g.savedSheets;
  const maxZ = g.looseSheets.reduce((m, s) => Math.max(m, s.z), 0);
  const looseSheets = a.looseSheet ? [...g.looseSheets, { id: nextId("loose", g.looseSheets.map((s) => s.id)), page: clone, ruling: g.visuals.notebook.paperStyle, x: a.x ?? 48, y: a.y ?? 48, z: maxZ + 1 }] : g.looseSheets;
  const rest = g.notebookPages.filter((p) => p.id !== page.id);
  const notebookPages = rest.length > 0 ? rest : [createBlankPage(nextId("page", g.notebookPages.map((p) => p.id)), "Page 1")];
  return ok(withNb({ ...g, notebookPages, savedSheets, looseSheets }, { activePageId: notebookPages[0]!.id }), `Tore off "${page.title}".`);
}

function dropSheet(g: EntityGraph, a: Extract<EntityAction, { type: "drop_sheet_to_notebook" }>): DispatchResult {
  const sheet = a.source === "saved" ? g.savedSheets.find((s) => s.id === a.sheetId) : g.looseSheets.find((s) => s.id === a.sheetId);
  if (!sheet) return warn(g, "Sheet not found.");
  const target = activePage(g);
  const looseSheets = a.source === "loose" ? g.looseSheets.filter((s) => s.id !== a.sheetId) : g.looseSheets;
  const items = sheet.page.items.map((it, i) => ({ ...it, id: `${target.id}-drop-${i}-${it.id}` }));
  if (isPageEmpty(target)) return ok({ ...mapPage(g, target.id, (p) => ({ ...p, title: sheet.page.title, items })), looseSheets }, `Loaded "${sheet.page.title}".`);
  const newId = nextId("page", g.notebookPages.map((p) => p.id));
  return ok(withNb({ ...g, notebookPages: [...g.notebookPages, { id: newId, title: sheet.page.title, items }], looseSheets }, { activePageId: newId }), `Inserted "${sheet.page.title}" as new page.`);
}

export function dispatchEntityAction(g: EntityGraph, a: EntityAction): DispatchResult {
  switch (a.type) {
    case "add_task": {
      const title = a.title.trim();
      if (!title) return warn(g, "Task title cannot be empty.");
      const task: TaskEntity = { id: nextId("task", g.tasks.map((t) => t.id), a.id), title, status: a.status ?? "pending", priority: a.priority ?? "normal", category: a.category ?? "general", createdAt: a.createdAt ?? Date.now(), ...(a.estimatedMinutes !== undefined ? { estimatedMinutes: clamp(a.estimatedMinutes, 5, 720) } : {}), ...(a.emoji ? { emoji: a.emoji } : {}) };
      return ok({ ...g, tasks: [...g.tasks, task] }, `Added task "${title}".`);
    }
    case "toggle_task": {
      const target = g.tasks.find((t) => t.id === a.taskId);
      if (!target) return warn(g, "Task not found.");
      const status = a.status ?? (target.status === "done" ? "pending" : "done");
      return ok({ ...g, tasks: g.tasks.map((t) => (t.id === target.id ? { ...t, status } : t)) }, `Task "${target.title}" -> ${status}.`);
    }
    case "update_task": return updateTask(g, a);
    case "delete_task": {
      if (a.confirmed !== true) return warn(g, "Confirmation required to permanently delete task.");
      if (!g.tasks.some((t) => t.id === a.taskId)) return warn(g, "Task not found.");
      return ok({ ...g, tasks: g.tasks.filter((t) => t.id !== a.taskId), timeBlocks: g.timeBlocks.filter((b) => b.taskId !== a.taskId), notes: g.notes.map((n) => (n.linkedTaskId === a.taskId ? { ...n, linkedTaskId: undefined } : n)), notebookPages: g.notebookPages.map((p) => ({ ...p, items: p.items.filter((it) => !(it.kind === "task_ref" && it.entityId === a.taskId)) })) }, "Permanently deleted task.");
    }
    case "add_time_block": {
      const startMin = clamp(a.startMin, 0, DAY_MAX - 5);
      return addBlock(g, { id: nextId("block", g.timeBlocks.map((b) => b.id), a.id), title: a.title.trim() || "Block", date: a.date, startMin, endMin: clamp(a.endMin, startMin + 5, DAY_MAX), category: a.category ?? "work", ...(a.taskId ? { taskId: a.taskId } : {}), ...(a.noteId ? { noteId: a.noteId } : {}), ...(a.color ? { color: a.color } : {}) }, "Scheduled block.");
    }
    case "update_time_block": {
      const prev = g.timeBlocks.find((b) => b.id === a.blockId);
      if (!prev) return warn(g, "Time block not found.");
      const startMin = clamp(a.startMin ?? prev.startMin, 0, DAY_MAX - 5);
      const updated: TimeBlockEntity = { ...prev, title: a.title?.trim() || prev.title, date: a.date ?? prev.date, startMin, endMin: clamp(a.endMin ?? prev.endMin, startMin + 5, DAY_MAX), category: a.category ?? prev.category, ...(a.color !== undefined ? { color: a.color } : {}) };
      const timeBlocks = g.timeBlocks.map((b) => (b.id === prev.id ? updated : b));
      return ok({ ...g, timeBlocks }, `Updated "${updated.title}".`, findTimeConflicts(timeBlocks, updated, prev.id));
    }
    case "remove_time_block": return ok({ ...g, timeBlocks: g.timeBlocks.filter((b) => b.id !== a.blockId), notes: g.notes.map((n) => (n.linkedEventId === a.blockId ? { ...n, linkedEventId: undefined } : n)) }, "Removed time block.");
    case "schedule_task": {
      const task = g.tasks.find((t) => t.id === a.taskId);
      if (!task) return warn(g, "Task not found.");
      const startMin = clamp(a.startMin, 0, DAY_MAX - 5);
      return addBlock(g, { id: nextId("block", g.timeBlocks.map((b) => b.id), a.blockId), taskId: task.id, title: task.title, date: a.date, startMin, endMin: clamp(a.endMin ?? startMin + (task.estimatedMinutes ?? 30), startMin + 5, DAY_MAX), category: task.category }, `Scheduled "${task.title}".`);
    }
    case "reschedule_pending": {
      const pending = new Set(g.tasks.filter((t) => t.status !== "done").map((t) => t.id));
      const timeBlocks = g.timeBlocks.map((b) => (b.date === a.fromDate && b.taskId && pending.has(b.taskId) ? { ...b, date: a.toDate } : b));
      const conflicts = timeBlocks.filter((b) => b.date === a.toDate && b.taskId && pending.has(b.taskId)).flatMap((b) => findTimeConflicts(timeBlocks, b, b.id));
      return ok({ ...g, timeBlocks }, `Moved pending blocks to ${a.toDate}.`, [...new Set(conflicts)]);
    }
    case "trim_schedule_capacity": return trimCapacity(g, a.date, a.maxMinutes, a.startMin);
    case "add_note": {
      const id = nextId("note", g.notes.map((n) => n.id), a.id);
      const note: NoteEntity = { id, title: a.title.trim() || "Note", content: a.content ?? "", color: a.color ?? "#F6F1E7", noteType: a.noteType ?? "text", collapsed: false, inNotebook: a.inNotebook ?? false, ...(a.linkedTaskId ? { linkedTaskId: a.linkedTaskId } : {}), ...(a.linkedEventId ? { linkedEventId: a.linkedEventId } : {}) };
      const cards = a.addLayoutCard ? [...g.visuals.layout.cards, { id: nextId("card", g.visuals.layout.cards.map((c) => c.id)), kind: "note" as const, entityId: id, size: a.cardSize ?? ("S" as const), order: g.visuals.layout.cards.length, visible: true }] : g.visuals.layout.cards;
      return ok(withLayout({ ...g, notes: [...g.notes, note] }, { cards }), `Added note "${note.title}".`);
    }
    case "update_note": return ok({ ...g, notes: g.notes.map((n) => (n.id === a.noteId ? { ...n, title: a.title ?? n.title, content: a.content ?? n.content, color: a.color ?? n.color, noteType: a.noteType ?? n.noteType, collapsed: a.collapsed ?? n.collapsed, inNotebook: a.inNotebook ?? n.inNotebook } : n)) }, "Updated note.");
    case "delete_note": return ok(withLayout({ ...g, notes: g.notes.filter((n) => n.id !== a.noteId), notebookPages: g.notebookPages.map((p) => ({ ...p, items: p.items.filter((it) => !(it.kind === "note_ref" && it.entityId === a.noteId)) })) }, { cards: g.visuals.layout.cards.filter((c) => !(c.kind === "note" && c.entityId === a.noteId)) }), "Deleted note.");
    case "add_notebook_page": {
      const id = nextId("page", g.notebookPages.map((p) => p.id), a.id);
      const next = { ...g, notebookPages: [...g.notebookPages, { id, title: a.title.trim() || `Page ${g.notebookPages.length + 1}`, items: a.items ?? [] }] };
      return ok(a.switchTo === false ? next : withNb(next, { activePageId: id }), "Added page.");
    }
    case "update_notebook_page": return ok(mapPage(g, a.pageId, (p) => ({ ...p, title: a.title })), "Updated page.");
    case "select_notebook_page": return g.notebookPages.some((p) => p.id === a.pageId) ? ok(withNb(g, { activePageId: a.pageId }), "Switched page.") : warn(g, "Page not found.");
    case "add_notebook_item": {
      const target = activePage(g, a.pageId);
      const item: NotebookItem = { ...a.item, id: nextId("item", g.notebookPages.flatMap((p) => p.items.map((i) => i.id)), a.item.id) };
      return ok(mapPage(g, target.id, (p) => ({ ...p, items: [...p.items, item] })), "Added item.");
    }
    case "update_notebook_item": return ok(mapPage(g, a.pageId, (p) => ({ ...p, items: p.items.map((it) => (it.id === a.itemId ? { ...it, text: a.text ?? it.text, kind: a.kind ?? it.kind, entityId: a.entityId ?? it.entityId } : it)) })), "Updated item.");
    case "remove_notebook_item": return ok(mapPage(g, a.pageId, (p) => ({ ...p, items: p.items.filter((it) => it.id !== a.itemId) })), "Removed item.");
    case "tear_off_page": return tearOff(g, a);
    case "move_loose_sheet": return ok({ ...g, looseSheets: g.looseSheets.map((s) => (s.id === a.sheetId ? { ...s, x: a.x, y: a.y, z: a.z ?? s.z } : s)) }, "Moved sheet.");
    case "remove_loose_sheet": return ok({ ...g, looseSheets: g.looseSheets.filter((s) => s.id !== a.sheetId) }, "Removed loose sheet.");
    case "remove_saved_sheet": return ok({ ...g, savedSheets: g.savedSheets.filter((s) => s.id !== a.sheetId) }, "Removed saved sheet.");
    case "drop_sheet_to_notebook": return dropSheet(g, a);
    case "link_entity": return applyLink(g, a);
    case "duplicate_entity": return applyDuplicate(g, a);
    case "move_entity": return applyMove(g, a);
    case "transform_entity": return applyTransform(g, a);
    case "resize_card": return ok(withLayout(g, { cards: g.visuals.layout.cards.map((c) => (c.id === a.cardId ? { ...c, size: a.size } : c)) }), "Resized card.");
    case "reorder_cards": {
      const rank = new Map(a.cardIds.map((id, i) => [id, i]));
      return ok(withLayout(g, { cards: [...g.visuals.layout.cards].sort((x, y) => (rank.get(x.id) ?? 999 + x.order) - (rank.get(y.id) ?? 999 + y.order)).map((c, order) => ({ ...c, order })) }), "Reordered layout.");
    }
    case "set_card_visibility": return ok(withLayout(g, { cards: g.visuals.layout.cards.map((c) => (c.id === a.cardId ? { ...c, visible: a.visible } : c)) }), "Updated visibility.");
    case "add_layout_card": return ok(withLayout(g, { cards: [...g.visuals.layout.cards, { ...a.card, order: a.card.order ?? g.visuals.layout.cards.length }] }), "Added layout card.");
    case "update_notebook_visuals": return ok(withNb(g, { ...(a.coverColor ? { coverColor: a.coverColor } : {}), ...(a.paperStyle ? { paperStyle: a.paperStyle } : {}), ...(a.spiralColor ? { spiralColor: a.spiralColor } : {}), ...(a.mode ? { mode: a.mode } : {}) }), "Updated notebook style.");
    case "update_calendar_visuals": {
      const categoryColors = a.categoryColors ? { ...g.visuals.calendar.categoryColors, ...a.categoryColors } : g.visuals.calendar.categoryColors;
      const timeBlocks = a.categoryColors ? g.timeBlocks.map((b) => (a.categoryColors![b.category] ? { ...b, color: a.categoryColors![b.category] } : b)) : g.timeBlocks;
      return ok({ ...g, timeBlocks, visuals: { ...g.visuals, calendar: { ...g.visuals.calendar, ...(a.selectedDate ? { selectedDate: a.selectedDate } : {}), ...(a.view ? { view: a.view } : {}), categoryColors } } }, "Updated calendar style.");
    }
    case "update_layout_visuals": {
      const show = a.showProgressIndicator ?? g.visuals.layout.showProgressIndicator;
      const cards = a.showProgressIndicator !== undefined ? g.visuals.layout.cards.map((c) => (c.kind === "indicator" ? { ...c, visible: show } : c)) : g.visuals.layout.cards;
      return ok(withLayout(g, { showProgressIndicator: show, compactMode: a.compactMode ?? g.visuals.layout.compactMode, cards }), "Updated layout.");
    }
  }
}

function applyLink(g: EntityGraph, a: Extract<EntityAction, { type: "link_entity" }>): DispatchResult {
  if (a.sourceKind === "task" && a.targetKind === "notebook") {
    const task = g.tasks.find((t) => t.id === a.sourceId);
    if (!task) return warn(g, "Task not found.");
    const page = activePage(g, a.pageId);
    return page.items.some((it) => it.kind === "task_ref" && it.entityId === task.id) ? ok(g, "Task already linked.") : dispatchEntityAction(g, { type: "add_notebook_item", pageId: page.id, item: { kind: "task_ref", text: task.title, entityId: task.id } });
  }
  if (a.sourceKind === "task" && a.targetKind === "calendar") return dispatchEntityAction(g, { type: "schedule_task", taskId: a.sourceId, date: a.date ?? g.visuals.calendar.selectedDate, startMin: a.startMin ?? 540, endMin: a.endMin });
  if (a.sourceKind === "notebook_item" && a.targetKind === "task" && a.targetId) {
    const page = activePage(g, a.pageId);
    return dispatchEntityAction(g, { type: "update_notebook_item", pageId: page.id, itemId: a.sourceId, kind: "task_ref", entityId: a.targetId });
  }
  if (a.sourceKind === "note" && (a.targetKind === "task" || a.targetKind === "event" || a.targetKind === "calendar") && a.targetId) {
    return ok({ ...g, notes: g.notes.map((n) => (n.id !== a.sourceId ? n : a.targetKind === "task" ? { ...n, linkedTaskId: a.targetId } : { ...n, linkedEventId: a.targetId })) }, "Linked note.");
  }
  return warn(g, "Unsupported link operation.");
}

function applyDuplicate(g: EntityGraph, a: Extract<EntityAction, { type: "duplicate_entity" }>): DispatchResult {
  if (a.kind === "task") {
    const s = g.tasks.find((t) => t.id === a.entityId);
    return s ? dispatchEntityAction(g, { type: "add_task", title: s.title, priority: s.priority, category: s.category, estimatedMinutes: s.estimatedMinutes, emoji: s.emoji }) : warn(g, "Task not found.");
  }
  if (a.kind === "time_block") {
    const s = g.timeBlocks.find((b) => b.id === a.entityId);
    if (!s) return warn(g, "Time block not found.");
    const startMin = a.startMin ?? s.startMin;
    return dispatchEntityAction(g, { type: "add_time_block", taskId: s.taskId, noteId: s.noteId, title: s.title, date: a.targetDate ?? s.date, startMin, endMin: startMin + (s.endMin - s.startMin), category: s.category, color: s.color });
  }
  if (a.kind === "note") {
    const s = g.notes.find((n) => n.id === a.entityId);
    return s ? dispatchEntityAction(g, { type: "add_note", title: s.title, content: s.content, color: s.color, noteType: s.noteType }) : warn(g, "Note not found.");
  }
  const p = g.notebookPages.find((pg) => pg.id === a.entityId);
  return p ? dispatchEntityAction(g, { type: "add_notebook_page", title: `${p.title} (copie)`, items: p.items.map((it, i) => ({ ...it, id: `dup-${i}-${it.id}` })) }) : warn(g, "Page not found.");
}

function applyMove(g: EntityGraph, a: Extract<EntityAction, { type: "move_entity" }>): DispatchResult {
  if (a.kind === "time_block") return dispatchEntityAction(g, { type: "update_time_block", blockId: a.entityId, date: a.targetDate, startMin: a.startMin, endMin: a.endMin });
  if (a.kind === "loose_sheet") return dispatchEntityAction(g, { type: "move_loose_sheet", sheetId: a.entityId, x: a.x ?? 0, y: a.y ?? 0 });
  if (a.kind === "layout_card" && a.order !== undefined) {
    const ids = g.visuals.layout.cards.map((c) => c.id).filter((id) => id !== a.entityId);
    ids.splice(clamp(a.order, 0, ids.length), 0, a.entityId);
    return dispatchEntityAction(g, { type: "reorder_cards", cardIds: ids });
  }
  if (a.kind === "note") return dispatchEntityAction(g, { type: "update_note", noteId: a.entityId, inNotebook: Boolean(a.targetPageId) });
  if (a.kind === "task_ref" && a.fromPageId && a.targetPageId) {
    const item = g.notebookPages.find((p) => p.id === a.fromPageId)?.items.find((it) => it.id === a.entityId);
    if (!item) return warn(g, "Notebook item not found.");
    return ok(mapPage(mapPage(g, a.fromPageId, (p) => ({ ...p, items: p.items.filter((it) => it.id !== item.id) })), a.targetPageId, (p) => ({ ...p, items: [...p.items, item] })), "Moved ref.");
  }
  return warn(g, "Unsupported move operation.");
}

function applyTransform(g: EntityGraph, a: Extract<EntityAction, { type: "transform_entity" }>): DispatchResult {
  if (a.kind === "notebook" && (a.toKind === "journal" || a.toKind === "notebook")) return dispatchEntityAction(g, { type: "update_notebook_visuals", mode: a.toKind });
  if (a.kind === "note" && (a.toKind === "text" || a.toKind === "checklist" || a.toKind === "memo")) return dispatchEntityAction(g, { type: "update_note", noteId: a.entityId, noteType: a.toKind });
  if (a.kind === "notebook_item" && (a.toKind === "task" || a.toKind === "note")) {
    const page = activePage(g, a.pageId);
    const item = page.items.find((it) => it.id === a.entityId);
    if (!item?.text.trim()) return warn(g, "Notebook item not found.");
    if (a.toKind === "task") {
      const id = nextId("task", g.tasks.map((t) => t.id));
      const res = dispatchEntityAction(g, { type: "add_task", id, title: item.text.trim(), estimatedMinutes: 30 });
      return dispatchEntityAction(res.graph, { type: "update_notebook_item", pageId: page.id, itemId: item.id, kind: "task_ref", entityId: id, text: item.text.trim() });
    }
    const id = nextId("note", g.notes.map((n) => n.id));
    const res = dispatchEntityAction(g, { type: "add_note", id, title: item.text.trim(), inNotebook: true });
    return dispatchEntityAction(res.graph, { type: "update_notebook_item", pageId: page.id, itemId: item.id, kind: "note_ref", entityId: id, text: item.text.trim() });
  }
  if (a.kind === "task" && a.toKind === "note") {
    const task = g.tasks.find((t) => t.id === a.entityId);
    return task ? dispatchEntityAction(g, { type: "add_note", title: task.title, linkedTaskId: task.id }) : warn(g, "Task not found.");
  }
  return warn(g, "Unsupported transform operation.");
}
