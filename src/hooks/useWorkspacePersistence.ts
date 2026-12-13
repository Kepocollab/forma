import { sameContent } from "./sessionMatch";
import { resolveAssignment, type AssignmentReview } from "./sessionAssignmentConflict";
import { resolveNumber, type NumberReview } from "./sessionNumberConflict";
import { PeerDrafts } from "./peerDrafts";
import { hasActiveRangeGesture } from "@/openui/components/interactive/formaRangeTransaction";
import { clearOrigin } from "@/engine/originKey";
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
  onPeer?: (id: string, version?: SavedWorkspace, copy?: SavedWorkspace, previous?: SavedWorkspace) => void,
  busy?: (id: string) => boolean,
) {
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>(() => readLocalWorkspaceMirror());
  const workspacesRef = useRef<SavedWorkspace[]>(workspaces);
  const [peerDrafts] = useState(()=>new PeerDrafts());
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

  function commitLocally(workspace: SavedWorkspace, editor=false): boolean {
    const { id } = workspace;
    if (workspace.localOnly && !workspace.code) return false;
    const disk = readCheckedMirror();
    if (!disk) { recordWrite(id, "failed"); return false; }
    const expected = baseline.get(id);
    const current = disk.find(item => item.id === id);
    // Check the same snapshot that will be written. Confirming a field is
    // never consent to create a fork or resurrect a deleted destination.
    if (editor && (!current || disk.filter(w=>w.id===id).length!==1 || !sameContent(expected,current))) return false;
    if (peerDrafts.pending(id)) return false;
    if (!sameContent(expected, current) && !sameContent(workspace, current)) {
      // Selecting a stale card must never overwrite a change or resurrect a deletion.
      // Concurrent edits are independent. Retain the incoming data in its own local copy.
      const copy = sameContent(workspace, expected) ? undefined : {
        ...workspace, id: createCustomWorkspaceId(), title: workspace.title + " · 2", localOnly: true,
      };
      if (copy && !writeMirror([copy, ...disk], copy.id)) { recordWrite(id, "failed"); return false; }
      // A settled conflict must not retry the edit against the newly accepted peer baseline.
      queue.drop(id);
      if (current) baseline.set(id, current); else baseline.delete(id);
      if (copy) baseline.set(copy.id, copy);
      const others = workspacesRef.current.filter(item => item.id !== id);
      replaceList(capWorkspaces([...(copy ? [copy] : []), ...(current ? [current] : []), ...others], getProtectedIds()));
      recordWrite(id, current ? "saved" : "removed");
      peer.current?.(id, current, copy);
      return false;
    }
    if (!writeMirror([workspace, ...disk.filter(item => item.id !== id)], id)) return false;
    if (current && (current.code!==workspace.code || workspace.localOnly || current.patchCount!==workspace.patchCount ||
        current.viaAi!==workspace.viaAi)) clearOrigin(id);
    baseline.set(id, workspace);
    return true;
  }

  function acceptReview(id:string,review:NumberReview|AssignmentReview):boolean {
    if (!peerDrafts.pending(id) || isBusy.current?.(id) || queue.pendingIds().includes(id) || localStatus(id)!=="saved") return false;
    const active=workspacesRef.current.find(ws=>ws.id===id);
    if (!active || !sameContent(active,baseline.get(id))) return false;
    const disk=readCheckedMirror();
    const result="kind" in review ? resolveAssignment(review,active,disk) : resolveNumber(review,active,disk);
    if (!disk || !result || result.previous.id!==id) return false;
    const {workspace,previous}=result;
    // A failed write didn't touch the peer or the draft. Leave both available.
    if (!writeMirror([workspace,...disk.filter(item=>item.id!==id)])) return false;
    recordWrite(id,"saved");
    baseline.set(id,workspace);
    clearOrigin(id);
    peerDrafts.check(id,false);
    replaceList(upsertWorkspaceList(workspacesRef.current,workspace,getProtectedIds()));
    peer.current?.(id,workspace,undefined,previous);
    return true;
  }

  function refreshFromDisk() {
    const disk = readCheckedMirror();
    if (!disk) return;
    const next = new Map(disk.map(ws => [ws.id, ws]));
    const pendingIds = new Set(queue.pendingIds());
    const updates: Array<[string, SavedWorkspace | undefined]> = [];
    for (const ws of workspacesRef.current) {
      if (localStatus(ws.id) !== "saved" || isBusy.current?.(ws.id) || pendingIds.has(ws.id) || hasActiveRangeGesture(ws.id)) {
        next.set(ws.id, ws);
        continue;
      }
      const stored = next.get(ws.id);
      if (peerDrafts.check(ws.id,!sameContent(ws,stored))) { next.set(ws.id,ws); continue; }
      if (!stored) clearTabDrafts(ws.id);
      if (!sameContent(ws, stored)) updates.push([ws.id, stored]);
      if (stored) baseline.set(ws.id, stored); else baseline.delete(ws.id);
    }
    for (const ws of disk) if (!baseline.has(ws.id) && next.get(ws.id) === ws) baseline.set(ws.id, ws);
    replaceList(capWorkspaces([...next.values()], getProtectedIds()));
    for (const [id, version] of updates) peer.current?.(id, version);
  }

  /** Confirmed edits publish only after the synchronous local mirror accepts them. */
  function persistNow(workspace: SavedWorkspace, requireLocalWrite = false, editor = false): boolean {
    if (peerDrafts.pending(workspace.id)) return false;
    if (workspace.code && !workspace.ink) workspace = { ...workspace, ink: workspaceInk(workspace) };
    const publish = () => replaceList(upsertWorkspaceList(workspacesRef.current, workspace, getProtectedIds()));
    if (!requireLocalWrite) publish();
    const accepted = queue.now(workspace,editor);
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
    clearOrigin(id);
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
      const pendingIds = new Set(queue.pendingIds());
      const isActiveLocal = (id: string) => localStatus(id) !== "saved" || pendingIds.has(id) || hasActiveRangeGesture(id);
      const list = opts?.merge === true ? mergeWorkspaceLists(workspacesRef.current, loaded.workspaces, getProtectedIds()) : loaded.workspaces;
      for (const ws of loaded.workspaces) {
        if (isActiveLocal(ws.id)) {
          if (loaded.source === "rust-sse") baseline.set(ws.id, ws);
        } else if (list.includes(ws)) {
          baseline.set(ws.id, ws);
        }
      }
      const nextList = opts?.merge === true ? list.map((item) => {
        const local = workspacesRef.current.find((w) => w.id === item.id);
        return local && isActiveLocal(local.id) ? local : item;
      }) : list;
      replaceList(nextList);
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
    workspaces, peerDrafts, refreshFromDisk,
    acceptNumber:(id:string,review:NumberReview)=>acceptReview(id,review),
    acceptAssignment:(id:string,review:AssignmentReview)=>acceptReview(id,review),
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
