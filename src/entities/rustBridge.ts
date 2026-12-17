import { dispatchEntityAction } from "./dispatcher";
import type { EntityAction, EntityGraph, LayoutCard, NotebookItem, NotebookPage, NoteEntity, TaskEntity, TimeBlockEntity } from "./types";

type RustPayload = Record<string, unknown>;
const clampInt = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(v)));
const safeId = (raw?: string): string | undefined => (raw && /^[A-Za-z0-9_-]{1,64}$/.test(raw.trim()) ? raw.trim() : undefined);
const validDate = (raw?: string): string | undefined => (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : undefined);
const toItems = (items: readonly NotebookItem[]): RustPayload[] =>
  items.map((it) => ({ id: it.id, kind: it.kind, text: it.text, ...(it.entityId ? { entity_id: it.entityId } : {}) }));
const toCard = (c: LayoutCard): RustPayload => ({
  type: "upsert_layout_card", id: c.id, card_kind: c.kind, ...(c.entityId ? { entity_id: c.entityId } : {}), size: c.size, order: c.order, visible: c.visible,
});
const taskPayload = (t: Pick<TaskEntity, "title" | "priority" | "category" | "status" | "estimatedMinutes" | "emoji"> & { id?: string }): RustPayload => ({
  type: "create_task", ...(t.id ? { id: t.id } : {}), title: t.title, priority: t.priority, category: t.category, status: t.status,
  ...(t.estimatedMinutes !== undefined ? { estimated_minutes: clampInt(t.estimatedMinutes, 5, 720) } : {}), ...(t.emoji ? { emoji: t.emoji } : {}),
});
const blockPayload = (b: Pick<TimeBlockEntity, "title" | "date" | "startMin" | "endMin" | "category" | "taskId" | "noteId"> & { id?: string }): RustPayload => ({
  type: "create_time_block", ...(b.id ? { id: b.id } : {}), ...(b.taskId ? { task_id: b.taskId } : {}), ...(b.noteId ? { note_id: b.noteId } : {}),
  title: b.title, date: b.date, start_min: b.startMin, end_min: b.endMin, category: b.category,
});
const notePayload = (n: Pick<NoteEntity, "title" | "content" | "color" | "noteType" | "inNotebook" | "linkedTaskId" | "linkedEventId"> & { id?: string }): RustPayload => ({
  type: "create_note", ...(n.id ? { id: n.id } : {}), title: n.title, content: n.content, color: n.color, note_type: n.noteType, in_notebook: n.inNotebook,
  ...(n.linkedTaskId ? { linked_task_id: n.linkedTaskId } : {}), ...(n.linkedEventId ? { linked_event_id: n.linkedEventId } : {}),
});
const pagePayload = (p: NotebookPage, id?: string): RustPayload => ({ type: "create_notebook_page", ...(id ? { id } : {}), title: p.title, items: toItems(p.items) });

