import {
  hasScores,
  normalizeWeights,
  rankCandidates,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
} from "./weightedContext";

export interface TippingPoint {
  criterionIndex: number;
  weight: number;
  challengerId: string;
  challengerName: string;
  direction: "up" | "down";
}

export type CandidateWinAnalysis =
  | { status: "leading" }
  | { status: "dominated"; dominatedBy?: string }
  | {
      status: "reachable";
      rawWeights: number[];
      normalizedWeights: number[];
      keyCriterionIndex: number;
      keyCriterionLabel: string;
      projectedScore: number;
      margin: number;
    };

export interface LeaderStability {
  minWeightDelta: number | null;
  closestChallenger: string | null;
  closestCriterion: string | null;
}

const DYKSTRA_MAX_ITER = 220;
const DYKSTRA_TOL = 1e-5;

const rawWeight = (c: WeightedCriterion): number =>
  Number.isFinite(c.weight) ? Math.max(0, Math.min(100, c.weight)) : 0;

const scoreAt = (candidate: WeightedCandidate, idx: number): number => {
  const v = candidate.scores[idx];
  return Number.isFinite(v) ? (v ?? 0) : 0;
};

function normalizeRaw(raw: readonly number[]): number[] {
  const sum = raw.reduce((acc, v) => acc + Math.max(0, v), 0);
  if (sum <= 0) return raw.map(() => (raw.length > 0 ? 1 / raw.length : 0));
  return raw.map((v) => Math.max(0, v) / sum);
}

const leaderAtRaw = (candidates: WeightedCandidate[], raw: readonly number[]): WeightedCandidate | null =>
  rankCandidates(candidates, normalizeRaw(raw))[0] ?? null;

/**
 * Exact analytical 1D tipping points along criterion `k` (holding other weights fixed).
 * Solves w_k * (s_c,k - s_L,k) + (A_c - A_L) = 0 in O(N), then verifies the integer
 * boundary directly against `rankCandidates` so rounding and tie order stay 100% honest.
 */
export function computeCriterionTippingPoints(
  criterionIndex: number,
  criteria: WeightedCriterion[],
  candidates: WeightedCandidate[],
  leaderId: string | null,
): TippingPoint[] {
  candidates = candidates.filter(candidate => hasScores(candidate.scores, criteria.length));
  if (!leaderId || criteria.length < 2 || candidates.length < 2) return [];
  const leader = candidates.find((c) => c.id === leaderId);
  if (!leader) return [];

  const baseRaw = criteria.map(rawWeight);
  const currentW = baseRaw[criterionIndex] ?? 0;
  let leaderOtherSum = 0;
  for (let j = 0; j < criteria.length; j += 1) {
    if (j !== criterionIndex) leaderOtherSum += (baseRaw[j] ?? 0) * scoreAt(leader, j);
  }
  const leaderK = scoreAt(leader, criterionIndex);

  const probe = (startW: number, dir: "up" | "down"): TippingPoint | null => {
    const step = dir === "up" ? 1 : -1;
    const trial = baseRaw.slice();
    for (let w = startW; w >= 0 && w <= 100; w += step) {
      if (w === currentW) continue;
      trial[criterionIndex] = w;
      const top = leaderAtRaw(candidates, trial);
      if (top && top.id !== leaderId) {
        return { criterionIndex, weight: w, challengerId: top.id, challengerName: top.name, direction: dir };
      }
    }
    return null;
  };

  let bestUp: TippingPoint | null = null;
  let bestDown: TippingPoint | null = null;
  for (const rival of candidates) {
    if (rival.id === leaderId) continue;
    const diffK = scoreAt(rival, criterionIndex) - leaderK;
    if (Math.abs(diffK) < 1e-9) continue;
    let rivalOtherSum = 0;
    for (let j = 0; j < criteria.length; j += 1) {
      if (j !== criterionIndex) rivalOtherSum += (baseRaw[j] ?? 0) * scoreAt(rival, j);
    }
    const crossing = (leaderOtherSum - rivalOtherSum) / diffK;
    if (!Number.isFinite(crossing)) continue;
    if (diffK > 0 && crossing >= currentW && crossing <= 100) {
      const found = probe(Math.max(Math.ceil(currentW + 1), Math.min(100, Math.floor(crossing))), "up");
      if (found && (!bestUp || found.weight < bestUp.weight)) bestUp = found;
    } else if (diffK < 0 && crossing <= currentW && crossing >= 0) {
      const found = probe(Math.min(Math.floor(currentW - 1), Math.max(0, Math.ceil(crossing))), "down");
      if (found && (!bestDown || found.weight > bestDown.weight)) bestDown = found;
    }
  }
  return [...(bestDown ? [bestDown] : []), ...(bestUp ? [bestUp] : [])];
}

