import { cleanQuery, isAllowedWebImageUrl, plainText } from "@/engine/webImageSearch";

export type MediaKind = "image" | "video";
export type MediaAspect = "auto" | "square" | "landscape" | "portrait";
export type MediaView = "grid" | "arc";

export interface MediaAssetRef { assetId: string; posterId?: string; kind: MediaKind; mime: string; width?: number; height?: number; durationSec?: number }
/** One verified public photo persisted in board state (upload.wikimedia.org only). */
export interface MediaRemoteRef { url: string; credit?: string; license?: string; sourceUrl?: string; width?: number; height?: number }
export interface MediaItemMeta { title?: string; caption?: string; tags?: string[]; aspect?: MediaAspect; kind?: MediaKind }
export interface MediaBoardState {
  view: MediaView; order: string[]; selected?: string; removed: string[];
  extras: Array<{ id: string; title: string; kind: MediaKind; caption?: string; tags?: string[]; aspect?: MediaAspect }>;
  edits: Record<string, MediaItemMeta>; refs: Record<string, MediaAssetRef>; remote: Record<string, MediaRemoteRef>;
}
export interface DeclaredMediaItem {
  id: string; title: string; kind: MediaKind; caption?: string; tags?: readonly string[]; aspect?: MediaAspect; note?: string; imageQuery?: string;
}
export interface ResolvedMediaEntry {
  id: string; title: string; kind: MediaKind; caption: string; tags: string[]; aspect: MediaAspect; note: string;
  ref?: MediaAssetRef; imageQuery?: string; remoteUrl?: string; credit?: string; license?: string; sourceUrl?: string; isExtra: boolean;
}
export interface WebPhotoInput { title: string; thumbUrl: string; credit?: string; license?: string; sourceUrl?: string; width?: number; height?: number }

const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_ITEMS = 24;
const MAX_TAGS = 4;
const COMMONS_PAGE = "https://commons.wikimedia.org/wiki/";

export function validMediaId(id: string): boolean { return VALID_ID.test(id); }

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
  return { view: "grid", order: [], removed: [], extras: [], edits: {}, refs: {}, remote: {} };
}

function asAspect(value: unknown): MediaAspect { return value === "square" || value === "landscape" || value === "portrait" ? value : "auto"; }
function asKind(value: unknown): MediaKind { return value === "video" ? "video" : "image"; }

function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && validMediaId(id)).slice(0, MAX_ITEMS * 2) : [];
}

function rowsOf(value: unknown, cap: number): Array<[string, Record<string, unknown>]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter(([key, row]) => validMediaId(key) && Boolean(row) && typeof row === "object" && !Array.isArray(row))
    .slice(0, cap) as Array<[string, Record<string, unknown>]>;
}

function readExtras(raw: unknown): MediaBoardState["extras"] {
  const out: MediaBoardState["extras"] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw.slice(0, MAX_ITEMS)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" && validMediaId(row.id) ? row.id : "";
    const title = plainText(row.title, 80);
    if (!id || !title) continue;
    const caption = plainText(row.caption, 140);
    out.push({ id, title, kind: asKind(row.kind), ...(caption ? { caption } : {}), ...(Array.isArray(row.tags) ? { tags: cleanTags(row.tags) } : {}), ...(row.aspect ? { aspect: asAspect(row.aspect) } : {}) });
  }
  return out;
}

function readEdits(raw: unknown): MediaBoardState["edits"] {
  const out: MediaBoardState["edits"] = {};
  for (const [key, row] of rowsOf(raw, MAX_ITEMS * 2)) {
    const title = plainText(row.title, 80);
    const caption = plainText(row.caption, 140);
    out[key] = {
      ...(title ? { title } : {}), ...(typeof row.caption === "string" ? { caption } : {}),
      ...(Array.isArray(row.tags) ? { tags: cleanTags(row.tags) } : {}),
      ...(row.aspect ? { aspect: asAspect(row.aspect) } : {}), ...(row.kind ? { kind: asKind(row.kind) } : {}),
    };
  }
  return out;
}

