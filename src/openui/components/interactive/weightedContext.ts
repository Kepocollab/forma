import { createContext, useContext } from "react";
import type { ActionValue } from "../../types";

export interface WeightedCriterion {
  id: string;
  label: string;
  weight: number;
}

export interface WeightedCandidate {
  id: string;
  name: string;
  scores: number[];
}

export interface WeightedLeader {
  id: string;
  name: string;
  score: number;
}

export interface WeightedMatrixState {
  criteria: WeightedCriterion[];
  candidates: WeightedCandidate[];
  normalizedWeights: number[];
  leader: WeightedLeader | null;
  selected: string;
  select: (id: string, action?: ActionValue) => void;
  registerCriterion: (entry: WeightedCriterion) => void;
  removeCriterion: (id: string) => void;
  registerCandidate: (entry: WeightedCandidate) => void;
  removeCandidate: (id: string) => void;
}

/** Live registry shared by WeightedMatrix with its criteria and candidate rows. */
export const WeightedMatrixContext = createContext<WeightedMatrixState | null>(null);

export function useWeightedMatrix(): WeightedMatrixState | null {
  return useContext(WeightedMatrixContext);
}

/** Sum-normalized weights; equal shares when every weight is zero. */
export function normalizeWeights(criteria: WeightedCriterion[]): number[] {
  const count = criteria.length;
  if (count === 0) return [];
  const safe = criteria.map((criterion) =>
    Number.isFinite(criterion.weight) ? Math.max(0, criterion.weight) : 0,
  );
  const sum = safe.reduce((total, weight) => total + weight, 0);
  if (sum <= 0) return safe.map(() => 1 / count);
  return safe.map((weight) => weight / sum);
}

/** Weighted 0–100 score for one candidate against the normalized weights. */
export function weightedScore(scores: number[], weights: number[]): number {
  let total = 0;
  for (let index = 0; index < weights.length; index += 1) {
    const raw = scores[index] ?? 0;
    total += (Number.isFinite(raw) ? raw : 0) * (weights[index] ?? 0);
  }
  return Math.round(Math.min(100, Math.max(0, total)));
}

export function sameScores(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

/** Highest weighted candidate; the first registered candidate wins a tie. */
export function pickLeader(
  candidates: WeightedCandidate[],
  weights: number[],
): WeightedLeader | null {
  return candidates.reduce<WeightedLeader | null>((best, candidate) => {
    const score = weightedScore(candidate.scores, weights);
    return !best || score > best.score
      ? { id: candidate.id, name: candidate.name, score }
      : best;
  }, null);
}

/** Replace an entry by id in place; returns the same array when nothing changed. */
export function upsertEntry<T extends { id: string }>(
  list: T[],
  entry: T,
  equals: (a: T, b: T) => boolean,
): T[] {
  const index = list.findIndex((item) => item.id === entry.id);
  const current = list[index];
  if (index < 0) return [...list, entry];
  if (current && equals(current, entry)) return list;
  const next = list.slice();
  next[index] = entry;
  return next;
}
