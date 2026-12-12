import { workspaceInk } from '@/openui/workspaceInk';
import { localStatus, recordWrite } from "@/engine/storageStatus";
import { clearTabDrafts } from "@/engine/tabDraft";
import { useEffect, useRef, useState } from "react";
import {
  capWorkspaces,
  createCustomWorkspaceId,
  loadWorkspaces,
  isPrivateWorkspace,
  readLocalWorkspaceMirror,
  readCheckedMirror,
  STORAGE_KEY, writeMirror, syncWorkspace, syncDeletion,
  type SavedWorkspace,
  type WorkspaceLoadResult,
} from "@/engine/workspaceStore";
import { upsertWorkspaceList } from "@/hooks/sessionHelpers";
import { createSaveQueue } from "@/hooks/saveQueue";

const SAVE_DEBOUNCE_MS = 220;

/** Mobile browsers may freeze or discard a hidden tab without ever firing pagehide. */
export function watchSaveLifecycle(flush: () => void): () => void {
  const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", flush);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", flush);
  };
}

export interface LoadIntoOptions {
  /** Keep in-session workspaces that the freshly loaded list does not know yet. */
  merge?: boolean;
}

/** Newest copy per id so a background load never drops unsaved local work. */
export function mergeWorkspaceLists(current: SavedWorkspace[], loaded: SavedWorkspace[], keep: ReadonlySet<string>): SavedWorkspace[] {
  const byId = new Map<string, SavedWorkspace>();
  for (const item of current) byId.set(item.id, item);
  for (const item of loaded) {
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) byId.set(item.id, item);
  }
  return capWorkspaces([...byId.values()], keep);
}

/**
 * Owns the living workspace list: debounced saves, immediate flushes, the
 * initial load and removals. The session hook only maps it to canvas state.
 *
 * `workspacesRef` is the source of truth so high-frequency slider ticks can
 * update the model without committing React state at 120 Hz; the debounced
 * save mirrors the ref back into state once per interaction burst.
 */