function readRefs(raw: unknown): MediaBoardState["refs"] {
  const out: MediaBoardState["refs"] = {};
  for (const [key, row] of rowsOf(raw, MAX_ITEMS * 2)) {
    const assetId = typeof row.assetId === "string" ? row.assetId.trim() : "";
    const mime = typeof row.mime === "string" ? row.mime.trim() : "";
    if (!assetId || !mime) continue;
    out[key] = {
      assetId, kind: asKind(row.kind), mime,
      ...(typeof row.posterId === "string" && row.posterId.trim() ? { posterId: row.posterId.trim() } : {}),
      ...(typeof row.width === "number" && row.width > 0 ? { width: Math.round(row.width) } : {}),
      ...(typeof row.height === "number" && row.height > 0 ? { height: Math.round(row.height) } : {}),
      ...(typeof row.durationSec === "number" && row.durationSec >= 0 ? { durationSec: Number(row.durationSec.toFixed(1)) } : {}),
    };
  }
  return out;
}

function readRemote(raw: unknown): MediaBoardState["remote"] {
  const out: MediaBoardState["remote"] = {};
  for (const [key, row] of rowsOf(raw, MAX_ITEMS * 2)) {
    const url = typeof row.url === "string" ? row.url.trim() : "";
    if (!isAllowedWebImageUrl(url)) continue;
    const credit = plainText(row.credit, 90);
    const license = plainText(row.license, 40);
    const sourceUrl = typeof row.sourceUrl === "string" && row.sourceUrl.startsWith(COMMONS_PAGE) ? row.sourceUrl.slice(0, 512) : "";
    out[key] = {
      url, ...(credit ? { credit } : {}), ...(license ? { license } : {}), ...(sourceUrl ? { sourceUrl } : {}),
      ...(typeof row.width === "number" && row.width > 0 ? { width: Math.round(row.width) } : {}),
      ...(typeof row.height === "number" && row.height > 0 ? { height: Math.round(row.height) } : {}),
    };
  }
  return out;
}

export function parseMediaBoardState(raw: unknown): MediaBoardState {
  if (typeof raw !== "string" || !raw.trim()) return emptyMediaBoardState();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyMediaBoardState();
    const row = parsed as Record<string, unknown>;
    const selected = typeof row.selected === "string" && validMediaId(row.selected) ? row.selected : undefined;
    return {
      view: row.view === "arc" ? "arc" : "grid", order: idsOf(row.order), ...(selected ? { selected } : {}),
      removed: idsOf(row.removed), extras: readExtras(row.extras), edits: readEdits(row.edits),
      refs: readRefs(row.refs), remote: readRemote(row.remote),
    };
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
  const remote = Object.entries(state.remote).slice(0, MAX_ITEMS * 2);
  if (remote.length) compact.remote = Object.fromEntries(remote);
  return JSON.stringify(compact);
}

function remoteFields(remote?: MediaRemoteRef): Pick<ResolvedMediaEntry, "remoteUrl" | "credit" | "license" | "sourceUrl"> {
  return remote ? { remoteUrl: remote.url, ...(remote.credit ? { credit: remote.credit } : {}), ...(remote.license ? { license: remote.license } : {}), ...(remote.sourceUrl ? { sourceUrl: remote.sourceUrl } : {}) } : {};
}