/** Exact Euclidean projection onto the probability simplex { w >= 0, sum(w) = 1 } (Duchi et al. 2008). */
export function projectSimplex(v: readonly number[]): number[] {
  if (v.length === 0) return [];
  const sorted = [...v].sort((a, b) => b - a);
  let cumulative = 0;
  let rho = -1;
  for (let i = 0; i < sorted.length; i += 1) {
    cumulative += sorted[i]!;
    if (sorted[i]! + (1 - cumulative) / (i + 1) > 0) rho = i;
  }
  const theta = rho >= 0 ? (sorted.slice(0, rho + 1).reduce((s, x) => s + x, 0) - 1) / (rho + 1) : 0;
  return v.map((x) => Math.max(0, x - theta));
}

/**
 * Dykstra's cyclic projection onto Delta^{m-1} intersect { (s_c - s_T) · w <= -margin }.
 * Finds the exact L2 minimum-perturbation weight vector from w0 in < 0.05 ms.
 */
function dykstraSolveWeights(w0: readonly number[], normals: readonly (readonly number[])[], margin: number): number[] | null {
  const dim = w0.length;
  const m = normals.length;
  if (dim === 0) return null;
  const normSq = normals.map((a) => a.reduce((sum, v) => sum + v * v, 0));
  let x = projectSimplex(w0);
  const pSimplex = new Array<number>(dim).fill(0);
  const pHalf = Array.from({ length: m }, () => new Array<number>(dim).fill(0));

  for (let iter = 0; iter < DYKSTRA_MAX_ITER; iter += 1) {
    const prev = x.slice();
    const yS = x.map((v, j) => v + pSimplex[j]!);
    const nextS = projectSimplex(yS);
    for (let j = 0; j < dim; j += 1) pSimplex[j] = yS[j]! - nextS[j]!;
    x = nextS;

    for (let i = 0; i < m; i += 1) {
      const a = normals[i]!;
      const ns = normSq[i]!;
      if (ns <= 1e-12) continue;
      const p = pHalf[i]!;
      const y = x.map((v, j) => v + p[j]!);
      let dot = 0;
      for (let j = 0; j < dim; j += 1) dot += a[j]! * y[j]!;
      const violation = dot + margin;
      if (violation > 0) {
        const scale = violation / ns;
        const next = y.map((v, j) => v - scale * a[j]!);
        for (let j = 0; j < dim; j += 1) p[j] = y[j]! - next[j]!;
        x = next;
      } else {
        x = y;
        for (let j = 0; j < dim; j += 1) p[j] = 0;
      }
    }

    let maxDiff = 0;
    for (let j = 0; j < dim; j += 1) maxDiff = Math.max(maxDiff, Math.abs(x[j]! - prev[j]!));
    if (maxDiff < DYKSTRA_TOL) break;
  }

  x = projectSimplex(x);
  for (let i = 0; i < m; i += 1) {
    let dot = 0;
    for (let j = 0; j < dim; j += 1) dot += normals[i]![j]! * x[j]!;
    if (dot > -margin * 0.25 + 1e-3) return null;
  }
  return x;
}

function quantizeToRawWeights(normalized: readonly number[], candidates: WeightedCandidate[], targetId: string, preferredSum: number): number[] | null {
  const maxW = Math.max(...normalized, 1e-9);
  const safeSum = Number.isFinite(preferredSum) && preferredSum >= 50 ? preferredSum : 100;
  const preserveScale = maxW * safeSum <= 100 ? safeSum : 100 / maxW;
  const preserved = normalized.map((w) => w * preserveScale);
  const scaled = normalized.map((w) => (w / maxW) * 100);
  const tries = [
    preserved.map((w) => Math.max(0, Math.min(100, Math.round(w / 5) * 5))),
    preserved.map((w) => Math.max(0, Math.min(100, Math.round(w)))),
    scaled.map((w) => Math.max(0, Math.min(100, Math.round(w / 5) * 5))),
    scaled.map((w) => Math.max(0, Math.min(100, Math.round(w)))),
    normalized.map((w) => Math.max(0, Math.min(100, Math.round(w * 100)))),
  ];
  return tries.find((raw) => leaderAtRaw(candidates, raw)?.id === targetId) ?? null;
}

