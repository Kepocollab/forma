import type { WorkspaceBarItem } from "@/components/WorkspaceBar";
import type { SavedWorkspace } from "@/engine/workspaceStore";

export type WorkspaceItemsSelector = (workspaces: readonly SavedWorkspace[]) => WorkspaceBarItem[];

/** Edits replace the saved object, even when its id stays the same. */
export function createWorkspaceItemsSelector(derivePill: (workspace: SavedWorkspace) => string): WorkspaceItemsSelector {
  const cache = new WeakMap<SavedWorkspace, WorkspaceBarItem>();

  return (workspaces) => workspaces.map((workspace) => {
    const cached = cache.get(workspace);
    if (cached) return cached;

    const { id, scenarioId, title, patchCount, status, state, updatedAt } = workspace;
    const item: WorkspaceBarItem = {
      id, scenarioId, title, patchCount, updatedAt,
      status: status ?? "exploring",
      hasCustomState: Object.keys(state).length > 0,
      verdict: derivePill(workspace),
    };
    cache.set(workspace, item);
    return item;
  });
}
