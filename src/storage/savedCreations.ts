import { useSyncExternalStore } from "react";
import type { ToolInk } from "@/engine/toolCatalog";
import type { NotebookPaper } from "@/engine/notebookIntent";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { buildCreationPreview } from "./creationPreview";

export type CreationKind = "notebook" | "outil" | "dev" | "workspace" | "monid" | "rich";

export interface CreationPreview {
  readonly kind: CreationKind; readonly headline?: string; readonly lines: readonly string[];
  readonly paperStyle?: NotebookPaper; readonly pageCount?: number;
  readonly doneCount?: number; readonly totalCount?: number; readonly bars?: readonly number[];
}
export interface SavedCreation {
  readonly v: 1; readonly id: string; readonly kind: CreationKind; readonly toolId?: string;
  readonly title: string; readonly ink: ToolInk; readonly code: string;
  readonly state: Readonly<Record<string, unknown>>; readonly toolStateSnapshot?: unknown;
  readonly preview: CreationPreview; readonly createdAt: number; readonly updatedAt: number;
}
export interface SaveCreationInput {
  readonly id?: string; readonly kind: CreationKind; readonly toolId?: string; readonly title: string;
  readonly ink?: ToolInk; readonly code: string; readonly state?: Readonly<Record<string, unknown>>;
  readonly toolStateSnapshot?: unknown; readonly preview?: CreationPreview;
}

export const CREATIONS_STORAGE_KEY = "forma-saved-creations-v1";
export const MAX_SAVED_CREATIONS = 60;
export const MAX_CREATIONS_BYTES = 1_500_000;
export const OPEN_CREATIONS_EVENT = "forma:open-creations-folder";
export const OPEN_CREATION_EVENT = "forma:open-saved-creation";
export const CREATION_SAVED_EVENT = "forma:creation-saved";
export const OUTIL_SAVE_EVENT = "forma:outil-save";

const EMPTY_LIST: readonly SavedCreation[] = Object.freeze([]);
const EMPTY_RECORD: Readonly<Record<string, unknown>> = Object.freeze({});
const KINDS: readonly CreationKind[] = ["notebook", "outil", "dev", "workspace", "monid", "rich"];
const INKS: readonly ToolInk[] = ["amber", "prussian", "terra", "forest", "verm"];
const encoder = new TextEncoder();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const inList = (list: readonly string[], v: unknown): v is string => typeof v === "string" && list.includes(v);

/** Cleans a display title: strips file extensions, normalizes separators, caps at 60 chars. */
export function cleanCreationTitle(raw: string, fallback = "Création"): string {
  let title = raw.trim();
  for (let pass = 0; pass < 2; pass += 1) {
    const next = title.replace(/\.(?:md|csv|json|txt|openui)$/i, "").trim();
    if (next === title) break;
    title = next;
  }
  if (title && !/\s/.test(title)) title = title.replace(/_/g, " ");
  title = title.replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return title || fallback;
}

const defaultInk = (kind: CreationKind): ToolInk => (kind === "dev" || kind === "rich" ? "prussian" : "amber");
const revivePaper = (raw: unknown): NotebookPaper | undefined => (inList(["lined", "grid", "dotted", "blank"], raw) ? (raw as NotebookPaper) : undefined);

function revivePreview(raw: unknown, kind: CreationKind): CreationPreview | null {
  if (!isRecord(raw)) return null;
  const lines = Array.isArray(raw.lines) ? raw.lines.filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 64)).slice(0, 5) : [];
  const headline = typeof raw.headline === "string" ? raw.headline.slice(0, 36) : undefined;
  const paperStyle = revivePaper(raw.paperStyle);
  const bars = Array.isArray(raw.bars) ? raw.bars.filter((b): b is number => typeof b === "number" && Number.isFinite(b)).map((b) => Math.max(0, Math.min(100, b))).slice(0, 6) : [];
  const kindRaw = raw.kind, previewKind = inList(KINDS, kindRaw) ? (kindRaw as CreationKind) : kind;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const pageCount = num(raw.pageCount), doneCount = num(raw.doneCount), totalCount = num(raw.totalCount);
  return { kind: previewKind, ...(headline ? { headline } : {}), lines, ...(paperStyle ? { paperStyle } : {}), ...(pageCount !== undefined ? { pageCount } : {}), ...(doneCount !== undefined ? { doneCount } : {}), ...(totalCount !== undefined ? { totalCount } : {}), ...(bars.length > 0 ? { bars } : {}) };
}