export function resolveMediaEntries(declared: readonly DeclaredMediaItem[], state: MediaBoardState): ResolvedMediaEntry[] {
  const hidden = new Set(state.removed);
  const byId = new Map<string, ResolvedMediaEntry>();
  const baseOrder: string[] = [];
  for (const item of declared) {
    if (!validMediaId(item.id) || hidden.has(item.id) || byId.has(item.id)) continue;
    const edit = state.edits[item.id];
    const ref = state.refs[item.id];
    const imageQuery = cleanQuery(item.imageQuery ?? "");
    byId.set(item.id, {
      id: item.id, title: edit?.title ?? (item.title.trim().slice(0, 80) || item.id),
      kind: ref?.kind ?? edit?.kind ?? asKind(item.kind), caption: (edit?.caption ?? item.caption ?? "").trim().slice(0, 140),
      tags: edit?.tags ?? cleanTags(item.tags), aspect: edit?.aspect ?? asAspect(item.aspect),
      note: (item.note ?? "").trim().slice(0, 120), ...(imageQuery ? { imageQuery } : {}),
      ...remoteFields(state.remote[item.id]), ...(ref ? { ref } : {}), isExtra: false,
    });
    baseOrder.push(item.id);
  }
  for (const extra of state.extras) {
    if (hidden.has(extra.id) || byId.has(extra.id)) continue;
    const edit = state.edits[extra.id];
    const ref = state.refs[extra.id];
    byId.set(extra.id, {
      id: extra.id, title: edit?.title ?? extra.title, kind: ref?.kind ?? edit?.kind ?? extra.kind,
      caption: (edit?.caption ?? extra.caption ?? "").trim().slice(0, 140),
      tags: edit?.tags ?? cleanTags(extra.tags), aspect: edit?.aspect ?? asAspect(extra.aspect),
      note: "", ...remoteFields(state.remote[extra.id]), ...(ref ? { ref } : {}), isExtra: true,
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

export function remoteMediaFrom(photo: WebPhotoInput): MediaRemoteRef | null {
  const url = photo.thumbUrl.trim();
  if (!isAllowedWebImageUrl(url)) return null;
  const credit = plainText(photo.credit, 90);
  const license = plainText(photo.license, 40);
  return {
    url, ...(credit ? { credit } : {}), ...(license ? { license } : {}),
    ...(photo.sourceUrl?.startsWith(COMMONS_PAGE) ? { sourceUrl: photo.sourceUrl.slice(0, 512) } : {}),
    ...(photo.width && photo.width > 0 ? { width: Math.round(photo.width) } : {}),
    ...(photo.height && photo.height > 0 ? { height: Math.round(photo.height) } : {}),
  };
}

export function attachRemoteMedia(state: MediaBoardState, photo: WebPhotoInput, existing: ReadonlySet<string>): { state: MediaBoardState; id: string } | null {
  const remote = remoteMediaFrom(photo);
  if (!remote) return null;
  const title = plainText(photo.title, 80) || "Web photo";
  const id = makeExtraMediaId(title, new Set([...existing, ...state.removed]));
  const width = photo.width ?? 0;
  const height = photo.height ?? 0;
  const aspect: MediaAspect = width > height * 1.15 ? "landscape" : height > width * 1.15 ? "portrait" : "square";
  return { id, state: { ...state, selected: id, extras: [...state.extras, { id, title, kind: "image", aspect }], remote: { ...state.remote, [id]: remote } } };
}

export function pendingRemoteQueries(entries: readonly ResolvedMediaEntry[]): Array<{ id: string; query: string }> {
  return entries
    .filter((entry) => entry.kind === "image" && Boolean(entry.imageQuery) && !entry.ref && !entry.remoteUrl)
    .map((entry) => ({ id: entry.id, query: entry.imageQuery ?? "" }));
}

/** Persist newly resolved photos only for live ids, never overwriting an existing or removed choice. */
export function mergeRemotePhotos(state: MediaBoardState, found: Record<string, MediaRemoteRef>): MediaBoardState {
  const missing = Object.fromEntries(Object.entries(found).filter(([id, remote]) => validMediaId(id) && isAllowedWebImageUrl(remote.url) && !state.remote[id] && !state.removed.includes(id)));
  return Object.keys(missing).length ? { ...state, remote: { ...state.remote, ...missing } } : state;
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
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, "0")}`;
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
    ...prev, ...patch,
    ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 80) } : {}),
    ...(patch.caption !== undefined ? { caption: patch.caption.trim().slice(0, 140) } : {}),
    ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
  };
  return { ...state, edits: { ...state.edits, [id]: next } };
}

export function removeMediaItem(state: MediaBoardState, id: string, isExtra: boolean): MediaBoardState {
  const nextRefs = { ...state.refs };
  delete nextRefs[id];
  const nextRemote = { ...state.remote };
  delete nextRemote[id];
  const nextEdits = { ...state.edits };
  delete nextEdits[id];
  return {
    ...state, selected: state.selected === id ? undefined : state.selected,
    order: state.order.filter((item) => item !== id),
    extras: isExtra ? state.extras.filter((item) => item.id !== id) : state.extras,
    removed: isExtra || state.removed.includes(id) ? state.removed : [...state.removed, id],
    edits: nextEdits, refs: nextRefs, remote: nextRemote,
  };
}
