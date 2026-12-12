import { describe, expect, it } from "vitest";
import { evidenceDetails, evidenceVerdict } from "./evidenceModel";
import { renderTree, storeFor } from "@/engine/rentTestUtils";
import { resolveLocalScenario } from "@/engine/scenarios";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import type { SavedWorkspace } from "@/engine/workspaceStore";

const { id, title, code } = resolveLocalScenario({ prompt: "Compare Nova vs Atlas for video editing" });
function saved(values: string[], bake = false): SavedWorkspace {
  const row = { label: "Export time", unit: "min", goal: "min", limit: "", values };
  const state = { $evidence: JSON.stringify({ names: ["Nova", "Atlas"], rows: [row], priority: null }) };
  return {
    id: "board", scenarioId: id, title, patchCount: 0, updatedAt: 1,
    code: bake ? applyStateOverridesToCode(code, state) : code, state: bake ? {} : state,
  };
}

describe("Evidence on reopen", () => {
  it.each([false, true])("reports the real leader in the home verdict (baked %s)", (bake) => {
    const first = saved(["12", "8"], bake);
    const second = saved(["6", "8"], bake);
    expect(evidenceVerdict(first.code, first.state)).toMatchObject({
      pill: "Atlas", headline: expect.stringMatching(/^Atlas.*4 min.*Nova/),
    });
    expect(evidenceVerdict(second.code, second.state)).toMatchObject({ pill: "Nova" });
    expect(evidenceDetails(first.code, first.state)?.get("Export time · Atlas")).toBe("8 min");
  });

  it("evaluates the actual @CopySummary event from the current input store", () => {
    const initial = saved(["12", "8"]);
    const store = storeFor(initial.code, initial.state);
    function event() { return renderTree(initial.code, store).find(node => node.typeName === "SurfaceHeader")?.props.onPress; }
    expect(event()).toMatchObject({ steps: [{ name: "CopySummary", params: { body: expect.stringMatching(/^Atlas.*4 min.*Nova/) } }] });
    store.set("$evidence", saved(["3", "7"]).state.$evidence);
    expect(event()).toMatchObject({ steps: [{ name: "CopySummary", params: { body: expect.stringMatching(/^Nova.*4 min.*Atlas/) } }] });
  });

  it("finds a renamed live binding and ignores unrelated surfaces", () => {
    const workspace = saved(["12", "8"]);
    const live = workspace.code.replaceAll("$evidence", "$inputs");
    const state = { $inputs: workspace.state.$evidence };
    expect(evidenceVerdict(live, state)?.pill).toBe("Atlas");
    expect(evidenceDetails(live, state)?.get("Export time · Atlas")).toBe("8 min");
    expect(evidenceVerdict('root = Surface([SurfaceHeader("Other")])', state)).toBeNull();
  });
});
