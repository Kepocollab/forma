import { createContext, useContext } from "react";
import type { TippingPoint } from "./weightedSensitivity";
import {
  hasScores,
  normalizeWeights,
  rankCandidates,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
} from "./weightedContext";

/** One tipping point expressed in the displayed normalized share, never the raw slider value. */
export interface CriterionTip {
  criterionIndex: number;
  direction: "up" | "down";
  /** Raw 0–100 slider value where the ranking flips, other raw weights fixed. */
  rawWeight: number;
  /** Displayed share (rounded percent) of that raw value: w / (w + sumOfOtherRaw). */
  share: number;
  /** Displayed share of the criterion right now. */
  currentShare: number;
  /** Distance in displayed share points to the current share. */
  distance: number;
  challengerId: string;
  challengerName: string;
}

export interface TippingSnapshot {
  byCriterion: readonly (readonly CriterionTip[])[];
  /** Closest tip of each criterion, drawn under its track. */
  nearest: readonly (CriterionTip | null)[];
  /** Criterion whose closest tip is the closest overall (`-1` when none). */
  nearestCriterionIndex: number;
  nearestTip: CriterionTip | null;
}

const EMPTY_TIPPING: TippingSnapshot = {
  byCriterion: [],
  nearest: [],
  nearestCriterionIndex: -1,
  nearestTip: null,
};

/** Shared, memoized snapshot: one computation for the headline, every track and the panel. */
export const MatrixTippingContext = createContext<TippingSnapshot>(EMPTY_TIPPING);

export function useMatrixTipping(): TippingSnapshot {
  return useContext(MatrixTippingContext);
}

const rawWeight = (criterion: WeightedCriterion | undefined): number => {
  const value = criterion?.weight;
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
};

/** Rounded displayed share of one raw weight while every other raw weight stays fixed. */
export function displayedSharePercent(
  rawWeightValue: number,
  criteria: readonly WeightedCriterion[],
  index: number,
): number {
  const weight = Number.isFinite(rawWeightValue) ? Math.max(0, rawWeightValue) : 0;
  let others = 0;
  for (let i = 0; i < criteria.length; i += 1) if (i !== index) others += rawWeight(criteria[i]);
  const total = weight + others;
  if (total <= 0) return criteria.length > 0 ? Math.round(100 / criteria.length) : 0;
  return Math.round((weight / total) * 100);
}

/**
 * Tipping points reachable on the real slider grid (steps of `step`), scanning
 * outward from the current weight. The displayed ranking compares
 * `weightedScore`, which rounds to integer points, so a step can flip earlier
 * or later than the unrounded crossing: scanning the grid is the only honest
 * answer to "where can I move this slider to change #1?".
 */
export function computeGridTippingPoints(
  criterionIndex: number,
  criteria: WeightedCriterion[],
  candidates: WeightedCandidate[],
  leaderId: string | null,
  step = 5,
): TippingPoint[] {
  candidates = candidates.filter(candidate => hasScores(candidate.scores, criteria.length));
  if (!leaderId || criteria.length < 2 || candidates.length < 2) return [];
  const criterion = criteria[criterionIndex];
  if (!criterion) return [];
  const safeStep = Number.isFinite(step) && step >= 1 ? Math.floor(step) : 5;
  const current = rawWeight(criterion);
  const topAt = (raw: number): WeightedCandidate | null => {
    const trial = criteria.map((entry, index) => (index === criterionIndex ? { ...entry, weight: raw } : entry));
    return rankCandidates(candidates, normalizeWeights(trial))[0] ?? null;
  };
  const scan = (direction: "up" | "down"): TippingPoint | null => {
    const start = direction === "up"
      ? Math.floor(current / safeStep) * safeStep + safeStep
      : Math.ceil(current / safeStep) * safeStep - safeStep;
    const delta = direction === "up" ? safeStep : -safeStep;
    for (let raw = start; raw >= 0 && raw <= 100; raw += delta) {
      if (raw === current) continue;
      const top = topAt(raw);
      if (top && top.id !== leaderId) {
        return { criterionIndex, weight: raw, challengerId: top.id, challengerName: top.name, direction };
      }
    }
    return null;
  };
  const down = scan("down");
  const up = scan("up");
  return [...(down ? [down] : []), ...(up ? [up] : [])];
}

/** Displayed shares of the current weights, identical to the readout under every slider. */
export function currentShares(criteria: readonly WeightedCriterion[]): number[] {
  return normalizeWeights(criteria as WeightedCriterion[]).map((share) => Math.round(share * 100));
}

