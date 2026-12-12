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
      const partial = 'root = Surface([plan])\nplan = ProjectPlan("Lancement", "2027-05-01", [tCadrage], $view, $selected, "2027-05-02", "fr", 8, $order)';
      options.onChunk(partial, 2, "rust-sse", 5);
      options.onChunk(`${partial}\n$dCad`, 3, "rust-sse", 5);
      throw new Error("network down");
    },
  };
});

describe("F08 · network failure then retry", () => {
  it("keeps the last renderable program, reports a local failure and retries in place", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline test")));
    const h = createSessionHarness();
    const prompt = "Cadrage 2 jours puis prototype 5 jours, lance après.";
    await h.actions.startSurface({ prompt });
    const id = h.activeId.current;
    expect(h.registry.get(id)?.phase).toBe("error");
    expect(h.find(id)?.code).toContain('plan = ProjectPlan("Lancement"');
    expect(h.find(id)?.code).not.toContain("$dCad");
    expect(h.find(id)?.run).toBeUndefined();
    expect(h.notes.at(-1)).toContain("Stream interrupted");
    await h.actions.startSurface({ prompt, workspaceId: id });
    expect(h.registry.get(id)?.phase).toBe("done");
    expect(h.find(id)?.code).toContain('tPrototype = PlanTask("prototype"');
    expect(h.workspaces.current.filter((item) => item.id === id)).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
