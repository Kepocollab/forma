import { recordWrite } from "./storageStatus";
import { backendProbeKnownUnavailable, fetchWithTimeout, markBackendProbe } from "./transport";
import {
  MAX_DECISION_NOTE_CHARS,
  isPlainObject,
  isPrivateWorkspace,
  sanitizeDecisionNote,
  sanitizeStateSnapshot,
  toSavedWorkspace,
  type SavedRun,
  type SavedWorkspace,
  type WorkspaceStatus,
} from "./workspaceSanitize";

export {
  MAX_DECISION_NOTE_CHARS,
  isPrivateWorkspace,
  sanitizeDecisionNote,
  sanitizeStateSnapshot,
  type SavedRun,
  type SavedWorkspace,
  type WorkspaceStatus,
};

export const STORAGE_KEY = "forma-workspaces-v1";
const LOAD_TIMEOUT_MS = 650;
const MAX_RECENT_WORKSPACES = 12;
const MAX_RECOVERABLE_ORDINARY = 24;

/** Session-permanent gate: set once the deploy proves stateless (Vercel proxy) or /api/workspaces itself 404s. */
let serverWorkspacesDisabledForSession = false;
export function disableServerWorkspacesForSession(): void { serverWorkspacesDisabledForSession = true; markBackendProbe(false); }
export function isServerWorkspacesDisabledForSession(): boolean { return serverWorkspacesDisabledForSession; }
function isMissingWorkspacesEndpoint(status: number): boolean { return status === 404 || status === 405 || status === 501; }
function workspacesNetworkBlocked(): boolean { return serverWorkspacesDisabledForSession || backendProbeKnownUnavailable(); }

export interface WorkspaceLoadResult {
  workspaces: SavedWorkspace[];
  source: "rust-sse" | "local-fallback";
}

/** Stable workspace id for a catalog scenario (e.g. savings -> ws-savings). */
export function workspaceIdForScenario(scenarioId: string): string {
  return `ws-${scenarioId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

/** Fresh workspace id for a free-form prompt stream. */
export function createCustomWorkspaceId(): string {
  return `ws-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function isRecoverableWork(item: SavedWorkspace): boolean {
  const nonemptySurface = item.code.trim() !== "" && !/^\s*root\s*=\s*Surface\(\s*\[\s*\]\s*\)\s*;?\s*$/.test(item.code);
  return nonemptySurface || item.id.startsWith("ws-custom-") || isPrivateWorkspace(item) || item.status === "locked" ||
    Boolean(item.run || item.prompt || item.note || item.patchCount || Object.keys(item.state).length);
}

/** Limit empty history and unbounded ordinary drafts while preserving private/locked/in-flight spaces. */
export function capWorkspaces(list: SavedWorkspace[], keep: ReadonlySet<string> = new Set()): SavedWorkspace[] {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  let ordinaryRecoverable = 0;
  const kept = new Set<string>();
  for (const item of sorted) {
    if (keep.has(item.id) || isPrivateWorkspace(item) || item.status === "locked" || item.run) {
      kept.add(item.id);
    } else if (isRecoverableWork(item) && ordinaryRecoverable < MAX_RECOVERABLE_ORDINARY) {
      kept.add(item.id);
      ordinaryRecoverable += 1;
    }
  }
  const room = Math.max(1, MAX_RECENT_WORKSPACES - kept.size);
  const others = sorted.filter((item) => !kept.has(item.id)).slice(0, room).map((item) => item.id);
  const allowed = new Set([...kept, ...others]);
  return sorted.filter((item) => allowed.has(item.id));
}

function isSaved(workspace: SavedWorkspace | null): workspace is SavedWorkspace {
  return workspace !== null;
}

/** A missing key is a first visit. A blocked or damaged key must never be treated as empty on write. */
export function readCheckedMirror(): SavedWorkspace[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const items = parsed.map(toSavedWorkspace);
    return items.every(isSaved) ? capWorkspaces(items) : null;
  } catch { return null; }
}

function readMirror(): SavedWorkspace[] { return readCheckedMirror() ?? []; }

/**
 * Synchronous local mirror read for zero-latency cold boots: the session can
 * paint a saved surface at 0 ms while the Rust workspace list loads in parallel.
 */
export function readLocalWorkspaceMirror(): SavedWorkspace[] {
  return readMirror();
}

function isQuotaExceeded(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { name?: unknown; code?: unknown };
  return e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014;
}

export function writeMirror(list: SavedWorkspace[], id?: string): boolean {
  const capped = capWorkspaces(list);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(capped));
    if (id) recordWrite(id, "saved");
    return true;
  } catch (err) {
    // Only retry trimmed storage on genuine QuotaExceededError when compact actually drops items.
    if (isQuotaExceeded(err)) {
      const compact = capped.filter(
        (item, idx) => idx < MAX_RECENT_WORKSPACES || item.id === id || isPrivateWorkspace(item) || item.status === "locked" || Boolean(item.run),
      );
      if (compact.length < capped.length) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
          if (id) recordWrite(id, "saved");
          return true;
        } catch {
          // Fall through to failed write handling below.
        }
      }
    }
    if (id) recordWrite(id, "failed");
    return false;
  }
}

