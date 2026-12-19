import { createParser } from "@openuidev/lang-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyMatrixOverridesToCode } from "@/hooks/matrixStateCode";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { formaLibrary } from "@/openui/library";
import { buildDesktopCompareFallback } from "@/openui/toolStrictPrompts";
import { reconcileFollowUpState } from "./desktopFollowUpState";
import { createDesktopActionDispatcher } from "./desktopOpenUiActions";
import type { OverlayReplayReq } from "./desktopOpenUiHelpers";

const { streamLivePatchMock, emitOutilToastMock } = vi.hoisted(() => ({
  streamLivePatchMock: vi.fn(),
  emitOutilToastMock: vi.fn(),
}));

vi.mock("@/engine/liveClient", () => ({ streamLivePatch: streamLivePatchMock }));

vi.mock("@/openui/components/outils/cadre/outilKit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/openui/components/outils/cadre/outilKit")>();
  return { ...actual, emitOutilToast: emitOutilToastMock };
});

const formaSchema = formaLibrary.toJSONSchema();

const MATRIX_KEYS = [
  "weightedMatrix.customCriteria", "weightedMatrix.customCandidates",
  "weightedMatrix.scoreOverrides", "weightedMatrix.criterionLabels",
] as const;

const CUSTOM_CRITERION = { id: "crit-1", label: "Tax", weight: 60 };
const CUSTOM_CANDIDATE = {
  id: "custom-1", name: "Co-op", meta: "$1.8k/mo",
  scores: [65, 60, 70, 55], highlight: "Balanced", tradeoff: "Board approval",
};

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function makeMixedMatrixState(): Record<string, unknown> {
  return {
    $w0: 80, $pick: "opt1",
    "weightedMatrix.customCriteria": [CUSTOM_CRITERION],
    "weightedMatrix.customCandidates": { value: [CUSTOM_CANDIDATE] },
    "weightedMatrix.scoreOverrides": { opt0: [90, 65, 40, 80] },
    "weightedMatrix.criterionLabels": { value: { c0: "Cashflow" } },
  };
}

describe("applyMatrixOverridesToCode zero-orphan guarantee", () => {
  it("Case A: emits only candCustom1 when criteria arg is unresolvable and candidates arg is valid", () => {
    const code = [
      "root = Surface([board])",
      '$pick = "opt0"',
      'board = WeightedMatrix("Comparison", $pick, missingCrit, [o0, o1])',
      'o0 = MatrixCandidate("opt0", "Rent", "", [70, 65], "", "")',
      'o1 = MatrixCandidate("opt1", "Buy", "", [40, 45], "", "")',
    ].join("\n");
    const out = applyMatrixOverridesToCode(code, {
      "weightedMatrix.customCriteria": [CUSTOM_CRITERION],
      "weightedMatrix.customCandidates": [{ ...CUSTOM_CANDIDATE, scores: [65, 60] }],
    });
    expect(out).toContain('candCustom1 = MatrixCandidate("custom-1"');
    expect(out).toContain("[o0, o1, candCustom1]");
    expect(out).not.toContain("cCustom1");
    expect(out).not.toContain("$wCustom1");
    expect(out).not.toContain('MatrixCriterion("crit-1"');
  });

  it("Case B: emits nothing when candidates arg is unresolvable and only customCandidates is present", () => {
    const code = [
      "root = Surface([board])", '$pick = "opt0"', "$w0 = 50", "$w1 = 50", "$w2 = 50",
      'board = WeightedMatrix("Comparison", $pick, [c0, c1, c2], missingCand)',
      'c0 = MatrixCriterion("c0", "Cost", $w0)',
      'c1 = MatrixCriterion("c1", "Flex", $w1)',
      'c2 = MatrixCriterion("c2", "Value", $w2)',
    ].join("\n");
    const out = applyMatrixOverridesToCode(code, { "weightedMatrix.customCandidates": [CUSTOM_CANDIDATE] });
    expect(out).toBe(code);
    expect(out).not.toContain("candCustom1");
    expect(out).not.toContain('MatrixCandidate("custom-1"');
  });

  it("Case C: valid round-trip with all 4 overrides parses cleanly with zero errors/unresolved/orphaned", () => {
    const base = buildDesktopCompareFallback("Rent vs Buy", "en")!;
    const out = applyMatrixOverridesToCode(base, makeMixedMatrixState());
    expect(out).toContain('"Cashflow"');
    expect(out).toContain("[90, 65, 40, 80]");
    expect(out).toContain('MatrixCriterion("crit-1", "Tax"');
    expect(out).toContain('MatrixCandidate("custom-1", "Co-op"');
    const parsed = createParser(formaSchema, "Surface").parse(out);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
  });
});

