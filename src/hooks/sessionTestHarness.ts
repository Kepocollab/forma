import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { StreamMetrics, StreamMode } from "@/engine/types";
import { RunRegistry } from "./runRegistry";
import { createRunActions, type RunContext } from "./sessionRuns";

/** Test double of the session: refs, an in-memory workspace list and what the screen shows. */
export function createSessionHarness() {
  const registry = new RunRegistry();
  const workspaces = { current: [] as SavedWorkspace[] };
  const activeId = { current: "" };
  const code = { current: "" };
  const liveState = { current: {} as Record<string, unknown> };
  const patchCount = { current: 0 };
  const mode = { current: "instant" as StreamMode };
  const renamed = { current: new Set<string>() };
  const screen = { code: "", title: "", shows: [] as string[], renders: 0 };
  const notes: string[] = [];
  const persisted: SavedWorkspace[] = [];
  const upsert = (workspace: SavedWorkspace) => {
    workspaces.current = [workspace, ...workspaces.current.filter((item) => item.id !== workspace.id)];
  };
  const ctx: RunContext = {
    registry, activeId, code, liveState, patchCount, mode, renamed, workspaces,
    liveAvailable: () => false,
    persistNow: (workspace) => { upsert(workspace); persisted.push(workspace); },
    stage: upsert,
    flushSaves: () => undefined,
    recordUndo: () => undefined,
    clearUndo: () => undefined,
    notify: (message) => { notes.push(message); },
    show: (workspace) => {
      activeId.current = workspace.id; code.current = workspace.code; liveState.current = { ...workspace.state };
      patchCount.current = workspace.patchCount; screen.code = workspace.code; screen.title = workspace.title; screen.shows.push(workspace.id);
    },
    setCode: (next) => { screen.code = next; },
    setTitle: (next) => { screen.title = next; },
    setScenarioId: () => undefined,
    setMetrics: (_next: StreamMetrics | ((prev: StreamMetrics) => StreamMetrics)) => undefined,
    setPatchCount: () => undefined,
    setLiveError: () => undefined,
    setHydrated: () => undefined,
    bumpRender: () => { screen.renders += 1; },
    highlight: () => undefined,
  };
  const actions = createRunActions(ctx);
  /** What a user sees after clicking another tab: no run is touched. */
  const select = (id: string) => {
    const saved = workspaces.current.find((item) => item.id === id);
    if (saved) ctx.show(saved);
  };
  const find = (id: string) => workspaces.current.find((item) => item.id === id);
  return { registry, workspaces, activeId, code, renamed, screen, notes, persisted, ctx, actions, select, find, upsert };
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
