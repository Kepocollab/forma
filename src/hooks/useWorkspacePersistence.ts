import { useEffect, useRef, useState } from "react";
import {
  deleteWorkspace,
  loadWorkspaces,
  saveWorkspace,
  type SavedWorkspace,
  type WorkspaceLoadResult,
} from "@/engine/workspaceStore";
import { upsertWorkspaceList } from "@/hooks/sessionHelpers";

const SAVE_DEBOUNCE_MS = 220;

/**
 * Owns the living workspace list: debounced saves, immediate flushes, the
 * initial load and removals. The session hook only maps it to canvas state.
 */
export function useWorkspacePersistence() {
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>([]);
  const workspacesRef = useRef<SavedWorkspace[]>(workspaces);
  const pendingSaveRef = useRef<{ workspace: SavedWorkspace; timer: number } | null>(null);
  workspacesRef.current = workspaces;

  function settlePendingSave(mode: "flush" | "cancel", keepalive = false): void {
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    if (mode === "flush") void saveWorkspace(pending.workspace, { keepalive });
  }

  function scheduleSave(workspace: SavedWorkspace): void {
    if (pendingSaveRef.current) window.clearTimeout(pendingSaveRef.current.timer);
    const timer = window.setTimeout(() => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      if (pending) void saveWorkspace(pending.workspace);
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

  async function loadInto(signal: AbortSignal): Promise<WorkspaceLoadResult> {
    const loaded = await loadWorkspaces(signal);
    if (!signal.aborted) replaceList(loaded.workspaces);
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
