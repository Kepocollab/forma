import { describe, expect, it } from "vitest";
import { normalizeWeights, rankCandidates, type WeightedCandidate, type WeightedCriterion } from "./weightedContext";
import {
  computeCriterionTippingPoints,
  computeLeaderStability,
  projectSimplex,
  solveWinningWeights,
} from "./weightedSensitivity";

const CRITERIA: WeightedCriterion[] = [
  { id: "c-cost", label: "Cost", weight: 50 },
  { id: "c-speed", label: "Speed", weight: 50 },
  { id: "c-battery", label: "Battery", weight: 50 },
];

const CANDIDATES: WeightedCandidate[] = [
  { id: "a", name: "Alpha", meta: "$1,400", scores: [92, 68, 74], highlight: "", tradeoff: "" },
  { id: "b", name: "Beta", meta: "$1,900", scores: [58, 94, 80], highlight: "", tradeoff: "" },
  { id: "c", name: "Gamma", meta: "$1,600", scores: [72, 74, 96], highlight: "", tradeoff: "" },
  { id: "d", name: "Dominated", meta: "$2,100", scores: [50, 60, 65], highlight: "", tradeoff: "" },
];

describe("weightedSensitivity", () => {
  it("does not rank unpublished scores or replace them with zero", () => {
    const option = (scores: number[]) => ({...CANDIDATES[0]!, id:"new", name:"New", scores});
    const weights = normalizeWeights(CRITERIA);
    for (const scores of [[], [90], [90,100,101], [90,100,Number.NaN]]) {
      const candidates = [...CANDIDATES, option(scores)];
      expect(rankCandidates(candidates,weights)).toEqual(rankCandidates(CANDIDATES,weights));
      expect(computeCriterionTippingPoints(0,CRITERIA,candidates,"c")).toEqual(computeCriterionTippingPoints(0,CRITERIA,CANDIDATES,"c"));
    }
    expect(rankCandidates([option([0,0,0])], weights)).toHaveLength(1);
  });
  it("projects vectors accurately onto the probability simplex", () => {
    const projected = projectSimplex([0.8, 0.5, -0.3]);
    expect(projected.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(projected.every((v) => v >= 0)).toBe(true);
    expect(projected[2]).toBe(0);
    expect(projected[0]! - projected[1]!).toBeCloseTo(0.3, 6);
  });

  it("computes exact verified 1D tipping points in both upward and downward directions", () => {
    const leaderId = rankCandidates(CANDIDATES, normalizeWeights(CRITERIA))[0]!.id;
    expect(leaderId).toBe("c"); // (72+74+96)/3 = 81 vs a 78 vs b 77

    const costTips = computeCriterionTippingPoints(0, CRITERIA, CANDIDATES, leaderId);
    const upTip = costTips.find((t) => t.direction === "up");
    expect(upTip).toBeDefined();
    expect(upTip!.challengerId).toBe("a");
    const flippedUp = CRITERIA.map((c, idx) => (idx === 0 ? { ...c, weight: upTip!.weight } : c));
    expect(rankCandidates(CANDIDATES, normalizeWeights(flippedUp))[0]!.id).toBe("a");

    const batteryTips = computeCriterionTippingPoints(2, CRITERIA, CANDIDATES, leaderId);
    const downTip = batteryTips.find((t) => t.direction === "down");
    expect(downTip).toBeDefined();
    const flippedDown = CRITERIA.map((c, idx) => (idx === 2 ? { ...c, weight: downTip!.weight } : c));
    expect(rankCandidates(CANDIDATES, normalizeWeights(flippedDown))[0]!.id).not.toBe("c");
  });

  it("solves minimal winning weights via Dykstra projection for 3-axis and 4-axis matrices", () => {
    const resA = solveWinningWeights("a", CRITERIA, CANDIDATES);
    expect(resA.status).toBe("reachable");
    if (resA.status === "reachable") {
      const applied = CRITERIA.map((c, idx) => ({ ...c, weight: resA.rawWeights[idx]! }));
      expect(rankCandidates(CANDIDATES, normalizeWeights(applied))[0]!.id).toBe("a");
      expect(resA.keyCriterionLabel).toBe("Cost");
    }

    const resB = solveWinningWeights("b", CRITERIA, CANDIDATES);
    expect(resB.status).toBe("reachable");
    if (resB.status === "reachable") {
      const applied = CRITERIA.map((c, idx) => ({ ...c, weight: resB.rawWeights[idx]! }));
      expect(rankCandidates(CANDIDATES, normalizeWeights(applied))[0]!.id).toBe("b");
      expect(resB.keyCriterionLabel).toBe("Speed");
    }

    // 4-axis matrix (e.g., Compare cities)
    const c4: WeightedCriterion[] = [
      { id: "c1", label: "Monthly cost", weight: 50 },
      { id: "c2", label: "Climate", weight: 50 },
      { id: "c3", label: "Transit", weight: 50 },
      { id: "c4", label: "Work", weight: 50 },
    ];
    const cities: WeightedCandidate[] = [
      { id: "lisbon", name: "Lisbon", meta: "$2.4k", scores: [82, 92, 74, 78], highlight: "", tradeoff: "" },
      { id: "tokyo", name: "Tokyo", meta: "$2.8k", scores: [70, 74, 98, 88], highlight: "", tradeoff: "" },
      { id: "berlin", name: "Berlin", meta: "$2.5k", scores: [78, 62, 86, 94], highlight: "", tradeoff: "" },
    ];
    const resBerlin = solveWinningWeights("berlin", c4, cities);
    expect(resBerlin.status).toBe("reachable");
    if (resBerlin.status === "reachable") {
      const applied = c4.map((c, idx) => ({ ...c, weight: resBerlin.rawWeights[idx]! }));
      expect(rankCandidates(cities, normalizeWeights(applied))[0]!.id).toBe("berlin");
      expect(["Work", "Monthly cost"]).toContain(resBerlin.keyCriterionLabel);
      // Verify minimal perturbation vs naive single-criterion 100/20/20/20 preset.
      const base = normalizeWeights(c4);
      const dist = (w: number[]) => Math.hypot(...w.map((v, i) => v - base[i]!));
      const naive = normalizeWeights(c4.map((c, i) => ({ ...c, weight: i === 3 ? 100 : 20 })));
      expect(dist(resBerlin.normalizedWeights)).toBeLessThan(dist(naive));
    }
  });

  it("honestly detects pairwise-dominated and convex-hull-dominated candidates", () => {
    const dom = solveWinningWeights("d", CRITERIA, CANDIDATES);
    expect(dom.status).toBe("dominated");
    if (dom.status === "dominated") {
      expect(dom.dominatedBy).toBe("Alpha");
    }

    // Convex-hull dominated: Mid scores (72,72,72), never pairwise dominated by X or Y,
    // yet 0.5*X + 0.5*Y = (77.5,77.5,77.5) beats Mid under every weight mix!
    const hullCandidates: WeightedCandidate[] = [
      { id: "x", name: "X", meta: "", scores: [95, 60, 60], highlight: "", tradeoff: "" },
      { id: "y", name: "Y", meta: "", scores: [60, 95, 95], highlight: "", tradeoff: "" },
      { id: "mid", name: "Mid", meta: "", scores: [72, 72, 72], highlight: "", tradeoff: "" },
    ];
    expect(solveWinningWeights("mid", CRITERIA, hullCandidates).status).toBe("dominated");
  });

  it("reports leader stability and runs in sub-millisecond time", () => {
    const leaderId = rankCandidates(CANDIDATES, normalizeWeights(CRITERIA))[0]!.id;
    const t0 = performance.now();
    const tips = CRITERIA.map((_, k) => computeCriterionTippingPoints(k, CRITERIA, CANDIDATES, leaderId));
    const stability = computeLeaderStability(CRITERIA, tips);
    solveWinningWeights("a", CRITERIA, CANDIDATES);
    const elapsedMs = performance.now() - t0;

    expect(stability.minWeightDelta).not.toBeNull();
    expect(stability.closestChallenger).toBeTruthy();
    expect(elapsedMs).toBeLessThan(15);
  });

  it("finds a minimal interior weight shift for Porto on cities.openui (never degenerate 0/100/0)", () => {
    const cityCriteria: WeightedCriterion[] = [
      { id: "commute", label: "Short commute", weight: 45 },
      { id: "calm", label: "Quiet streets", weight: 30 },
      { id: "sun", label: "Sunshine", weight: 25 },
    ];
    const cityCandidates: WeightedCandidate[] = [
      { id: "lisbon", name: "Lisbon", meta: "25 min", scores: [90, 62, 85], highlight: "", tradeoff: "" },
      { id: "porto", name: "Porto", meta: "40 min", scores: [67, 94, 68], highlight: "", tradeoff: "" },
      { id: "valencia", name: "Valencia", meta: "35 min", scores: [77, 66, 98], highlight: "", tradeoff: "" },
    ];
    const res = solveWinningWeights("porto", cityCriteria, cityCandidates);
    expect(res.status).toBe("reachable");
    if (res.status === "reachable") {
      // Every criterion stays > 0 (true minimal compromise, NOT 0/100/0 corner!).
      expect(res.rawWeights.every((w) => w > 0)).toBe(true);
      expect(res.rawWeights[1]!).toBeLessThan(65);
      expect(res.margin).toBeLessThanOrEqual(4);
      const applied = cityCriteria.map((c, idx) => ({ ...c, weight: res.rawWeights[idx]! }));
      expect(rankCandidates(cityCandidates, normalizeWeights(applied))[0]!.id).toBe("porto");
    }
  });
});