function mapAction(a: EntityAction, prev: EntityGraph, next: EntityGraph, applied: boolean): RustPayload[] {
  const activePageId = prev.visuals.notebook.activePageId || prev.notebookPages[0]?.id;
  const fallbackDate = validDate(prev.visuals.calendar.selectedDate) ?? "2026-12-14";
  switch (a.type) {
    case "add_task": {
      if (!a.title.trim()) return [];
      const id = safeId((applied ? next.tasks.at(-1)?.id : undefined) ?? a.id);
      return [taskPayload({ id, title: a.title.trim(), priority: a.priority ?? "normal", category: a.category ?? "general", status: a.status ?? "pending", estimatedMinutes: a.estimatedMinutes, emoji: a.emoji })];
    }
    case "toggle_task": return [a.status !== undefined ? { type: "update_task", task_id: a.taskId, status: a.status } : { type: "toggle_task", task_id: a.taskId }];
    case "update_task": return [{ type: "update_task", task_id: a.taskId, ...(a.title?.trim() ? { title: a.title.trim() } : {}), ...(a.status !== undefined ? { status: a.status } : {}), ...(a.priority !== undefined ? { priority: a.priority } : {}), ...(a.category !== undefined ? { category: a.category.trim() } : {}), ...(a.estimatedMinutes !== undefined ? { estimated_minutes: clampInt(a.estimatedMinutes, 5, 720) } : {}), ...(a.emoji !== undefined ? { emoji: a.emoji || null } : {}) }];
    case "delete_task": return [{ type: "delete_task_permanent", task_id: a.taskId, confirmed: Boolean(a.confirmed) }];
    case "add_time_block": {
      const s = clampInt(a.startMin, 0, 1435);
      return [blockPayload({ id: safeId((applied ? next.timeBlocks.at(-1)?.id : undefined) ?? a.id), taskId: a.taskId, noteId: a.noteId, title: a.title.trim() || "Block", date: validDate(a.date) ?? fallbackDate, startMin: s, endMin: clampInt(a.endMin, s + 5, 1440), category: a.category ?? "work" })];
    }
    case "update_time_block": {
      const out: RustPayload[] = [];
      const blk = prev.timeBlocks.find((b) => b.id === a.blockId);
      if (a.date !== undefined || a.startMin !== undefined || a.endMin !== undefined) {
        const s = a.startMin !== undefined ? clampInt(a.startMin, 0, 1435) : blk?.startMin;
        const e = a.endMin !== undefined ? clampInt(a.endMin, (s ?? 0) + 5, 1440) : (blk && a.startMin !== undefined ? clampInt(s! + Math.max(5, blk.endMin - blk.startMin), s! + 5, 1440) : undefined);
        out.push({ type: "move_time_block", block_id: a.blockId, ...(validDate(a.date) ? { date: a.date } : {}), ...(s !== undefined ? { start_min: s } : {}), ...(e !== undefined ? { end_min: e } : {}) });
      }
      if (a.title?.trim() || a.category !== undefined) out.push({ type: "update_time_block", block_id: a.blockId, ...(a.title?.trim() ? { title: a.title.trim() } : {}), ...(a.category !== undefined ? { category: a.category } : {}) });
      return out;
    }
    case "remove_time_block": return [{ type: "delete_time_block", block_id: a.blockId }];
    case "schedule_task": {
      const s = clampInt(a.startMin, 0, 1435), id = safeId((applied ? next.timeBlocks.at(-1)?.id : undefined) ?? a.blockId);
      return [{ type: "schedule_task", ...(id ? { id } : {}), task_id: a.taskId, date: validDate(a.date) ?? fallbackDate, start_min: s, ...(a.endMin !== undefined ? { end_min: clampInt(a.endMin, s + 5, 1440) } : {}) }];
    }
    case "reschedule_pending": {
      const pending = new Set(prev.tasks.filter((t) => t.status !== "done").map((t) => t.id)), toDate = validDate(a.toDate);
      return toDate ? prev.timeBlocks.filter((b) => b.date === a.fromDate && b.taskId && pending.has(b.taskId)).map((b) => ({ type: "move_time_block", block_id: b.id, date: toDate })) : [];
    }
    case "trim_schedule_capacity": {
      if (!applied) return [];
      const after = new Map(next.timeBlocks.map((b) => [b.id, b]));
      return prev.timeBlocks.filter((b) => b.date === a.date && Boolean(b.taskId)).flatMap((b): RustPayload[] => {
        const k = after.get(b.id);
        if (!k) return [{ type: "delete_time_block", block_id: b.id }];
        return k.startMin !== b.startMin || k.endMin !== b.endMin ? [{ type: "move_time_block", block_id: b.id, date: k.date, start_min: k.startMin, end_min: k.endMin }] : [];
      });
    }
    case "add_note": {
      const out = [notePayload({ id: safeId((applied ? next.notes.at(-1)?.id : undefined) ?? a.id), title: a.title.trim() || "Note", content: a.content ?? "", color: a.color ?? "#F6F1E7", noteType: a.noteType ?? "text", inNotebook: Boolean(a.inNotebook), linkedTaskId: a.linkedTaskId, linkedEventId: a.linkedEventId })];
      const card = a.addLayoutCard && applied ? next.visuals.layout.cards.at(-1) : undefined;
      return card ? [...out, toCard(card)] : out;
    }
    case "update_note": return [{ type: "update_note", note_id: a.noteId, ...(a.title !== undefined ? { title: a.title } : {}), ...(a.content !== undefined ? { content: a.content } : {}), ...(a.color !== undefined ? { color: a.color } : {}), ...(a.noteType !== undefined ? { note_type: a.noteType } : {}), ...(a.collapsed !== undefined ? { collapsed: a.collapsed } : {}), ...(a.inNotebook !== undefined ? { in_notebook: a.inNotebook } : {}) }];
    case "delete_note": return [{ type: "delete_note", note_id: a.noteId }];
    case "add_notebook_page": {
      const p = applied ? next.notebookPages.at(-1) : undefined;
      const out = [pagePayload(p ?? { id: "", title: a.title.trim() || "Page", items: a.items ?? [] }, safeId(p?.id ?? a.id))];
      return a.switchTo !== false && applied ? [...out, { type: "update_notebook_visuals", active_page: next.notebookPages.length - 1 }] : out;
    }
    case "update_notebook_page": return [{ type: "rename_notebook_page", page_id: a.pageId, title: a.title }];
    case "select_notebook_page": { const idx = prev.notebookPages.findIndex((p) => p.id === a.pageId); return idx >= 0 ? [{ type: "update_notebook_visuals", active_page: idx }] : []; }
    case "add_notebook_item": {
      const pageId = a.pageId && prev.notebookPages.some((p) => p.id === a.pageId) ? a.pageId : activePageId;
      if (!pageId) return [];
      const item = applied ? next.notebookPages.find((p) => p.id === pageId)?.items.at(-1) : undefined;
      const id = safeId(item?.id ?? a.item.id), entityId = item?.entityId ?? a.item.entityId;
      return [{ type: "add_notebook_item", ...(id ? { id } : {}), page_id: pageId, item_kind: item?.kind ?? a.item.kind, text: item?.text ?? a.item.text, ...(entityId ? { entity_id: entityId } : {}) }];
    }
    case "update_notebook_item": return [{ type: "update_notebook_item", page_id: a.pageId, item_id: a.itemId, ...(a.kind !== undefined ? { item_kind: a.kind } : {}), ...(a.text !== undefined ? { text: a.text } : {}), ...(a.entityId !== undefined ? { entity_id: a.entityId || null } : {}) }];
    case "remove_notebook_item": return [{ type: "delete_notebook_item", page_id: a.pageId, item_id: a.itemId }];
    case "tear_off_page": {
      const pageId = a.pageId ?? activePageId;
      if (!pageId || !prev.notebookPages.some((p) => p.id === pageId)) return [];
      const out: RustPayload[] = [{ type: "tear_page", page_id: pageId, to_saved: a.saveSheet !== false, x: Math.round(a.x ?? 48), y: Math.round(a.y ?? 48) }];
      const loose = a.saveSheet !== false && a.looseSheet && applied ? next.looseSheets.at(-1) : undefined;
      if (loose) out.push({ type: "place_loose_sheet", sheet_id: loose.id, page: { id: loose.page.id, title: loose.page.title, items: toItems(loose.page.items) }, ruling: loose.ruling, x: Math.round(loose.x), y: Math.round(loose.y), z: loose.z });
      if (applied && prev.notebookPages.length === 1 && next.notebookPages.length === 1 && next.notebookPages[0]?.id !== pageId) out.push(pagePayload(next.notebookPages[0]!, next.notebookPages[0]!.id));
      return out;
    }
    case "move_loose_sheet": return [{ type: "place_loose_sheet", sheet_id: a.sheetId, x: Math.round(a.x), y: Math.round(a.y), ...(a.z !== undefined ? { z: Math.max(0, Math.round(a.z)) } : {}) }];
    case "remove_loose_sheet":
    case "remove_saved_sheet": return [{ type: "trash_sheet", sheet_id: a.sheetId }];
    case "drop_sheet_to_notebook": return [{ type: "drop_sheet_on_notebook", sheet_id: a.sheetId, keep_copy: a.source === "saved" }];
    case "link_entity": {
      const pid = a.pageId ?? activePageId;
      if (a.sourceKind === "task" && a.targetKind === "notebook") return [{ type: "transfer", mode: "link", source_kind: "task", source_id: a.sourceId, target_kind: "notebook_page", ...(pid ? { target_page_id: pid } : {}), preserve_link: true }];
      if (a.sourceKind === "task" && a.targetKind === "calendar") { const s = clampInt(a.startMin ?? 540, 0, 1435); return [{ type: "transfer", mode: "link", source_kind: "task", source_id: a.sourceId, target_kind: "calendar", date: validDate(a.date) ?? fallbackDate, start_min: s, ...(a.endMin !== undefined ? { end_min: clampInt(a.endMin, s + 5, 1440) } : {}), preserve_link: true }]; }
      if (a.sourceKind === "notebook_item" && a.targetKind === "task" && a.targetId && pid) return [{ type: "update_notebook_item", page_id: pid, item_id: a.sourceId, item_kind: "task_ref", entity_id: a.targetId }];
      if (a.sourceKind === "note" && a.targetId && (a.targetKind === "task" || a.targetKind === "event" || a.targetKind === "calendar")) return [{ type: "update_note", note_id: a.sourceId, ...(a.targetKind === "task" ? { linked_task_id: a.targetId } : { linked_event_id: a.targetId }) }];
      return [];
    }
    case "duplicate_entity": {
      if (!applied) return [];
      if (a.kind === "task") { const t = next.tasks.at(-1); return t ? [taskPayload(t)] : []; }
      if (a.kind === "time_block") { const b = next.timeBlocks.at(-1); return b ? [blockPayload(b)] : []; }
      if (a.kind === "note") { const n = next.notes.at(-1); return n ? [notePayload(n)] : []; }
      const p = next.notebookPages.at(-1); return p ? [pagePayload(p, p.id)] : [];
    }
    case "move_entity": {
      if (a.kind === "time_block") { const s = a.startMin !== undefined ? clampInt(a.startMin, 0, 1435) : undefined; return [{ type: "move_time_block", block_id: a.entityId, ...(validDate(a.targetDate) ? { date: a.targetDate } : {}), ...(s !== undefined ? { start_min: s } : {}), ...(a.endMin !== undefined ? { end_min: clampInt(a.endMin, (s ?? 0) + 5, 1440) } : {}) }]; }
      if (a.kind === "loose_sheet") return [{ type: "place_loose_sheet", sheet_id: a.entityId, x: Math.round(a.x ?? 0), y: Math.round(a.y ?? 0) }];
      if (a.kind === "layout_card" && applied) return [{ type: "reorder_layout", order: next.visuals.layout.cards.map((c) => c.id) }];
      if (a.kind === "note") return [{ type: "update_note", note_id: a.entityId, in_notebook: Boolean(a.targetPageId) }];
      if (a.kind === "task_ref" && a.fromPageId && a.targetPageId) return [{ type: "transfer", mode: "move", source_kind: "notebook_item", source_id: a.entityId, source_page_id: a.fromPageId, target_kind: "notebook_page", target_page_id: a.targetPageId }];
      return [];
    }
    case "transform_entity": {
      if (a.kind === "note" && (a.toKind === "text" || a.toKind === "checklist" || a.toKind === "memo")) return [{ type: "update_note", note_id: a.entityId, note_type: a.toKind }];
      if (a.kind === "task" && a.toKind === "note") return [{ type: "transfer", mode: "transform", source_kind: "task", source_id: a.entityId, target_kind: "note", preserve_link: true }];
      if (a.kind === "notebook_item" && (a.toKind === "task" || a.toKind === "note")) { const pid = a.pageId ?? activePageId; return pid ? [{ type: "transfer", mode: "transform", source_kind: "notebook_item", source_id: a.entityId, source_page_id: pid, target_kind: a.toKind, preserve_link: true }] : []; }
      return [];
    }
    case "resize_card":
    case "set_card_visibility": { const c = next.visuals.layout.cards.find((x) => x.id === a.cardId); return c ? [toCard(c)] : []; }
    case "add_layout_card": { const c = next.visuals.layout.cards.find((x) => x.id === a.card.id); return c ? [toCard(c)] : []; }
    case "reorder_cards": return [{ type: "reorder_layout", order: a.cardIds }];
    case "update_notebook_visuals": return a.coverColor || a.paperStyle || a.spiralColor ? [{ type: "update_notebook_visuals", ...(a.coverColor ? { cover_color: a.coverColor } : {}), ...(a.paperStyle ? { paper_style: a.paperStyle } : {}), ...(a.spiralColor ? { spiral_color: a.spiralColor } : {}) }] : [];
    case "update_calendar_visuals": return a.view || validDate(a.selectedDate) || a.categoryColors ? [{ type: "update_calendar_visuals", ...(a.view ? { view: a.view } : {}), ...(validDate(a.selectedDate) ? { selected_date: a.selectedDate } : {}), ...(a.categoryColors ? { category_colors: next.visuals.calendar.categoryColors } : {}) }] : [];
    case "update_layout_visuals": return a.showProgressIndicator !== undefined ? next.visuals.layout.cards.filter((c) => c.kind === "indicator").map(toCard) : [];
  }
}

export function toRustActions(actions: readonly EntityAction[], graphBefore: EntityGraph): RustPayload[] {
  let current = graphBefore;
  return actions.flatMap((action) => {
    const res = dispatchEntityAction(current, action);
    const out = mapAction(action, current, res.graph, res.applied);
    if (res.applied) current = res.graph;
    return out;
  });
}
