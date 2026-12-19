import { recordWrite } from "./storageStatus";
import { disableServerWorkspacesForSession, isServerWorkspacesDisabledForSession } from "./transport";
import {
  MAX_DECISION_NOTE_CHARS,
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
  disableServerWorkspacesForSession,
  isPrivateWorkspace,
  isServerWorkspacesDisabledForSession,
  sanitizeDecisionNote,
  sanitizeStateSnapshot,
  type SavedRun,
  type SavedWorkspace,
  type WorkspaceStatus,
};

export const STORAGE_KEY = "forma-workspaces-v1";
const MAX_RECENT_WORKSPACES = 12;
const MAX_RECOVERABLE_ORDINARY = 24;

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
