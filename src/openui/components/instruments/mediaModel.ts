export type MediaKind = "image" | "video";
export type MediaAspect = "auto" | "square" | "landscape" | "portrait";
export type MediaView = "grid" | "arc";

export interface MediaAssetRef {
  assetId: string;
  posterId?: string;
  kind: MediaKind;
  mime: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface MediaItemMeta {
  title?: string;
  caption?: string;
  tags?: string[];
  aspect?: MediaAspect;
  kind?: MediaKind;
}

export interface MediaBoardState {
  view: MediaView;
  order: string[];
  selected?: string;
  removed: string[];
  extras: Array<{ id: string; title: string; kind: MediaKind; caption?: string; tags?: string[]; aspect?: MediaAspect }>;
  edits: Record<string, MediaItemMeta>;
  refs: Record<string, MediaAssetRef>;
}

export interface DeclaredMediaItem {
  id: string;
  title: string;
  kind: MediaKind;
  caption?: string;
  tags?: readonly string[];
  aspect?: MediaAspect;
  note?: string;
}

export interface ResolvedMediaEntry {
  id: string;
  title: string;
  kind: MediaKind;
  caption: string;
  tags: string[];
  aspect: MediaAspect;
  note: string;
  ref?: MediaAssetRef;
  isExtra: boolean;
}

const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_ITEMS = 24;
const MAX_TAGS = 4;

export function validMediaId(id: string): boolean {
  return VALID_ID.test(id);
}

export function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of raw) {
    if (typeof tag !== "string") continue;
    const clean = tag.trim().slice(0, 24);
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export function emptyMediaBoardState(): MediaBoardState {
  return { view: "grid", order: [], removed: [], extras: [], edits: {}, refs: {} };
}

function asAspect(value: unknown): MediaAspect {
  return value === "square" || value === "landscape" || value === "portrait" ? value : "auto";
}

function asKind(value: unknown): MediaKind {
  return value === "video" ? "video" : "image";
}

export function parseMediaBoardState(raw: string): MediaBoardState {
  if (!raw.trim()) return emptyMediaBoardState();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyMediaBoardState();
    const view: MediaView = parsed.view === "arc" ? "arc" : "grid";
    const order = Array.isArray(parsed.order) ? parsed.order.filter((id): id is string => typeof id === "string" && validMediaId(id)).slice(0, MAX_ITEMS * 2) : [];
    const removed = Array.isArray(parsed.removed) ? parsed.removed.filter((id): id is string => typeof id === "string" && validMediaId(id)).slice(0, MAX_ITEMS * 2) : [];
    const selected = typeof parsed.selected === "string" && validMediaId(parsed.selected) ? parsed.selected : undefined;
    const extras: MediaBoardState["extras"] = [];
    if (Array.isArray(parsed.extras)) {
      for (const item of parsed.extras.slice(0, MAX_ITEMS)) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const id = typeof row.id === "string" && validMediaId(row.id) ? row.id : "";
        const title = typeof row.title === "string" ? row.title.trim().slice(0, 80) : "";
        if (!id || !title) continue;
        extras.push({
          id,
          title,
          kind: asKind(row.kind),
          ...(typeof row.caption === "string" && row.caption.trim() ? { caption: row.caption.trim().slice(0, 140) } : {}),
          ...(Array.isArray(row.tags) ? { tags: cleanTags(row.tags) } : {}),
          ...(row.aspect ? { aspect: asAspect(row.aspect) } : {}),
        });
      }
    }
    const edits: MediaBoardState["edits"] = {};
    if (parsed.edits && typeof parsed.edits === "object" && !Array.isArray(parsed.edits)) {
      for (const [key, val] of Object.entries(parsed.edits as Record<string, unknown>).slice(0, MAX_ITEMS * 2)) {
        if (!validMediaId(key) || !val || typeof val !== "object") continue;
        const row = val as Record<string, unknown>;
        edits[key] = {
          ...(typeof row.title === "string" && row.title.trim() ? { title: row.title.trim().slice(0, 80) } : {}),
          ...(typeof row.caption === "string" ? { caption: row.caption.trim().slice(0, 140) } : {}),
          ...(Array.isArray(row.tags) ? { tags: cleanTags(row.tags) } : {}),
          ...(row.aspect ? { aspect: asAspect(row.aspect) } : {}),
          ...(row.kind ? { kind: asKind(row.kind) } : {}),
        };
      }
    }
    const refs: MediaBoardState["refs"] = {};
    if (parsed.refs && typeof parsed.refs === "object" && !Array.isArray(parsed.refs)) {
      for (const [key, val] of Object.entries(parsed.refs as Record<string, unknown>).slice(0, MAX_ITEMS * 2)) {
        if (!validMediaId(key) || !val || typeof val !== "object") continue;
        const row = val as Record<string, unknown>;
        const assetId = typeof row.assetId === "string" ? row.assetId.trim() : "";
        const mime = typeof row.mime === "string" ? row.mime.trim() : "";
        if (!assetId || !mime) continue;
        refs[key] = {
          assetId,
          kind: asKind(row.kind),
          mime,
          ...(typeof row.posterId === "string" && row.posterId.trim() ? { posterId: row.posterId.trim() } : {}),
          ...(typeof row.width === "number" && row.width > 0 ? { width: Math.round(row.width) } : {}),
          ...(typeof row.height === "number" && row.height > 0 ? { height: Math.round(row.height) } : {}),
          ...(typeof row.durationSec === "number" && row.durationSec >= 0 ? { durationSec: Number(row.durationSec.toFixed(1)) } : {}),
        };
      }
    }
    return { view, order, ...(selected ? { selected } : {}), removed, extras, edits, refs };
  } catch {
    return emptyMediaBoardState();
  }
}