/** Convert every raw tipping point of every criterion into its displayed share. */
export function buildTipping(
  criteria: WeightedCriterion[],
  byCriterion: readonly (readonly TippingPoint[])[],
): TippingSnapshot {
  if (criteria.length < 2) return EMPTY_TIPPING;
  const shares = currentShares(criteria);
  const by: CriterionTip[][] = [];
  const nearest: (CriterionTip | null)[] = [];
  let nearestTip: CriterionTip | null = null;
  let nearestCriterionIndex = -1;

  for (let index = 0; index < criteria.length; index += 1) {
    const currentShare = shares[index] ?? 0;
    const tips: CriterionTip[] = (byCriterion[index] ?? []).map((tip) => {
      const share = displayedSharePercent(tip.weight, criteria, index);
      return {
        criterionIndex: index,
        direction: tip.direction,
        rawWeight: tip.weight,
        share,
        currentShare,
        distance: Math.abs(share - currentShare),
        challengerId: tip.challengerId,
        challengerName: tip.challengerName,
      };
    });
    by.push(tips);
    let best: CriterionTip | null = null;
    for (const tip of tips) if (!best || tip.distance < best.distance) best = tip;
    nearest.push(best);
    // Strict `<` keeps the lowest criterion index on a tie.
    if (best && (nearestTip === null || best.distance < nearestTip.distance)) {
      nearestTip = best;
      nearestCriterionIndex = index;
    }
  }
  return { byCriterion: by, nearest, nearestCriterionIndex, nearestTip };
}

export interface RankingRobustness {
  leaderName: string;
  leaderScore: number;
  runnerUpScore: number | null;
  /** Leader score minus #2 score, both rounded exactly like the displayed scores. */
  margin: number;
  tied: boolean;
}

export function rankingRobustness(
  ranked: readonly WeightedCandidate[],
  weights: readonly number[],
): RankingRobustness | null {
  const leader = ranked[0];
  if (!leader) return null;
  const runnerUp = ranked[1] ?? null;
  const leaderScore = weightedScore(leader.scores, weights);
  const runnerUpScore = runnerUp ? weightedScore(runnerUp.scores, weights) : null;
  return {
    leaderName: leader.name,
    leaderScore,
    runnerUpScore,
    margin: runnerUpScore === null ? 0 : leaderScore - runnerUpScore,
    tied: runnerUpScore !== null && runnerUpScore === leaderScore,
  };
}

/** One candidate's per-criterion contribution, in score points out of 100. */
export function contributionParts(
  scores: readonly number[],
  weights: readonly number[],
): number[] {
  return weights.map((share, index) => {
    const score = scores[index];
    const safe = typeof score === "number" && Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0;
    return safe * share;
  });
}

/**
 * Rows whose rounded score equals a direct neighbour's: the list must say
 * "tied" instead of inventing a #2/#3 order the reader cannot see.
 */
export function tiedIds(
  ranked: readonly WeightedCandidate[],
  weights: readonly number[],
): Set<string> {
  const scores = ranked.map((candidate) => weightedScore(candidate.scores, weights));
  const tied = new Set<string>();
  for (let index = 1; index < scores.length; index += 1) {
    if (scores[index] !== scores[index - 1]) continue;
    tied.add(ranked[index]!.id);
    tied.add(ranked[index - 1]!.id);
  }
  return tied;
}

export interface WhyRow {
  criterionIndex: number;
  label: string;
  /** Signed lead of #1 over #2 on this criterion: (s1 − s2) × share, in points. */
  value: number;
}

export interface WhyBreakdown {
  rows: WhyRow[];
  /** Sum of every criterion lead, i.e. the exact #1 − #2 margin. */
  net: number;
  /** Largest absolute lead, used to scale both bar lanes. */
  maxAbs: number;
}

export type HeadlineKind = "none" | "sole" | "tied" | "holds" | "stable";

/** Which robustness sentence the matrix can honestly print right now. */
export function headlineKind(input: {
  criterionCount: number;
  rankedCount: number;
  tied: boolean;
  hasTip: boolean;
}): HeadlineKind {
  if (input.rankedCount < 2) return "none";
  if (input.criterionCount === 1) return "sole";
  if (input.tied) return "tied";
  return input.hasTip ? "holds" : "stable";
}

const round1 = (value: number): number => {
  // Match Intl one-decimal display (half away from zero), so rows and net add up.
  const rounded = Number(value.toFixed(1));
  return Object.is(rounded, -0) ? 0 : rounded;
};

export function whyBreakdown(
  leader: WeightedCandidate | null,
  runnerUp: WeightedCandidate | null,
  criteria: readonly WeightedCriterion[],
  weights: readonly number[],
): WhyBreakdown | null {
  if (!leader || !runnerUp || criteria.length < 2) return null;
  const exact = criteria.map(
    (_, index) => ((leader.scores[index] ?? 0) - (runnerUp.scores[index] ?? 0)) * (weights[index] ?? 0),
  );
  const rows = exact.map((value, index) => ({
    criterionIndex: index,
    label: criteria[index]?.label ?? "",
    value: round1(value),
  }));
  const net = round1(exact.reduce((sum, value) => sum + value, 0));
  const maxAbs = Math.max(0.1, Math.abs(net), ...exact.map((value) => Math.abs(value)));
  return { rows, net, maxAbs };
}
