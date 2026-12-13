import { describe, expect, it, vi } from "vitest";
import { createSessionHarness } from "./sessionTestHarness";

let failNext = true;
vi.mock("@/engine/streamClient", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/engine/streamClient")>();
  return {
    ...original,
    streamOpenUiProgram: async (options: Parameters<typeof original.streamOpenUiProgram>[0]) => {
      if (!failNext) return original.streamOpenUiProgram({ ...options, delayMs: 1 });
      failNext = false;
      options.onMeta?.({ scenarioId: "project-plan", title: "Lancement", engine: "rust-sse" });
      const { resolvePlanScenario } = await import("@/plan/planScenario");
      const partial = resolvePlanScenario("Cadrage 2 jours puis prototype 5 jours, lance après.")!.code;
      options.onChunk(partial, 2, "rust-sse", 5);
      options.onChunk(`${partial}\n$dCad`, 3, "rust-sse", 5);
      throw new Error("network down");
    },
  };
});

describe("F08 · network failure then retry", () => {
  it("retries the failed edit on the right project without regenerating or clearing its work", async () => {
    const h = createSessionHarness();
    const base = { id: "ws-plan", title: "Lancement", code: "", prompt: "Plan du lancement", updatedAt: 1, patchCount: 2,
      scenarioId: "project-plan", state: { $dTests: 4, $dPrototype: 6 } };
    const { resolvePlanScenario } = await import("@/plan/planScenario");
    const project = resolvePlanScenario("Cadrage 2 jours puis prototype 5 jours puis tests 3 jours, lance après.")!;
    h.upsert({ ...base, code: project.code });
    h.upsert({ ...base, id: "other", code: "root = Surface([])" });
    const failed = h.registry.start(base.id, "refine", "Ajoute un jour aux tests");
    h.registry.finish(failed, "error", "interrupted");
    h.select("other");
    const clear = vi.spyOn(h.ctx, "clearUndo");
    await h.actions.relaunch(base.id);
    expect(h.activeId.current).toBe(base.id);
    expect(h.find(base.id)).toMatchObject({ patchCount: 3, state: { $dTests: 5, $dPrototype: 6 } });
    expect(h.find("other")?.patchCount).toBe(2);
    expect(clear).not.toHaveBeenCalled();
  });
  it("keeps the last renderable program, reports a local failure and retries in place", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline test")));
    const h = createSessionHarness();
    const prompt = "Cadrage 2 jours puis prototype 5 jours, lance après.";
    await h.actions.startSurface({ prompt });
    const id = h.activeId.current;
    expect(h.registry.get(id)?.phase).toBe("error");
    expect(h.find(id)?.code).toContain('plan = ProjectPlan("Lancement"');
    expect(h.find(id)?.code.split("\n")).not.toContain("$dCad");
    expect(h.find(id)?.run).toBeUndefined();
    expect(h.notes.at(-1)).toContain("network down");
    await h.actions.startSurface({ prompt, workspaceId: id });
    expect(h.registry.get(id)?.phase).toBe("done");
    expect(h.find(id)?.code).toContain('tPrototype = PlanTask("prototype"');
    expect(h.workspaces.current.filter((item) => item.id === id)).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("does not replace a saved workspace when the new result cannot be saved", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline test")));
    const h = createSessionHarness();
    const prompt = "Cadrage 2 jours puis prototype 5 jours, lance après.";
    const { resolvePlanScenario } = await import("@/plan/planScenario");
    const plan = resolvePlanScenario(prompt)!;
    h.upsert({ id: "original", title: "Mon plan", scenarioId: "project-plan", code: plan.code,
      updatedAt: 1, prompt, patchCount: 1, state: { $dPrototype: 6 } });
    h.select("original");
    const before = h.find("original");
    const save = vi.spyOn(h.ctx, "persistNow").mockReturnValue(false);
    await h.actions.startSurface({ prompt, workspaceId: "original" });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ state: { $dPrototype: 6 } }), true);
    expect(h.find("original")).toBe(before);
    expect(h.screen.code).toBe(plan.code);
    expect(h.registry.get("original")?.phase).toBe("error");
    vi.unstubAllGlobals();
  });
});