export function serializeMediaBoardState(state: MediaBoardState): string {
  const compact: Record<string, unknown> = { view: state.view };
  if (state.order.length) compact.order = state.order.slice(0, MAX_ITEMS * 2);
  if (state.selected) compact.selected = state.selected;
  if (state.removed.length) compact.removed = state.removed.slice(0, MAX_ITEMS * 2);
  if (state.extras.length) compact.extras = state.extras.slice(0, MAX_ITEMS);
  if (Object.keys(state.edits).length) compact.edits = state.edits;
  if (Object.keys(state.refs).length) compact.refs = state.refs;
  return JSON.stringify(compact);
}

export function resolveMediaEntries(declared: readonly DeclaredMediaItem[], state: MediaBoardState): ResolvedMediaEntry[] {
  const hidden = new Set(state.removed);
  const byId = new Map<string, ResolvedMediaEntry>();
  const baseOrder: string[] = [];
  for (const item of declared) {
    if (!validMediaId(item.id) || hidden.has(item.id) || byId.has(item.id)) continue;
    const edit = state.edits[item.id];
    const ref = state.refs[item.id];
    byId.set(item.id, {
      id: item.id,
      title: edit?.title ?? (item.title.trim().slice(0, 80) || item.id),
      kind: ref?.kind ?? edit?.kind ?? asKind(item.kind),
      caption: (edit?.caption ?? item.caption ?? "").trim().slice(0, 140),
      tags: edit?.tags ?? cleanTags(item.tags),
      aspect: edit?.aspect ?? asAspect(item.aspect),
      note: (item.note ?? "").trim().slice(0, 120),
      ...(ref ? { ref } : {}),
      isExtra: false,
    });
    baseOrder.push(item.id);
  }
  for (const extra of state.extras) {
    if (hidden.has(extra.id) || byId.has(extra.id)) continue;
    const edit = state.edits[extra.id];
    const ref = state.refs[extra.id];
    byId.set(extra.id, {
      id: extra.id,
      title: edit?.title ?? extra.title,
      kind: ref?.kind ?? edit?.kind ?? extra.kind,
      caption: (edit?.caption ?? extra.caption ?? "").trim().slice(0, 140),
      tags: edit?.tags ?? cleanTags(extra.tags),
      aspect: edit?.aspect ?? asAspect(extra.aspect),
      note: "",
      ...(ref ? { ref } : {}),
      isExtra: true,
    });
    baseOrder.push(extra.id);
  }
  const seen = new Set<string>();
  const resolved: ResolvedMediaEntry[] = [];
  for (const id of state.order) {
    const entry = byId.get(id);
    if (!entry || seen.has(id)) continue;
    seen.add(id);
    resolved.push(entry);
  }
  for (const id of baseOrder) {
    const entry = byId.get(id);
    if (!entry || seen.has(id)) continue;
    seen.add(id);
    resolved.push(entry);
  }
  return resolved.slice(0, MAX_ITEMS);
}

export function reorderMediaItem(entries: readonly ResolvedMediaEntry[], state: MediaBoardState, id: string, delta: number): MediaBoardState {
  const ids = entries.map((e) => e.id);
  const from = ids.indexOf(id);
  if (from < 0) return state;
  const to = Math.max(0, Math.min(ids.length - 1, from + delta));
  if (from === to) return state;
  const nextOrder = ids.slice();
  const [moved] = nextOrder.splice(from, 1);
  if (moved) nextOrder.splice(to, 0, moved);
  return { ...state, order: nextOrder };
}

export function formatMediaDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function makeExtraMediaId(title: string, existing: ReadonlySet<string>): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "media";
  if (!existing.has(slug)) return slug;
  let n = 2;
  while (existing.has(`${slug}-${n}`)) n += 1;
  return `${slug}-${n}`;
}

export function upsertMediaMeta(state: MediaBoardState, id: string, patch: MediaItemMeta): MediaBoardState {
  const prev = state.edits[id] ?? {};
  const next: MediaItemMeta = {
    ...prev,
    ...patch,
    ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 80) } : {}),
    ...(patch.caption !== undefined ? { caption: patch.caption.trim().slice(0, 140) } : {}),
    ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
  };
  return { ...state, edits: { ...state.edits, [id]: next } };
}

export function removeMediaItem(state: MediaBoardState, id: string, isExtra: boolean): MediaBoardState {
  const nextRefs = { ...state.refs };
  delete nextRefs[id];
  const nextEdits = { ...state.edits };
  delete nextEdits[id];
  return {
    ...state,
    selected: state.selected === id ? undefined : state.selected,
    order: state.order.filter((item) => item !== id),
    extras: isExtra ? state.extras.filter((item) => item.id !== id) : state.extras,
    removed: isExtra || state.removed.includes(id) ? state.removed : [...state.removed, id],
    edits: nextEdits,
    refs: nextRefs,
  };
}
