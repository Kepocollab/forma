import { describe, expect, it } from "vitest";
import { matrixLabels } from "./matrixLabels";
import {
  buildTipping,
  computeGridTippingPoints,
  contributionParts,
  currentShares,
  displayedSharePercent,
  headlineKind,
  rankingRobustness,
  tiedIds,
  whyBreakdown,
} from "./matrixTipping";
import type { TippingPoint } from "./weightedSensitivity";
import {
  normalizeWeights,
  rankCandidates,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
} from "./weightedContext";

const criterion = (id: string, label: string, weight: number): WeightedCriterion => ({ id, label, weight });
const candidate = (id: string, name: string, scores: number[]): WeightedCandidate => ({
  id, name, scores, meta: "", highlight: "", tradeoff: "",
});

/** Concept 10 fixture: four criteria, three options, #1 leads #2 by 4 points. */
const CRITERIA: WeightedCriterion[] = [
  criterion("impact", "Impact", 35),
  criterion("speed", "Speed", 25),
  criterion("cost", "Cost", 20),
  criterion("clarity", "Clarity", 20),
];
const CANDIDATES: WeightedCandidate[] = [
  candidate("onboarding", "Redesign onboarding", [92, 70, 80, 85]),
  candidate("mobile", "Ship the mobile app", [75, 95, 65, 78]),
  candidate("hosting", "Cut hosting costs", [72, 60, 98, 94]),
];

const weightsOf = (list: WeightedCriterion[]) => normalizeWeights(list);
const leaderIdOf = (criteria: WeightedCriterion[], candidates: WeightedCandidate[]) =>
  rankCandidates(candidates, weightsOf(criteria))[0]?.id ?? null;
const withRaw = (criteria: WeightedCriterion[], index: number, raw: number): WeightedCriterion[] =>
  criteria.map((entry, i) => (i === index ? { ...entry, weight: raw } : entry));

function tipsOf(criteria: WeightedCriterion[], candidates: WeightedCandidate[]) {
  const leaderId = leaderIdOf(criteria, candidates);
  return criteria.map((_, index) => computeGridTippingPoints(index, criteria, candidates, leaderId));
}

