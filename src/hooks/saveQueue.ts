import type { SavedWorkspace } from "@/engine/workspaceStore";

export interface SaveQueueDeps {
  /** Always synchronous, even when a previous server request has not settled. */
  mirror?: (workspace: SavedWorkspace, editor?: boolean) => boolean;
  save: (workspace: SavedWorkspace, keepalive: boolean) => Promise<void>;
  /** Called when a debounced save is committed, to mirror it into the in-memory list. */
  onCommit: (workspace: SavedWorkspace) => void;
  debounceMs: number;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (handle: number) => void;
}

/**
 * Per-workspace save queue: one debounce per workspace (editing B never flushes or cancels A)
 * and serialized writes per workspace (a newer version never lands before an older one).
 */
export function createSaveQueue(deps: SaveQueueDeps) {
  const setTimer = deps.setTimer ?? ((callback: () => void, ms: number) => window.setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle: number) => window.clearTimeout(handle));
  const pending = new Map<string, { workspace: SavedWorkspace; timer: number }>();
  const inFlight = new Set<string>();
  const queued = new Map<string, { workspace: SavedWorkspace; keepalive: boolean }>();
  const dropped = new Set<string>();

  function write(workspace: SavedWorkspace, keepalive = false, mirrored = false): void {
    if (dropped.has(workspace.id)) return;
    if (!mirrored && deps.mirror && !deps.mirror(workspace)) return;
    if (inFlight.has(workspace.id)) {
      queued.set(workspace.id, { workspace, keepalive });
      return;
    }
    inFlight.add(workspace.id);
    void deps.save(workspace, keepalive).catch(() => undefined).finally(() => {
      inFlight.delete(workspace.id);
      const next = queued.get(workspace.id);
      queued.delete(workspace.id);
      if (next) write(next.workspace, next.keepalive, true);
    });
  }

  function settle(id: string, mode: "flush" | "cancel", keepalive = false): void {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimer(entry.timer);
    if (mode === "cancel") return;
    if (!keepalive) deps.onCommit(entry.workspace);
    write(entry.workspace, keepalive);
  }

  return {
    schedule(workspace: SavedWorkspace): void {
      dropped.delete(workspace.id);
      const previous = pending.get(workspace.id);
      if (previous) clearTimer(previous.timer);
      const timer = setTimer(() => settle(workspace.id, "flush"), deps.debounceMs);
      pending.set(workspace.id, { workspace, timer });
    },
    /** Flushes or cancels one workspace's pending save, or all of them. */
    settle(mode: "flush" | "cancel", keepalive = false, id?: string): void {
      for (const each of id === undefined ? [...pending.keys()] : [id]) settle(each, mode, keepalive);
    },
    /** Replaces a pending write only after the new version is accepted locally. */
    now(workspace: SavedWorkspace, editor = false): boolean {
      dropped.delete(workspace.id);
      if (deps.mirror && !(editor ? deps.mirror(workspace,true) : deps.mirror(workspace))) return false;
      settle(workspace.id, "cancel");
      write(workspace, false, true);
      return true;
    },
    /** Deleted or conflicted workspaces drop their pending and queued writes. */
    drop(id: string): void {
      settle(id, "cancel");
      queued.delete(id);
      dropped.add(id);
    },
    pendingIds: (): string[] => [...pending.keys()],
  };
}
