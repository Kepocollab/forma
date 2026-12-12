import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capWorkspaces, type SavedWorkspace } from "@/engine/workspaceStore";
import { createSaveQueue } from "./saveQueue";
import { mergeWorkspaceLists, watchSaveLifecycle } from "./useWorkspacePersistence";

const ws = (id: string, updatedAt: number, extra: Partial<SavedWorkspace> = {}): SavedWorkspace => ({
  id, scenarioId: "custom", title: id, code: "root = Surface([])", state: {}, patchCount: 0, updatedAt, ...extra,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(delays: number[] = []) {
  const written: SavedWorkspace[] = [];
  const committed: string[] = [];
  let call = 0;
  const queue = createSaveQueue({
    save: (workspace) => new Promise<void>((resolve) => {
      const delay = delays[call] ?? 0; call += 1;
      setTimeout(() => { written.push(workspace); resolve(); }, delay);
    }),
    onCommit: (workspace) => committed.push(workspace.id),
    debounceMs: 220,
    setTimer: (callback, ms) => setTimeout(callback, ms) as unknown as number,
    clearTimer: (handle) => clearTimeout(handle),
  });
  return { queue, written, committed };
}

describe("per-workspace saves (F07, F09)", () => {
  it("reports a refused immediate mirror and keeps the pending edit available", async () => {
    const written: number[] = [];
    const queue = createSaveQueue({
      debounceMs: 220,
      onCommit: () => undefined,
      mirror: (item) => item.updatedAt !== 2,
      save: async (item) => { written.push(item.updatedAt); },
      setTimer: callback => setTimeout(callback, 220) as unknown as number,
      clearTimer: id => clearTimeout(id),
    });
    queue.schedule(ws("project", 1));
    expect(queue.now(ws("project", 2))).toBe(false);
    expect(queue.pendingIds()).toEqual(["project"]);
    expect(written).toEqual([]);
    await vi.advanceTimersByTimeAsync(220);
    expect(written).toEqual([1]);
  });

  it("flushes the last edit synchronously on hide, without a duplicate pagehide write", () => {
    const page = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("window", page);
    vi.stubGlobal("document", doc);
    const persisted: string[] = [];
    const queue = createSaveQueue({
      debounceMs: 220, onCommit: () => undefined,
      mirror: item => { persisted.push(item.id); return true; },
      save: async () => undefined,
      setTimer: callback => setTimeout(callback, 220) as unknown as number,
      clearTimer: id => clearTimeout(id),
    });
    const stop = watchSaveLifecycle(() => queue.settle("flush", true));
    try {
      queue.schedule(ws("last-edit", 1));
      doc.dispatchEvent(new Event("visibilitychange"));
      expect(persisted).toEqual([]);
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
      expect(persisted).toEqual(["last-edit"]);
      page.dispatchEvent(new Event("pagehide"));
      expect(persisted).toEqual(["last-edit"]);
      queue.schedule(ws("fallback", 2));
      page.dispatchEvent(new Event("pagehide"));
      expect(persisted).toEqual(["last-edit", "fallback"]);
      stop();
      queue.schedule(ws("detached", 3));
      doc.dispatchEvent(new Event("visibilitychange"));
      page.dispatchEvent(new Event("pagehide"));
      expect(queue.pendingIds()).toEqual(["detached"]);
    } finally {
      stop();
      queue.settle("cancel");
      vi.unstubAllGlobals();
    }
  });

  it("writes pagehide to the local mirror even with an older server request in flight", () => {
    const mirrored: number[] = [];
    const queue = createSaveQueue({
      debounceMs: 200, onCommit: () => undefined,
      mirror: (item) => { mirrored.push(item.updatedAt); return true; },
      save: () => new Promise<void>(() => undefined),
      setTimer: callback => setTimeout(callback, 200) as unknown as number,
      clearTimer: id => clearTimeout(id),
    });
    queue.now(ws("a", 1));
    queue.schedule(ws("a", 2));
    queue.settle("flush", true);
    expect(mirrored).toEqual([1, 2]);
  });
  it("F07 · a refine in A and a rename in B within 220 ms both persist", async () => {
    const { queue, written } = setup();
    queue.schedule(ws("b", 2, { title: "B renamed", state: { $x: 1 } }));
    await vi.advanceTimersByTimeAsync(100);
    queue.now(ws("a", 3, { state: { $dTests: 4 } }));
    await vi.advanceTimersByTimeAsync(119);
    expect(written.map((item) => item.id)).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(2);
    expect(written.map((item) => `${item.id}:${item.title}`)).toEqual(["a:a", "b:B renamed"]);
    expect(written.find((item) => item.id === "b")?.state).toEqual({ $x: 1 });
  });

  it("F07 · the debounce coalesces one workspace and flush-on-hide keeps it", async () => {
    const { queue, written, committed } = setup();
    queue.schedule(ws("b", 1, { state: { $x: 1 } }));
    queue.schedule(ws("b", 2, { state: { $x: 2 } }));
    queue.settle("flush", true);
    await vi.runAllTimersAsync();
    expect(written).toHaveLength(1);
    expect(written[0]?.state).toEqual({ $x: 2 });
    expect(committed).toEqual([]);
  });

  it("F09 · inverted save responses never let an older version land last", async () => {
    const { queue, written } = setup([300, 10, 10]);
    queue.now(ws("a", 1, { title: "v1" }));
    queue.now(ws("a", 2, { title: "v2" }));
    queue.now(ws("a", 3, { title: "v3" }));
    await vi.runAllTimersAsync();
    expect(written.map((item) => item.title)).toEqual(["v1", "v3"]);
  });

  it("F09 · a stale hydration never replaces newer local work", () => {
    const local = [ws("a", 10, { title: "local newer" }), ws("b", 5)];
    const server = [ws("a", 4, { title: "server stale" }), ws("c", 7)];
    const merged = mergeWorkspaceLists(local, server, new Set());
    expect(merged.find((item) => item.id === "a")?.title).toBe("local newer");
    expect(merged.map((item) => item.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("F09 · the workspace limit never drops the active or a generating workspace", () => {
    const list = Array.from({ length: 14 }, (_, index) => ws(`w${index}`, 100 - index));
    const capped = capWorkspaces(list, new Set(["w13", "w12"]));
    expect(capped).toHaveLength(12);
    expect(capped.map((item) => item.id)).toContain("w13");
    expect(capped.map((item) => item.id)).toContain("w12");
    expect(capped.map((item) => item.id)).not.toContain("w11");
  });

  it("drops pending and queued writes of a deleted workspace", async () => {
    const { queue, written } = setup([50]);
    queue.now(ws("a", 1));
    queue.now(ws("a", 2));
    queue.schedule(ws("a", 3));
    queue.drop("a");
    await vi.runAllTimersAsync();
    expect(written.map((item) => item.updatedAt)).toEqual([1]);
  });
});