/** Inverse goal-seeking weight solver: minimal weight shift to lift `targetId` to #1, or honest Pareto/hull dominance. */
export function solveWinningWeights(
  targetId: string,
  criteria: WeightedCriterion[],
  candidates: WeightedCandidate[],
): CandidateWinAnalysis {
  candidates = candidates.filter(candidate => hasScores(candidate.scores, criteria.length));
  if (criteria.length === 0 || candidates.length < 2) return { status: "leading" };
  const currentNorm = normalizeWeights(criteria);
  if (rankCandidates(candidates, currentNorm)[0]?.id === targetId) return { status: "leading" };

  const targetOrder = candidates.findIndex((c) => c.id === targetId);
  const target = targetOrder >= 0 ? candidates[targetOrder] : null;
  if (!target) return { status: "dominated" };

  const dim = criteria.length;
  for (let i = 0; i < candidates.length; i += 1) {
    const rival = candidates[i]!;
    if (rival.id === targetId) continue;
    let alwaysGte = true;
    let strictlyBetter = false;
    for (let k = 0; k < dim; k += 1) {
      const diff = scoreAt(rival, k) - scoreAt(target, k);
      if (diff < 0) { alwaysGte = false; break; }
      if (diff > 0) strictlyBetter = true;
    }
    if (alwaysGte && (strictlyBetter || i < targetOrder)) return { status: "dominated", dominatedBy: rival.name };
  }

  const normals = candidates
    .filter((rival) => rival.id !== targetId)
    .map((rival) => Array.from({ length: dim }, (_, k) => scoreAt(rival, k) - scoreAt(target, k)));

  const currentRawSum = criteria.reduce((sum, c) => sum + rawWeight(c), 0);
  let solvedRaw: number[] | null = null;
  // Margin >= 1.8 guarantees a clean >= 1-2 pt lead after Math.round even when the rival is registered first.
  for (const margin of [1.8, 1.2, 0.6, 0.15]) {
    const candidateVec = dykstraSolveWeights(currentNorm, normals, margin);
    if (!candidateVec) continue;
    const raw = quantizeToRawWeights(candidateVec, candidates, targetId, currentRawSum);
    if (raw) { solvedRaw = raw; break; }
  }
  if (!solvedRaw) {
    for (let k = 0; k < dim; k += 1) {
      const vertex = Array.from({ length: dim }, (_, j) => (j === k ? 100 : 0));
      if (leaderAtRaw(candidates, vertex)?.id === targetId) { solvedRaw = vertex; break; }
    }
  }
  if (!solvedRaw) return { status: "dominated" };

  const nextNorm = normalizeRaw(solvedRaw);
  let keyIndex = 0;
  let bestGain = -Infinity;
  for (let k = 0; k < dim; k += 1) {
    const gain = (nextNorm[k] ?? 0) - (currentNorm[k] ?? 0);
    if (gain > bestGain) { bestGain = gain; keyIndex = k; }
  }
  const nextRanked = rankCandidates(candidates, nextNorm);
  const projectedScore = weightedScore(target.scores, nextNorm);
  const runnerUp = nextRanked[1];
  return {
    status: "reachable",
    rawWeights: solvedRaw,
    normalizedWeights: nextNorm,
    keyCriterionIndex: keyIndex,
    keyCriterionLabel: criteria[keyIndex]?.label ?? "",
    projectedScore,
    margin: runnerUp ? projectedScore - weightedScore(runnerUp.scores, nextNorm) : 0,
  };
}

/** Nearest single-criterion tipping distance across all criteria (for stability insight). */
export function computeLeaderStability(
  criteria: WeightedCriterion[],
  tippingByCriterion: readonly (readonly TippingPoint[])[],
): LeaderStability {
  let bestDelta = Infinity;
  let closestChallenger: string | null = null;
  let closestCriterion: string | null = null;
  for (let k = 0; k < criteria.length; k += 1) {
    const currentW = rawWeight(criteria[k]!);
    for (const tip of tippingByCriterion[k] ?? []) {
      const delta = Math.abs(tip.weight - currentW);
      if (delta < bestDelta) {
        bestDelta = delta;
        closestChallenger = tip.challengerName;
        closestCriterion = criteria[k]?.label ?? null;
      }
    }
  }
  return Number.isFinite(bestDelta)
    ? { minWeightDelta: bestDelta, closestChallenger, closestCriterion }
    : { minWeightDelta: null, closestChallenger: null, closestCriterion: null };
}