function reviveCreation(raw: unknown): SavedCreation | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id || typeof raw.title !== "string" || typeof raw.code !== "string" || !raw.code.trim()) return null;
  const kind = inList(KINDS, raw.kind) ? (raw.kind as CreationKind) : "rich";
  const title = cleanCreationTitle(raw.title), state = isRecord(raw.state) ? raw.state : EMPTY_RECORD;
  const toolId = typeof raw.toolId === "string" ? raw.toolId : undefined;
  const ink = inList(INKS, raw.ink) ? (raw.ink as ToolInk) : defaultInk(kind);
  const preview = revivePreview(raw.preview, kind) ?? buildCreationPreview({ kind, ...(toolId ? { toolId } : {}), title, code: raw.code, state, ...(raw.toolStateSnapshot !== undefined ? { toolStateSnapshot: raw.toolStateSnapshot } : {}) });
  const createdAt = typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
  return Object.freeze({ v: 1 as const, id: raw.id, kind, ...(toolId ? { toolId } : {}), title, ink, code: raw.code, state, ...(raw.toolStateSnapshot !== undefined ? { toolStateSnapshot: raw.toolStateSnapshot } : {}), preview, createdAt, updatedAt });
}

function parseStored(raw: string | null): readonly SavedCreation[] {
  if (!raw) return EMPTY_LIST;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_LIST;
    const seen = new Set<string>(), items: SavedCreation[] = [];
    for (const entry of parsed) { const item = reviveCreation(entry); if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); } }
    items.sort((a, b) => b.updatedAt - a.updatedAt);
    const capped = items.slice(0, MAX_SAVED_CREATIONS);
    return capped.length === 0 ? EMPTY_LIST : Object.freeze(capped);
  } catch { return EMPTY_LIST; }
}

const getStorage = (): Storage | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };
function readStorage(): { readonly ok: boolean; readonly value: string | null } {
  const storage = getStorage();
  if (!storage) return { ok: false, value: null };
  try { return { ok: true, value: storage.getItem(CREATIONS_STORAGE_KEY) }; } catch { return { ok: false, value: null }; }
}

let loaded = false, snapshot: readonly SavedCreation[] = EMPTY_LIST, memoryRaw: string | null = null;
function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  const read = readStorage(), raw = read.ok ? (read.value ?? memoryRaw) : memoryRaw;
  memoryRaw = raw; snapshot = parseStored(raw);
}

const listeners = new Set<() => void>();
let storageAttached = false;
function notify(): void { for (const listener of Array.from(listeners)) { try { listener(); } catch { /* isolate subscriber failures */ } } }
/** Re-reads localStorage when another webview/window may have written without firing storage events. */
export function syncSavedCreationsFromStorage(): readonly SavedCreation[] {
  const read = readStorage();
  if (!read.ok) { ensureLoaded(); return snapshot; }
  if (loaded && read.value === memoryRaw) return snapshot;
  loaded = true;
  memoryRaw = read.value;
  snapshot = parseStored(read.value);
  notify();
  return snapshot;
}
function onStorageEvent(event: StorageEvent): void {
  if (event.key !== CREATIONS_STORAGE_KEY) return;
  syncSavedCreationsFromStorage();
}
function onFocusSync(): void { syncSavedCreationsFromStorage(); }
function onVisibilitySync(): void { if (typeof document !== "undefined" && !document.hidden) syncSavedCreationsFromStorage(); }

/** Returns the referentially stable, newest-first saved creations snapshot. */
export function getSavedCreations(): readonly SavedCreation[] { ensureLoaded(); return snapshot; }

export function subscribeSavedCreations(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageAttached && typeof window !== "undefined") {
    window.addEventListener("storage", onStorageEvent);
    window.addEventListener("focus", onFocusSync);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibilitySync);
    storageAttached = true;
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && storageAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorageEvent);
      window.removeEventListener("focus", onFocusSync);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibilitySync);
      storageAttached = false;
    }
  };
}

