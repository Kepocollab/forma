import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionHarness, wait } from "./sessionTestHarness";

// Model real asynchronous lines in these run-isolation tests without delaying production fallback.
vi.mock("@/engine/streamClient", async (load) => {
  const actual = await load<typeof import("@/engine/streamClient")>();
  return { ...actual, streamOpenUiProgram: (opts: Parameters<typeof actual.streamOpenUiProgram>[0]) => actual.streamOpenUiProgram({ ...opts, delayMs: 26 }) };
});

const PLAN = "Planifie mon lancement à partir du 1er mai 2027. Cadrage 2 jours, prototype 5 jours puis tests 3 jours. Après le cadrage, prépare aussi un film de 6 jours en parallèle. Lance seulement après les tests et le film.";
const STORY = "Prépare un storyboard de 15 secondes pour présenter Forma";

let streamCalls = 0;
beforeEach(() => {
  streamCalls = 0;
  vi.stubGlobal("fetch", (url: string) => {
    if (String(url).includes("/api/stream")) streamCalls += 1;
    return Promise.reject(new TypeError("offline test"));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("workspace-independent generation (F01–F06, F10)", () => {
  it("F01 · the workspace exists at send and another tab keeps the focus", async () => {
    const h = createSessionHarness();
    h.upsert({ id: "b", scenarioId: "custom", title: "B", code: "root = Surface([])", state: {}, patchCount: 0, updatedAt: 1 });
    const done = h.actions.startSurface({ prompt: STORY });
    const a = h.workspaces.current[0];
    expect(a?.run?.prompt).toBe(STORY);
    expect(a?.title).toBe("Storyboard");
    h.select("b");
    await done;
    expect(h.activeId.current).toBe("b");
    expect(h.screen.code).toBe("root = Surface([])");
    const finished = h.find(a?.id ?? "");
    expect(finished?.code).toContain("StoryBoard(");
    expect(finished?.run).toBeUndefined();
    expect(h.registry.get(a?.id ?? "")?.phase).toBe("done");
  });

  it("F02 · home and back keep the same run with a single request", async () => {
    const h = createSessionHarness();
    const done = h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    const requestId = h.registry.get(id)?.requestId;
    await wait(60);
    h.activeId.current = "";
    await wait(60);
    h.select(id);
    expect(h.registry.get(id)?.requestId).toBe(requestId);
    expect(h.registry.get(id)?.phase).toBe("streaming");
    await done;
    expect(streamCalls).toBe(1);
    expect(h.find(id)?.code).toContain('tSortie = PlanTask("sortie", "Sortie", 1, ["tests", "film"]');
    expect(h.screen.code).toBe(h.find(id)?.code);
  });

  it("F03 · interleaved A/B runs land in their own workspaces", async () => {
    const h = createSessionHarness();
    const runA = h.actions.startSurface({ prompt: PLAN });
    const a = h.activeId.current;
    await wait(40);
    const runB = h.actions.startSurface({ prompt: STORY });
    const b = h.activeId.current;
    expect(a).not.toBe(b);
    await wait(30);
    h.select(a);
    await Promise.all([runA, runB]);
    expect(h.find(a)?.code).toContain("ProjectPlan(");
    expect(h.find(a)?.code).not.toContain("StoryBoard(");
    expect(h.find(b)?.code).toContain("StoryBoard(");
    expect(h.screen.code).toBe(h.find(a)?.code);
  });

  it("F04 · stop is per workspace, idempotent, and ignores late events", async () => {
    const h = createSessionHarness();
    const run = h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    await wait(120);
    const first = h.registry.stop(id);
    const second = h.registry.stop(id);
    expect(first?.phase).toBe("stopped");
    expect(second).toBeNull();
    const frozen = h.registry.get(id)?.code;
    await run;
    await wait(80);
    expect(h.registry.get(id)?.phase).toBe("stopped");
    expect(h.registry.get(id)?.code).toBe(frozen);
    expect(h.find(id)?.code).not.toContain('tSortie = PlanTask(');
  });

  it("F05 · a replacement in A obsoletes only A's previous run", async () => {
    const h = createSessionHarness();
    const first = h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    await wait(50);
    const second = h.actions.startSurface({ prompt: STORY, workspaceId: id });
    await Promise.all([first, second]);
    expect(h.registry.get(id)?.phase).toBe("done");
    expect(h.find(id)?.code).toContain("StoryBoard(");
    expect(h.find(id)?.code).not.toContain("ProjectPlan(");
    expect(h.workspaces.current.filter((item) => item.id === id)).toHaveLength(1);
  });

  it("F06 · deleting during the stream kills the run and leaves no ghost tab", async () => {
    const h = createSessionHarness();
    const run = h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    await wait(60);
    h.registry.kill(id);
    h.workspaces.current = h.workspaces.current.filter((item) => item.id !== id);
    await run;
    await wait(60);
    expect(h.find(id)).toBeUndefined();
    expect(h.registry.get(id)).toBeNull();
    expect(h.persisted.filter((item) => item.id === id && !item.run)).toHaveLength(0);
  });

  it("F10 · Storyboard → Lancement → Storyboard keeps both results (Instant)", async () => {
    const h = createSessionHarness();
    await h.actions.startSurface({ prompt: PLAN });
    const plan = h.activeId.current;
    const story = h.actions.startSurface({ prompt: STORY });
    const board = h.activeId.current;
    h.select(plan);
    await h.actions.runPatch("refine-in-place", "Ajoute un jour aux tests", "Ajoute un jour aux tests");
    h.select(board);
    await story;
    expect(h.find(plan)?.state).toMatchObject({ $dTests: 4, $selected: "tests" });
    expect(h.find(board)?.code).toContain('shot3 = StoryShot("Le planning", 9, 15, "schedule", "")');
    expect(h.screen.code).toBe(h.find(board)?.code);
  });

  it("keeps a manual rename made during the generation", async () => {
    const h = createSessionHarness();
    const run = h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    h.renamed.current.add(id);
    const current = h.find(id);
    if (current) h.upsert({ ...current, title: "Mon lancement" });
    await run;
    expect(h.find(id)?.title).toBe("Mon lancement");
  });

  it("keeps a local-only personal project on-device after selecting AI in another workspace", async () => {
    const h = createSessionHarness();
    await h.actions.startSurface({ prompt: PLAN });
    const plan = h.activeId.current;
    const saved = h.find(plan);
    if (saved) h.upsert({ ...saved, localOnly: true });
    h.ctx.mode.current = "live";
    const requests = vi.fn();
    vi.stubGlobal("fetch", requests);
    await h.actions.runPatch("refine-in-place", "Ajoute un jour aux tests", "Ajoute un jour aux tests");
    expect(h.find(plan)?.state).toMatchObject({ $dTests: 4 });
    expect(requests).not.toHaveBeenCalled();
  });
  it("refuses to refine a locked decision", async () => {
    const h = createSessionHarness();
    await h.actions.startSurface({ prompt: PLAN });
    const id = h.activeId.current;
    const saved = h.find(id);
    if (saved) h.upsert({ ...saved, status: "locked" });
    await h.actions.runPatch("refine-in-place", "Ajoute un jour aux tests", "Ajoute un jour aux tests");
    expect(h.notes.at(-1)).toContain("Locked");
    expect(h.registry.get(id)?.kind).toBe("create");
    expect(h.find(id)?.state).toEqual({});
  });

  it("commits a late refine to its own workspace even when another one is visible", async () => {
    const h = createSessionHarness();
    await h.actions.startSurface({ prompt: PLAN });
    const plan = h.activeId.current;
    h.upsert({ id: "other", scenarioId: "custom", title: "Other", code: "root = Surface([])", state: {}, patchCount: 0, updatedAt: 1 });
    const refine = h.actions.runPatch("refine-in-place", "Ajoute un jour aux tests", "Ajoute un jour aux tests");
    h.select("other");
    await refine;
    expect(h.find(plan)?.state).toMatchObject({ $dTests: 4 });
    expect(h.find("other")?.state).toEqual({});
    expect(h.screen.code).toBe("root = Surface([])");
  });
});