function isLoadPayload(value: unknown): value is { ok: true; workspaces: unknown[] } {
  return isPlainObject(value) && value.ok === true && Array.isArray(value.workspaces);
}

/** Loads workspaces from Rust, falling back transparently to the local mirror. */
export async function loadWorkspaces(signal?: AbortSignal): Promise<WorkspaceLoadResult> {
  const fallback = (): WorkspaceLoadResult => ({
    workspaces: readMirror(),
    source: "local-fallback",
  });
  if (typeof fetch !== "function") return fallback();
  if (workspacesNetworkBlocked()) return fallback();
  try {
    const response = await fetchWithTimeout(
      "/api/workspaces",
      { method: "GET", headers: { Accept: "application/json" } },
      signal ?? new AbortController().signal,
      LOAD_TIMEOUT_MS,
    );
    if (!response.ok) {
      if (isMissingWorkspacesEndpoint(response.status)) disableServerWorkspacesForSession();
      else markBackendProbe(false);
      return fallback();
    }
    const payload: unknown = await response.json();
    if (signal?.aborted || !isLoadPayload(payload)) return fallback();
    markBackendProbe(true);
    // Never turn a failed read into an empty snapshot and authorize a write with a later read.
    const snapshot = readCheckedMirror();
    if (!snapshot) return fallback();
    const server = payload.workspaces.map(toSavedWorkspace).filter(isSaved);
    const remoteById = new Map<string, SavedWorkspace>();
    for (const item of server) if (!remoteById.has(item.id)) remoteById.set(item.id, item);
    // Work saved only locally (offline, or newer than the server copy) survives the hydration.
    const newerLocal = snapshot.filter((local) => {
      const remote = remoteById.get(local.id);
      return isPrivateWorkspace(local) || !remote || local.updatedAt > remote.updatedAt;
    });
    const localIds = new Set(newerLocal.map((item) => item.id));
    const workspaces = capWorkspaces([...newerLocal, ...server.filter((item) => !localIds.has(item.id))]);
    writeMirror(workspaces);
    return { workspaces, source: "rust-sse" };
  } catch {
    markBackendProbe(false);
    return fallback();
  }
}

/** Mirrors locally first, then posts to Rust without ever breaking the UX. */
export async function saveWorkspace(
  workspace: SavedWorkspace,
  opts?: { keepalive?: boolean },
): Promise<void> {
  const safe: SavedWorkspace = { ...workspace, state: sanitizeStateSnapshot(workspace.state) };
  const cleanNote = sanitizeDecisionNote(workspace.note);
  if (cleanNote) safe.note = cleanNote;
  else delete safe.note;
  const list = readCheckedMirror();
  if (!list) { recordWrite(safe.id, "failed"); return; }
  if (!writeMirror([safe, ...list.filter(item => item.id !== safe.id)], safe.id)) return;
  return syncWorkspace(safe, opts);
}

export async function syncWorkspace(safe: SavedWorkspace, opts?: { keepalive?: boolean }) {
  if (isPrivateWorkspace(safe)) return;
  if (safe.code.length === 0 && !safe.run) return;
  if (typeof fetch !== "function") return;
  // Stateless (Vercel) or probe-proven absent backend: stay local-only, never hit /api/workspaces.
  if (workspacesNetworkBlocked()) return;
  try {
    const response = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(safe),
      keepalive: opts?.keepalive === true,
    });
    if (isMissingWorkspacesEndpoint(response.status)) disableServerWorkspacesForSession();
    else markBackendProbe(response.ok);
  } catch {
    markBackendProbe(false);
    // Offline: the localStorage mirror already holds the workspace.
  }
}

/** Removes locally first, then deletes on Rust without ever breaking the UX. */
export async function deleteWorkspace(id: string, localOnly = false): Promise<void> {
  if (id.length === 0) return;
  const mirror = readCheckedMirror();
  if (!mirror || !writeMirror(mirror.filter(item => item.id !== id), id)) return;
  recordWrite(id, "removed");
  if (localOnly || mirror.some((item) => item.id === id && isPrivateWorkspace(item))) return;
  return syncDeletion(id);
}

export async function syncDeletion(id: string) {
  if (typeof fetch !== "function") return;
  if (workspacesNetworkBlocked()) return;
  try {
    const response = await fetch(`/api/workspaces/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (isMissingWorkspacesEndpoint(response.status)) disableServerWorkspacesForSession();
    else markBackendProbe(response.ok);
  } catch {
    markBackendProbe(false);
    // Offline: the localStorage mirror already dropped the workspace.
  }
}
