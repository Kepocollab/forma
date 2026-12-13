import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "./openuiParser";
import { applyInstantRefine } from "./patchClient";
import { decodeShareHash, encodeSharePayload, ShareLinkSizeError } from "./shareLink";
import { deriveWorkspaceVerdict, parseCandidates } from "./workspaceVerdict";
import type { SavedWorkspace } from "./workspaceStore";

const matrix = [
  "root = Surface([matrix])",
  '$selected = "bronze"',
  'matrix = WeightedMatrix("Materials", $selected, [contrast, friction], [bronze])',
  'contrast = MatrixCriterion("contrast", "Contrast", 50)',
  'friction = MatrixCriterion("friction", "Friction", 50)',
  'bronze = MatrixCandidate("bronze", "Bronze", "", [20, 0], "", "")',
].join("\n");

function workspace(code: string, state: Record<string, unknown> = {}): SavedWorkspace {
  return { id: "materials", title: "Materials", scenarioId: "custom", code, state, patchCount: 0, updatedAt: 0 };
}

describe("Matrix scores are observations, not defaults", () => {
  it("adds a named option without sneaking in an initial score", () => {
    const added = applyInstantRefine(matrix, 'Add candidate "Silver"');
    expect(added).not.toBeNull();
    const code = added?.mergedCode ?? "";
    expect(parseFormaProgram(code).meta.errors).toEqual([]);
    expect(parseCandidates(workspace(code))).toContainEqual({ id: "silver", name: "Silver", scores: [] });
    expect(deriveWorkspaceVerdict(workspace(code))).toMatchObject({ pill: "Bronze #1", numericValue: 10 });
  });

  it("preserves the original score when another candidate has the same name", () => {
    const added = applyInstantRefine(matrix, 'Add candidate "Bronze"');
    const next = workspace(added?.mergedCode ?? "");
    expect(parseCandidates(next)).toEqual([
      { id: "bronze-2", name: "Bronze", scores: [] },
      { id: "bronze", name: "Bronze", scores: [20, 0] },
    ]);
    expect(deriveWorkspaceVerdict(next).numericValue).toBe(10);
  });

  it("leaves missing, invalid, and out-of-range values unranked but accepts actual zero", () => {
    const state = { "weightedMatrix.customCandidates": [
      { id: "short", name: "Short", scores: [100] },
      { id: "gap", name: "Gap", scores: [100, null] },
      { id: "invalid", name: "Invalid", scores: [100, 110] },
      { id: "zero", name: "Zero", scores: [35, 0] },
    ] };
    const ws = workspace(matrix, state);
    expect(deriveWorkspaceVerdict(ws)).toMatchObject({ pill: "Zero #1", numericValue: 18 });
    expect(deriveWorkspaceVerdict(workspace(matrix.replace("[20, 0]", "[100, $missing]"))).numericValue).toBeNull();
  });
});

describe("a share link carries its complete shareable content or fails", () => {
  it("round-trips an added candidate including its unscored state", async () => {
    const state = { "weightedMatrix.customCandidates": [{ id: "silver", name: "Silver", scores: [] }] };
    const token = await encodeSharePayload(workspace(matrix, state));
    await expect(decodeShareHash(token)).resolves.toMatchObject({ ok: true, state });
  });

  it.each(["weightedMatrix.customCandidates", "checklist:items", "timeline:items"])(
    "refuses to silently drop %s if only the core program fits",
    async key => {
      const state = { [key]: [{ label: "x".repeat(17_000) }] };
      await expect(encodeSharePayload(workspace(matrix, state))).rejects.toBeInstanceOf(ShareLinkSizeError);
      expect(state[key]?.[0]?.label).toHaveLength(17_000);
    },
  );
});
