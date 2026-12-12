import { backendProbeKnownUnavailable, fetchWithTimeout, markBackendProbe } from "./transport";
import { migrateLegacyRentWorkspace } from "./rentHorizonMigration";

const STORAGE_KEY = "forma-workspaces-v1";
const LOAD_TIMEOUT_MS = 650;
const MAX_WORKSPACES = 12;

/** Session-permanent gate: set once the deploy proves stateless (Vercel proxy) or /api/workspaces itself 404s. */
let serverWorkspacesDisabledForSession = false;
export function disableServerWorkspacesForSession(): void { serverWorkspacesDisabledForSession = true; markBackendProbe(false); }
export function isServerWorkspacesDisabledForSession(): boolean { return serverWorkspacesDisabledForSession; }
function isMissingWorkspacesEndpoint(status: number): boolean { return status === 404 || status === 405 || status === 501; }
function workspacesNetworkBlocked(): boolean { return serverWorkspacesDisabledForSession || backendProbeKnownUnavailable(); }

export type WorkspaceStatus = "exploring" | "locked";
export const MAX_DECISION_NOTE_CHARS = 240;

/** One living OpenUI workspace persisted beside the Rust streaming engine. */
export interface SavedWorkspace {
  id: string;
  scenarioId: string;
  title: string;
  code: string;
  state: Record<string, unknown>;
  patchCount: number;
  updatedAt: number;
  status?: WorkspaceStatus;
  /** Slow Burn decision note ("why this call?"), clipped to 240 chars. */
  note?: string;
  /** The request that created this workspace, kept so it can be regenerated in place. */
  prompt?: string;
  /** Set while a generation is running; still present after a reload means it was interrupted. */
  run?: SavedRun;
  /** True when the workspace derives from local sources: never synced to /api/workspaces. */
  localOnly?: boolean;
}

export interface SavedRun {
  prompt: string;
  kind: "create" | "refine";
  startedAt: number;
}

function toSavedRun(value: unknown): SavedRun | null {
  if (!isPlainObject(value)) return null;
  const { prompt, kind, startedAt } = value;
  if (typeof prompt !== "string" || (kind !== "create" && kind !== "refine") || typeof startedAt !== "number") return null;
  return { prompt: prompt.slice(0, 2000), kind, startedAt };
}

/** Single-line, whitespace-collapsed decision note; empty when absent. */
export function sanitizeDecisionNote(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const clean = raw.replace(/\s+/g, " ").trim();
  return clean.length <= MAX_DECISION_NOTE_CHARS ? clean : clean.slice(0, MAX_DECISION_NOTE_CHARS);
}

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    return value.map(sanitizeValue).filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) return sanitizeStateSnapshot(value);
  return undefined;
}

/**
 * Keeps only JSON-serializable `$state` values, drops internal runtime keys
 * (`__openui_*`) and returns a clean clone safe to persist and rehydrate.
 */
export function sanitizeStateSnapshot(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith("__openui_")) continue;
    const sanitized = sanitizeValue(value);
    if (sanitized !== undefined) clean[key] = sanitized;
  }
  return clean;
}

/** Newest-first, capped workspace list shared by the store and session hook. */
/** Newest first, at most MAX_WORKSPACES; ids in `keep` (active or generating) are never dropped. */
export function capWorkspaces(list: SavedWorkspace[], keep: ReadonlySet<string> = new Set()): SavedWorkspace[] {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  const kept = new Set(sorted.filter((item) => keep.has(item.id)).map((item) => item.id));
  const room = Math.max(0, MAX_WORKSPACES - kept.size);
  const others = sorted.filter((item) => !kept.has(item.id)).slice(0, room).map((item) => item.id);
  const allowed = new Set([...kept, ...others]);
  return sorted.filter((item) => allowed.has(item.id));
}

function toSavedWorkspace(value: unknown): SavedWorkspace | null {
  if (!isPlainObject(value)) return null;
  const { id, scenarioId, title, code, state, patchCount, updatedAt, status, note, run, prompt, localOnly } = value;
  const savedRun = toSavedRun(run);
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof scenarioId !== "string" || scenarioId.length === 0) return null;
  if (typeof title !== "string" || typeof code !== "string") return null;
  if (!isPlainObject(state)) return null;
  if (typeof patchCount !== "number" || !Number.isFinite(patchCount)) return null;
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) return null;
  return migrateLegacyRentWorkspace({
    id,
    scenarioId,
    title,
    code,
    state: sanitizeStateSnapshot(state),
    patchCount: Math.max(0, Math.round(patchCount)),
    updatedAt,
    status: status === "locked" ? "locked" : "exploring",
    ...(sanitizeDecisionNote(note) ? { note: sanitizeDecisionNote(note) } : {}),
    ...(savedRun ? { run: savedRun } : {}),
    ...(typeof prompt === "string" && prompt.length > 0 ? { prompt: prompt.slice(0, 2000) } : {}),
    ...(localOnly === true ? { localOnly: true } : {}),
  });
}

function isSaved(workspace: SavedWorkspace | null): workspace is SavedWorkspace {
  return workspace !== null;
}

function readMirror(): SavedWorkspace[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return capWorkspaces(parsed.map(toSavedWorkspace).filter(isSaved));
  } catch {
    return [];
  }
}

/**
 * Synchronous local mirror read for zero-latency cold boots: the session can
 * paint a saved surface at 0 ms while the Rust workspace list loads in parallel.
 */
export function readLocalWorkspaceMirror(): SavedWorkspace[] {
  return readMirror();
}

function writeMirror(list: SavedWorkspace[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(capWorkspaces(list)));
  } catch {
    // Quota or private-mode failures must never break the workspace.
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
    if (!isLoadPayload(payload)) return fallback();
    markBackendProbe(true);
    const server = payload.workspaces.map(toSavedWorkspace).filter(isSaved);
    // Work saved only locally (offline, or newer than the server copy) survives the hydration.
    const newerLocal = readMirror().filter((local) => {
      const remote = server.find((item) => item.id === local.id);
      return !remote || local.updatedAt > remote.updatedAt;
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
  writeMirror([safe, ...readMirror().filter((item) => item.id !== safe.id)]);
  if (safe.localOnly === true) return;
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
export async function deleteWorkspace(id: string): Promise<void> {
  if (id.length === 0) return;
  writeMirror(readMirror().filter((item) => item.id !== id));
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