export function useWorkspacePersistence(
  getProtectedIds: () => ReadonlySet<string> = () => new Set(),
  onPeer?: (id: string, version?: SavedWorkspace, copy?: SavedWorkspace) => void,
  busy?: (id: string) => boolean,
) {
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>(() => readLocalWorkspaceMirror());
  const workspacesRef = useRef<SavedWorkspace[]>(workspaces);
  const [baseline] = useState(() => new Map(workspaces.map(ws => [ws.id, ws])));
  const peer = useRef(onPeer);
  peer.current = onPeer;
  const isBusy = useRef(busy);
  isBusy.current = busy;
  const [queue] = useState(() => createSaveQueue({
    mirror: commitLocally,
    save: (workspace, keepalive) => syncWorkspace(workspace, { keepalive }),
    onCommit: (workspace) => replaceList(upsertWorkspaceList(workspacesRef.current, workspace, getProtectedIds())),
    debounceMs: SAVE_DEBOUNCE_MS,
  }));
  const settlePendingSave = (mode: "flush" | "cancel", keepalive = false, id?: string): void => queue.settle(mode, keepalive, id);
  const scheduleSave = (workspace: SavedWorkspace): void => { recordWrite(workspace.id, "pending"); queue.schedule(workspace); };

  function replaceList(list: SavedWorkspace[]): void {
    workspacesRef.current = list;
    setWorkspaces(list);
  }

  function commitLocally(workspace: SavedWorkspace): boolean {
    const { id } = workspace;
    if (workspace.localOnly && !workspace.code) return false;
    const disk = readCheckedMirror();
    if (!disk) { recordWrite(id, "failed"); return false; }
    const expected = baseline.get(id);
    const current = disk.find(item => item.id === id);
    if (!sameContent(expected, current) && !sameContent(workspace, current)) {
      // Selecting a stale card must never overwrite a change or resurrect a deletion.
      // Concurrent edits are independent. Retain the incoming data in its own local copy.
      const copy = sameContent(workspace, expected) ? undefined : {
        ...workspace, id: createCustomWorkspaceId(), title: workspace.title + " · 2", localOnly: true,
      };
      if (copy && !writeMirror([copy, ...disk], copy.id)) { recordWrite(id, "failed"); return false; }
      if (current) baseline.set(id, current); else baseline.delete(id);
      if (copy) baseline.set(copy.id, copy);
      const others = workspacesRef.current.filter(item => item.id !== id);
      replaceList(capWorkspaces([...(copy ? [copy] : []), ...(current ? [current] : []), ...others], getProtectedIds()));
      recordWrite(id, current ? "saved" : "removed");
      peer.current?.(id, current, copy);
      return false;
    }
    if (!writeMirror([workspace, ...disk.filter(item => item.id !== id)], id)) return false;
    baseline.set(id, workspace);
    return true;
  }

  function refreshFromDisk() {
    const disk = readCheckedMirror();
    if (!disk) return;
    const next = new Map(disk.map(ws => [ws.id, ws]));
    const updates: Array<[string, SavedWorkspace | undefined]> = [];
    for (const ws of workspacesRef.current) {
      if (localStatus(ws.id) !== "saved" || isBusy.current?.(ws.id)) {
        next.set(ws.id, ws);
        continue;
      }
      const stored = next.get(ws.id);
      if (!stored) clearTabDrafts(ws.id);
      if (!sameContent(ws, stored)) updates.push([ws.id, stored]);
      if (stored) baseline.set(ws.id, stored); else baseline.delete(ws.id);
    }
    for (const ws of disk) if (!baseline.has(ws.id) && next.get(ws.id) === ws) baseline.set(ws.id, ws);
    replaceList(capWorkspaces([...next.values()], getProtectedIds()));
    for (const [id, version] of updates) peer.current?.(id, version);
  }

  /** Confirmed edits publish only after the synchronous local mirror accepts them. */
  function persistNow(workspace: SavedWorkspace, requireLocalWrite = false): boolean {
    if (workspace.code && !workspace.ink) workspace = { ...workspace, ink: workspaceInk(workspace) };
    const publish = () => replaceList(upsertWorkspaceList(workspacesRef.current, workspace, getProtectedIds()));
    if (!requireLocalWrite) publish();
    const accepted = queue.now(workspace);
    if (requireLocalWrite && accepted) publish();
    return accepted;
  }

  /** Updates the in-memory list only (streamed chunks); the debounced save persists it. */
  function stageWorkspace(workspace: SavedWorkspace): void {
    if (workspace.code && !workspace.ink) workspace = { ...workspace, ink: workspaceInk(workspace) };
    replaceList(upsertWorkspaceList(workspacesRef.current, workspace, getProtectedIds()));
    scheduleSave(workspace);
  }

  function removePersisted(id: string): SavedWorkspace[] | null {
    const disk = readCheckedMirror();
    if (!disk || !sameContent(baseline.get(id), disk.find(ws => ws.id === id))) return null;
    if (!writeMirror(disk.filter(item => item.id !== id))) return null;
    baseline.delete(id);
    recordWrite(id, "removed");
    clearTabDrafts(id);
    queue.drop(id);
    const privateData = workspacesRef.current.some((item) => item.id === id && isPrivateWorkspace(item));
    const remaining = workspacesRef.current.filter((item) => item.id !== id);
    replaceList(remaining);
    if (!privateData) void syncDeletion(id);
    return remaining;
  }

  async function loadInto(signal: AbortSignal, opts?: LoadIntoOptions): Promise<WorkspaceLoadResult> {
    const loaded = await loadWorkspaces(signal);
    if (!signal.aborted) {
      const list = opts?.merge === true ? mergeWorkspaceLists(workspacesRef.current, loaded.workspaces, getProtectedIds()) : loaded.workspaces;
      for (const ws of loaded.workspaces) if (localStatus(ws.id) === "saved" && list.includes(ws)) baseline.set(ws.id, ws);
      replaceList(list);
    }
    return loaded;
  }

  useEffect(() => {
    const stopWatching = watchSaveLifecycle(() => {
      if (!queue.pendingIds().length) return;
      settlePendingSave("flush", true);
      // A hidden tab can resume; publish edits whose keepalive flush skipped onCommit.
      setWorkspaces(workspacesRef.current);
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) refreshFromDisk();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      stopWatching();
      settlePendingSave("cancel");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    workspaces,
    workspacesRef,
    persistNow,
    stageWorkspace,
    scheduleSave,
    settlePendingSave,
    replaceList,
    removePersisted,
    loadInto,
  };
}

/** Reading a card updates recency only. Treat changes to code or values as a new version. */
export function sameContent(a?: SavedWorkspace, b?: SavedWorkspace): boolean {
  if (!a || !b) return a === b;
  return a.id === b.id && a.title === b.title && a.code === b.code && a.patchCount === b.patchCount &&
    a.note === b.note && (a.status ?? "exploring") === (b.status ?? "exploring") &&
    JSON.stringify(a.state) === JSON.stringify(b.state);
}
