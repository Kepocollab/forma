import { useEffect, useRef, useState } from "react";
import {
  capWorkspaces,
  deleteWorkspace,
  loadWorkspaces,
  readLocalWorkspaceMirror,
  saveWorkspace,
  type SavedWorkspace,
  type WorkspaceLoadResult,
} from "@/engine/workspaceStore";
import { upsertWorkspaceList } from "@/hooks/sessionHelpers";

const SAVE_DEBOUNCE_MS = 220;

export interface LoadIntoOptions {
  /** Keep in-session workspaces that the freshly loaded list does not know yet. */
  merge?: boolean;
}

/** Newest copy per id so a background load never drops unsaved local work. */
function mergeWorkspaceLists(current: SavedWorkspace[], loaded: SavedWorkspace[]): SavedWorkspace[] {
  const byId = new Map<string, SavedWorkspace>();
  for (const item of current) byId.set(item.id, item);
  for (const item of loaded) {
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) byId.set(item.id, item);
  }
  return capWorkspaces([...byId.values()]);
}

/**
 * Owns the living workspace list: debounced saves, immediate flushes, the
 * initial load and removals. The session hook only maps it to canvas state.
 *
 * `workspacesRef` is the source of truth so high-frequency slider ticks can
 * update the model without committing React state at 120 Hz; the debounced
 * save mirrors the ref back into state once per interaction burst.
 */
export function useWorkspacePersistence() {
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>(() => readLocalWorkspaceMirror());
  const workspacesRef = useRef<SavedWorkspace[]>(workspaces);
  const pendingSaveRef = useRef<{ workspace: SavedWorkspace; timer: number } | null>(null);

  function settlePendingSave(mode: "flush" | "cancel", keepalive = false): void {
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    if (mode === "flush") {
      if (!keepalive) replaceList(upsertWorkspaceList(workspacesRef.current, pending.workspace));
      void saveWorkspace(pending.workspace, { keepalive });
    }
  }

  function scheduleSave(workspace: SavedWorkspace): void {
    if (pendingSaveRef.current) window.clearTimeout(pendingSaveRef.current.timer);
    const timer = window.setTimeout(() => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      if (!pending) return;
      replaceList(upsertWorkspaceList(workspacesRef.current, pending.workspace));
      void saveWorkspace(pending.workspace);
    }, SAVE_DEBOUNCE_MS);
    pendingSaveRef.current = { workspace, timer };
  }

  function replaceList(list: SavedWorkspace[]): void {
    workspacesRef.current = list;
    setWorkspaces(list);
  }

  function persistNow(workspace: SavedWorkspace): void {
    replaceList(upsertWorkspaceList(workspacesRef.current, workspace));
    void saveWorkspace(workspace);
  }

  function removePersisted(id: string): SavedWorkspace[] {
    const remaining = workspacesRef.current.filter((item) => item.id !== id);
    replaceList(remaining);
    void deleteWorkspace(id);
    return remaining;
  }

  async function loadInto(signal: AbortSignal, opts?: LoadIntoOptions): Promise<WorkspaceLoadResult> {
    const loaded = await loadWorkspaces(signal);
    if (!signal.aborted) {
      const list = opts?.merge === true ? mergeWorkspaceLists(workspacesRef.current, loaded.workspaces) : loaded.workspaces;
      replaceList(list);
    }
    return loaded;
  }

  useEffect(() => {
    const onPageHide = (): void => settlePendingSave("flush", true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      settlePendingSave("cancel");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    workspaces,
    workspacesRef,
    persistNow,
    scheduleSave,
    settlePendingSave,
    replaceList,
    removePersisted,
    loadInto,
  };
}