export function useSavedCreations(): readonly SavedCreation[] { return useSyncExternalStore(subscribeSavedCreations, getSavedCreations, getSavedCreations); }

const freezeList = (items: readonly SavedCreation[]): readonly SavedCreation[] => (items.length === 0 ? EMPTY_LIST : Object.freeze(items.slice()));
function commit(items: readonly SavedCreation[]): void {
  let current = freezeList(items);
  if (current.length > MAX_SAVED_CREATIONS) current = freezeList(current.slice(0, MAX_SAVED_CREATIONS));
  let raw = JSON.stringify(current);
  while (current.length > 0 && encoder.encode(raw).length > MAX_CREATIONS_BYTES) { current = freezeList(current.slice(0, -1)); raw = JSON.stringify(current); }
  const capped = current, cappedRaw = raw;
  const storage = getStorage();
  if (storage) {
    let toStore = current, storeRaw = raw;
    for (;;) {
      try { storage.setItem(CREATIONS_STORAGE_KEY, storeRaw); break; } catch {
        if (toStore.length <= 1) { toStore = EMPTY_LIST; break; }
        toStore = freezeList(toStore.slice(0, -1)); storeRaw = JSON.stringify(toStore);
      }
    }
    memoryRaw = toStore.length > 0 ? storeRaw : cappedRaw;
    snapshot = toStore.length > 0 ? toStore : capped;
  } else {
    memoryRaw = cappedRaw; snapshot = capped;
  }
  notify();
}

function scrubState(raw: Readonly<Record<string, unknown>> | undefined): Readonly<Record<string, unknown>> {
  if (!raw) return EMPTY_RECORD;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (typeof value === "string") { if (!containsSecretLeak(value)) clean[key] = value; continue; }
    try { const json = JSON.stringify(value); if (json !== undefined && !containsSecretLeak(json)) clean[key] = JSON.parse(json) as unknown; } catch { /* omit non-serializable state values */ }
  }
  return Object.freeze(clean);
}
function scrubSnapshot(value: unknown): unknown | undefined {
  if (value === undefined) return undefined;
  try { const json = JSON.stringify(value); return json !== undefined && !containsSecretLeak(json) ? (JSON.parse(json) as unknown) : undefined; } catch { return undefined; }
}