describe("reconcileFollowUpState WeightedMatrix round-trip", () => {
  it("purges serialized matrix keys, keeps $pick/$w0, and prevents duplication on re-apply", () => {
    const base = buildDesktopCompareFallback("Rent vs Buy", "en")!;
    const liveState = makeMixedMatrixState();
    const baked = applyStateOverridesToCode(base, liveState);
    const res = reconcileFollowUpState(baked, baked, liveState);

    expect(res.rehydrate).toBe(true);
    for (const key of MATRIX_KEYS) expect(res.state).not.toHaveProperty(key);
    expect(res.state.$pick).toBe("opt1");
    expect(res.state.$w0).toBe(80);

    const reapplied = applyStateOverridesToCode(res.code, res.state);
    expect(countOccurrences(reapplied, 'MatrixCriterion("crit-1"')).toBe(1);
    expect(countOccurrences(reapplied, 'MatrixCandidate("custom-1"')).toBe(1);
    const parsed = createParser(formaSchema, "Surface").parse(reapplied);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
  });
});

describe("@PatchSurface WeightedMatrix continuity", () => {
  beforeEach(() => { streamLivePatchMock.mockReset(); emitOutilToastMock.mockReset(); });

  it("purges all 4 weightedMatrix.* keys from stateRef and passes purged state to applyProgram", async () => {
    const base = buildDesktopCompareFallback("Rent vs Buy", "en")!;
    const codeRef = { current: base };
    const stateRef = { current: makeMixedMatrixState() };
    const patchAbortRef: { current: AbortController | null } = { current: null };
    const applyProgram = vi.fn((nextCode: string, _preserveState: boolean, _nextState?: Record<string, unknown>) => {
      codeRef.current = nextCode;
    });
    const replays: OverlayReplayReq[] = [];
    let expectedMerged = "";

    streamLivePatchMock.mockImplementationOnce(async ({ currentCode }: { currentCode: string }) => {
      expect(currentCode).toContain('MatrixCriterion("crit-1"');
      expect(currentCode).toContain('MatrixCandidate("custom-1"');
      expectedMerged = currentCode.replace('"Comparison"', '"Comparison (Updated)"');
      return { patchCode: "board = ...", mergedCode: expectedMerged };
    });

    const controller = createDesktopActionDispatcher({
      getTaskId: () => 7, getLang: () => "en", codeRef, stateRef, patchAbortRef,
      applyProgram, setReplay: (req) => replays.push(req),
    });

    controller.handleAction({ type: "PatchSurface", params: { patchId: "refine", label: "Matrix updated" } });
    await vi.waitFor(() => expect(applyProgram).toHaveBeenCalledTimes(1));

    const call = applyProgram.mock.calls[0]!;
    const purgedState = call[2];
    expect(call[0]).toBe(expectedMerged);
    expect(call[1]).toBe(true);
    expect(purgedState).toBeDefined();
    for (const key of MATRIX_KEYS) {
      expect(stateRef.current).not.toHaveProperty(key);
      expect(purgedState).not.toHaveProperty(key);
    }
    expect(purgedState?.$pick).toBe("opt1");
    expect(purgedState?.$w0).toBe(80);
    const reapplied = applyStateOverridesToCode(expectedMerged, purgedState ?? {});
    expect(countOccurrences(reapplied, 'MatrixCriterion("crit-1"')).toBe(1);
    expect(countOccurrences(reapplied, 'MatrixCandidate("custom-1"')).toBe(1);
  });
});