describe("matrix tipping points in displayed share", () => {
  it("converts a raw tipping weight into the displayed normalized share", () => {
    // 42 / (42 + 35 + 20 + 20) = 35.9% -> "36%", never the raw 42.
    expect(displayedSharePercent(42, CRITERIA, 1)).toBe(36);
    expect(displayedSharePercent(0, CRITERIA, 1)).toBe(0);
    expect(currentShares(CRITERIA)).toEqual([35, 25, 20, 20]);
    // Every raw weight at zero: the displayed shares are equal, never NaN.
    const zeroed = CRITERIA.map((entry) => ({ ...entry, weight: 0 }));
    expect(currentShares(zeroed)).toEqual([25, 25, 25, 25]);
    expect(displayedSharePercent(0, zeroed, 0)).toBe(25);
    expect(displayedSharePercent(5, zeroed, 0)).toBe(100);
  });

  it("labels the nearest tip and lands it exactly on the first slider step that flips", () => {
    const tips = tipsOf(CRITERIA, CANDIDATES);
    const snapshot = buildTipping(CRITERIA, tips);
    const tip = snapshot.nearestTip;
    expect(tip).not.toBeNull();
    if (!tip) return;
    // Speed is the fragility: 40% displayed share against 25% today.
    expect(tip.criterionIndex).toBe(1);
    expect(tip.direction).toBe("up");
    expect(tip.rawWeight).toBe(50);
    expect(tip.share).toBe(40);
    expect(tip.currentShare).toBe(25);
    expect(tip.challengerName).toBe("Ship the mobile app");

    const displaysAt = (raw: number) => displayedSharePercent(raw, CRITERIA, tip.criterionIndex);
    let firstStep = -1;
    for (let raw = 30; raw <= 100; raw += 5) {
      if (displaysAt(raw) >= tip.share) { firstStep = raw; break; }
    }
    expect(firstStep).toBe(tip.rawWeight);
    expect(displaysAt(firstStep - 5)).toBeLessThan(tip.share);

    const leaderAt = (raw: number) =>
      rankCandidates(CANDIDATES, weightsOf(withRaw(CRITERIA, tip.criterionIndex, raw)))[0]?.id;
    // The displayed threshold is honest: that first step really changes #1...
    expect(leaderAt(firstStep)).toBe(tip.challengerId);
    const challenger = CANDIDATES.find((entry) => entry.id === tip.challengerId)!;
    expect(weightedScore(challenger.scores, weightsOf(withRaw(CRITERIA, tip.criterionIndex, firstStep))))
      .toBeGreaterThan(weightedScore(CANDIDATES[0]!.scores, weightsOf(withRaw(CRITERIA, tip.criterionIndex, firstStep))));
    // ...and the step just below it still keeps the leader.
    expect(leaderAt(firstStep - 5)).toBe("onboarding");
  });

  it("marks the globally nearest tip and breaks ties on the lowest criterion index", () => {
    const snapshot = buildTipping(CRITERIA, tipsOf(CRITERIA, CANDIDATES));
    expect(snapshot.nearestCriterionIndex).toBe(1);
    expect(snapshot.nearest[0]).toMatchObject({ direction: "down", share: 13, distance: 22 });
    expect(snapshot.nearest[1]?.distance).toBe(15);
    expect(snapshot.nearest.map((tip) => tip?.distance ?? null)).toEqual([22, 15, 18, 27]);

    const pair = [criterion("a", "A", 50), criterion("b", "B", 50)];
    const tie: TippingPoint[][] = [
      [{ criterionIndex: 0, weight: 90, challengerId: "x", challengerName: "X", direction: "up" }],
      [{ criterionIndex: 1, weight: 90, challengerId: "x", challengerName: "X", direction: "up" }],
    ];
    const tied = buildTipping(pair, tie);
    expect(tied.nearestTip?.distance).toBe(14);
    expect(tied.nearestCriterionIndex).toBe(0);
  });

  it("feeds the robustness headline: margin, tie and the no-flip verdict", () => {
    const ranked = rankCandidates(CANDIDATES, weightsOf(CRITERIA));
    const robustness = rankingRobustness(ranked, weightsOf(CRITERIA));
    expect(robustness).toMatchObject({ leaderName: "Redesign onboarding", leaderScore: 83, runnerUpScore: 79, margin: 4, tied: false });

    const tip = buildTipping(CRITERIA, tipsOf(CRITERIA, CANDIDATES)).nearestTip!;
    expect(matrixLabels.en.leaderBy(robustness!.leaderName, robustness!.margin)).toBe("Redesign onboarding leads by 4 points.");
    const holdsEn = matrixLabels.en.holdsWhile("Speed", tip.direction, tip.share, tip.currentShare);
    expect(holdsEn.map((part) => part.text).join("")).toBe("Stays #1 while Speed stays under 40% (currently 25%).");
    // The criterion and its threshold carry the ink, nothing else.
    expect(holdsEn.filter((part) => part.tone === "ink").map((part) => part.text)).toEqual(["Speed", "40%"]);
    expect(matrixLabels.fr.holdsWhile("Speed", tip.direction, tip.share, tip.currentShare).map((part) => part.text).join(""))
      .toBe("En tête tant que Speed reste sous 40\u202f% (actuellement 25\u202f%).");

    // A laptop matrix whose leader dominates every single criterion: no tip anywhere.
    const laptops: WeightedCriterion[] = [
      criterion("battery", "Battery", 45), criterion("value", "Value", 30), criterion("portability", "Portability", 25),
    ];
    const laptopOptions = [
      candidate("air", "MacBook Air 14", [96, 92, 86]),
      candidate("x1", "ThinkPad X1 Carbon", [84, 78, 95]),
      candidate("framework", "Framework 13", [80, 88, 82]),
    ];
    const laptopTips = buildTipping(laptops, tipsOf(laptops, laptopOptions));
    expect(laptopTips.nearestTip).toBeNull();
    expect(matrixLabels.en.noSingleFlip).toBe("No single weight change can flip this ranking.");

    // Two identical scores: nothing can flip, the headline has to break the tie.
    const twins = [candidate("one", "One", [90, 70]), candidate("two", "Two", [90, 70])];
    const twinCriteria = [criterion("a", "A", 50), criterion("b", "B", 50)];
    const twinsRobustness = rankingRobustness(rankCandidates(twins, weightsOf(twinCriteria)), weightsOf(twinCriteria));
    expect(twinsRobustness).toMatchObject({ tied: true, margin: 0, leaderScore: 80 });
    expect(matrixLabels.en.tiedAt(80).map((part) => part.text).join("")).toBe("Tied at 80 — move a weight to break it.");
    expect(matrixLabels.en.tiedAt(80).find((part) => part.tone === "ink")?.text).toBe("80");
    expect(matrixLabels.en.tiedBetween("Valencia", "Porto", 79)).toBe("Valencia and Porto are tied at 79.");
    expect(matrixLabels.fr.tiedBetween("Valencia", "Porto", 79)).toBe("Valencia et Porto sont à égalité à 79.");
    expect(buildTipping(twinCriteria, tipsOf(twinCriteria, twins)).nearestTip).toBeNull();

    // Which sentence the matrix prints, including the one-criterion and no-tip states.
    expect(headlineKind({ criterionCount: 4, rankedCount: 3, tied: false, hasTip: true })).toBe("holds");
    expect(headlineKind({ criterionCount: 3, rankedCount: 3, tied: false, hasTip: false })).toBe("stable");
    expect(headlineKind({ criterionCount: 3, rankedCount: 2, tied: true, hasTip: false })).toBe("tied");
    expect(headlineKind({ criterionCount: 1, rankedCount: 2, tied: false, hasTip: false })).toBe("sole");
    expect(headlineKind({ criterionCount: 3, rankedCount: 1, tied: false, hasTip: false })).toBe("none");
  });

  it("only reports reachable slider steps that really flip the rounded ranking", () => {
    const grid = tipsOf(CRITERIA, CANDIDATES).flat();
    expect(grid.length).toBeGreaterThan(0);
    const leaderAt = (index: number, raw: number) =>
      rankCandidates(CANDIDATES, weightsOf(withRaw(CRITERIA, index, raw)))[0]?.id;
    for (const point of grid) {
      expect(point.weight % 5).toBe(0);
      expect(leaderAt(point.criterionIndex, point.weight)).toBe(point.challengerId);
      const previous = point.weight + (point.direction === "up" ? -5 : 5);
      if (previous !== CRITERIA[point.criterionIndex]?.weight) {
        expect(leaderAt(point.criterionIndex, previous)).toBe("onboarding");
      }
    }
    expect(computeGridTippingPoints(0, [CRITERIA[0]!], CANDIDATES, "onboarding")).toEqual([]);
    expect(computeGridTippingPoints(0, CRITERIA, CANDIDATES, null)).toEqual([]);
    expect(computeGridTippingPoints(0, CRITERIA, CANDIDATES.slice(0, 1), "onboarding")).toEqual([]);
  });

  it("handles a single criterion, two options, unranked rows, six options and custom additions", () => {
    // 1 criterion: no tipping geometry at all, and the sole-criterion headline.
    const sole = [criterion("impact", "Impact", 40)];
    const soleSnapshot = buildTipping(sole, [[]]);
    expect(soleSnapshot.nearestTip).toBeNull();
    expect(soleSnapshot.byCriterion).toHaveLength(0);
    expect(whyBreakdown(CANDIDATES[0]!, CANDIDATES[1]!, sole, [1])).toBeNull();
    expect(matrixLabels.en.oneCriterion("Impact")).toBe("One criterion: ranked by Impact");

    // 2 options: every why row exists and the rows add up to the exact margin.
    const why = whyBreakdown(CANDIDATES[0]!, CANDIDATES[1]!, CRITERIA, weightsOf(CRITERIA));
    expect(why?.rows).toHaveLength(4);
    expect(why?.net).toBe(4.1);
    expect(why?.rows.map((row) => row.value)).toEqual([5.9, -6.3, 3, 1.4]);
    // Each row is rounded for display; the net stays the exact #1 − #2 margin.
    expect(Math.abs(why!.rows.reduce((sum, row) => sum + row.value, 0) - why!.net)).toBeLessThanOrEqual(0.1);

    // A candidate with missing scores never ranks, contributes or tips.
    const partial = { ...candidate("partial", "Unscored", [90]), meta: "" };
    const rankedWithPartial = rankCandidates([...CANDIDATES, partial], weightsOf(CRITERIA));
    expect(rankedWithPartial.map((entry) => entry.id)).toEqual(["onboarding", "mobile", "hosting"]);
    expect(contributionParts(CANDIDATES[0]!.scores, weightsOf(CRITERIA))).toHaveLength(4);
    const partialTips = buildTipping(CRITERIA, tipsOf(CRITERIA, [...CANDIDATES, partial]));
    expect(partialTips.nearestTip?.challengerName).toBe("Ship the mobile app");

    // Rounded-score twins carry the "tied" flag; a real margin never does.
    expect([...tiedIds(rankCandidates(CANDIDATES, weightsOf(CRITERIA)), weightsOf(CRITERIA))].sort())
      .toEqual(["hosting", "mobile"]);
    const twins = [candidate("one", "One", [90, 70]), candidate("two", "Two", [90, 70])];
    const twinCriteria = [criterion("a", "A", 50), criterion("b", "B", 50)];
    expect([...tiedIds(twins, weightsOf(twinCriteria))].sort()).toEqual(["one", "two"]);
    const spread = [criterion("a", "A", 80), criterion("b", "B", 10), criterion("c", "C", 10), criterion("d", "D", 0)];
    expect(tiedIds(rankCandidates(CANDIDATES, weightsOf(spread)), weightsOf(spread)).size).toBe(0);

    // A custom option becomes the named challenger the moment its score shifts the tip.
    const custom = candidate("custom-1", "Zenbook S 14", [70, 100, 68, 76]);
    const customSnapshot = buildTipping(CRITERIA, tipsOf(CRITERIA, [...CANDIDATES, custom]));
    expect(customSnapshot.nearestTip).toMatchObject({
      criterionIndex: 1, direction: "up", rawWeight: 45, share: 38, challengerName: "Zenbook S 14",
    });
    expect(customSnapshot.nearestTip!.distance).toBe(13);
  });

  it("keeps contribution parts summing to the displayed score", () => {
    const weights = weightsOf(CRITERIA);
    const ranked = rankCandidates(CANDIDATES, weights);
    const parts = contributionParts(ranked[0]!.scores, weights);
    expect(weightedScore(ranked[0]!.scores, weights)).toBe(83);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBeCloseTo(82.7, 6);
    expect(weightedScore(ranked[1]!.scores, weights)).toBe(79);
    // Every bar owns exactly one segment per criterion.
    expect(parts.length).toBe(CRITERIA.length);
    expect(contributionParts([120, -5, 60, 80], weights).every((part) => part >= 0 && part <= 100)).toBe(true);
  });
});