export function saveCreation(input: SaveCreationInput): { readonly item: SavedCreation; readonly updated: boolean; readonly refused?: boolean } {
  syncSavedCreationsFromStorage();
  const now = Date.now(), title = cleanCreationTitle(input.title);
  const sanitized = sanitizeOpenUiLiterals(input.code).code;
  const safeCode = containsSecretLeak(sanitized) ? "" : sanitized;
  if (!safeCode.trim()) {
    const existing = input.id ? snapshot.find((entry) => entry.id === input.id) : undefined;
    const item = existing ?? Object.freeze({ v: 1 as const, id: input.id ?? "", kind: input.kind, ...(input.toolId ? { toolId: input.toolId } : {}), title, ink: input.ink ?? defaultInk(input.kind), code: "", state: EMPTY_RECORD, preview: { kind: input.kind, lines: [] }, createdAt: now, updatedAt: now });
    return { item, updated: false, refused: true };
  }
  const safeState = scrubState(input.state), safeSnapshot = scrubSnapshot(input.toolStateSnapshot);
  const preview = input.preview ?? buildCreationPreview({ kind: input.kind, ...(input.toolId ? { toolId: input.toolId } : {}), title, code: safeCode, state: safeState, ...(safeSnapshot !== undefined ? { toolStateSnapshot: safeSnapshot } : {}) });
  const base = { v: 1 as const, kind: input.kind, ...(input.toolId ? { toolId: input.toolId } : {}), title, ink: input.ink ?? defaultInk(input.kind), code: safeCode, state: safeState, ...(safeSnapshot !== undefined ? { toolStateSnapshot: safeSnapshot } : {}), preview, updatedAt: now };
  const current = snapshot, explicitIdx = input.id ? current.findIndex((entry) => entry.id === input.id) : -1;
  let next: SavedCreation[], item: SavedCreation, updated = false;
  if (explicitIdx >= 0) {
    const prev = current[explicitIdx]!;
    item = Object.freeze({ ...prev, ...base, id: prev.id, createdAt: prev.createdAt });
    next = current.slice(); next[explicitIdx] = item; updated = true;
  } else {
    const head = current[0];
    const spam = !input.id && head !== undefined && now - head.updatedAt < 1500 && head.kind === input.kind && head.toolId === input.toolId && head.title === title && head.code === safeCode;
    if (spam && head) {
      item = Object.freeze({ ...head, ...base, id: head.id, createdAt: head.createdAt });
      next = current.slice(); next[0] = item; updated = true;
    } else {
      const id = input.id ?? `cr-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      item = Object.freeze({ ...base, id, createdAt: now });
      next = [item, ...current];
    }
  }
  next.sort((a, b) => b.updatedAt - a.updatedAt);
  commit(next);
  return { item, updated };
}

export function restoreCreation(item: SavedCreation): SavedCreation {
  syncSavedCreationsFromStorage();
  if (!item.code.trim() || snapshot.some((entry) => entry.id === item.id)) return item;
  commit([Object.freeze({ ...item }), ...snapshot].sort((a, b) => b.updatedAt - a.updatedAt));
  return item;
}

function syncRenamedNotebookState(prev: SavedCreation, nextTitle: string): Readonly<Record<string, unknown>> {
  const key = prev.kind === "notebook"
    ? Object.keys(prev.state).find((k) => /^\$?notebook\w*$/i.test(k) && typeof prev.state[k] === "string" && (prev.state[k] as string).trim().startsWith("{"))
    : undefined;
  if (!key) return prev.state;
  const raw = prev.state[key] as string;
  try {
    const parsed = JSON.parse(raw) as { activeIdx?: number; pages?: Array<{ title?: string }> };
    if (!Array.isArray(parsed.pages) || parsed.pages.length === 0) return prev.state;
    const idx = typeof parsed.activeIdx === "number" ? Math.max(0, Math.min(parsed.pages.length - 1, parsed.activeIdx)) : 0;
    const page = parsed.pages[idx];
    if (!page || (parsed.pages.length > 1 && page.title?.trim() !== prev.title)) return prev.state;
    page.title = nextTitle;
    return Object.freeze({ ...prev.state, [key]: JSON.stringify(parsed) });
  } catch { return prev.state; }
}

export function renameCreation(id: string, nextTitle: string): SavedCreation | null {
  syncSavedCreationsFromStorage();
  if (!nextTitle.trim()) return null;
  const idx = snapshot.findIndex((entry) => entry.id === id);
  if (idx < 0) return null;
  const prev = snapshot[idx]!, cleaned = cleanCreationTitle(nextTitle, prev.title);
  const updated = Object.freeze({ ...prev, title: cleaned, state: syncRenamedNotebookState(prev, cleaned), updatedAt: Date.now() });
  const next = snapshot.slice(); next[idx] = updated;
  next.sort((a, b) => b.updatedAt - a.updatedAt); commit(next);
  return updated;
}

export function deleteCreation(id: string): SavedCreation | null {
  syncSavedCreationsFromStorage();
  const idx = snapshot.findIndex((entry) => entry.id === id);
  if (idx < 0) return null;
  const deleted = snapshot[idx]!;
  commit(snapshot.filter((entry) => entry.id !== id));
  return deleted;
}

export function getSavedCreationById(id: string): SavedCreation | null { ensureLoaded(); return snapshot.find((entry) => entry.id === id) ?? null; }

export function openCreationsFolder(anchorRect?: DOMRect | null): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_CREATIONS_EVENT, { detail: { anchorRect: anchorRect ?? null } }));
}

export function dispatchOpenCreation(creation: SavedCreation, anchorRect?: DOMRect | null): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_CREATION_EVENT, { detail: { creation, anchorRect: anchorRect ?? null }, cancelable: true }));
}

export function resetSavedCreationsForTests(): void {
  try { getStorage()?.removeItem(CREATIONS_STORAGE_KEY); } catch { /* ignore storage removal failure */ }
  snapshot = EMPTY_LIST; memoryRaw = null; loaded = false;
  notify();
}
