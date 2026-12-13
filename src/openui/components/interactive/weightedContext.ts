import { createContext, useContext } from "react";
import type { ActionValue } from "../../types";
import type { MatrixLanguage } from "./matrixLabels";
import type { TippingPoint } from "./weightedSensitivity";

export interface WeightedCriterion {
  id: string;
  label: string;
  weight: number;
  /** Writes this criterion's weight back to its OpenUI `$state` variable. */
  setWeight?: (weight: number) => void;
}

export interface WeightedCandidate {
  id: string;
  name: string;
  meta: string;
  scores: number[];
  highlight: string;
  tradeoff: string;
  tag?: string;
  isCustom?: boolean;
}

export interface WeightedLeader {
  id: string;
  name: string;
  score: number;
}

export interface WeightedMatrixState {
  lang: MatrixLanguage;
  criterionCount: number;
  criteria: WeightedCriterion[];
  candidates: WeightedCandidate[];
  ranked: WeightedCandidate[];
  rankedIds: string[];
  customCandidates: WeightedCandidate[];
  normalizedWeights: number[];
  leader: WeightedLeader | null;
  selected: string;
  tippingByCriterion: readonly (readonly TippingPoint[])[];
  selectedDominated: boolean;
  hoveredCriterionIndex: number | null;
  setHoveredCriterionIndex: (index: number | null) => void;
  previewWeights: readonly number[] | null;
  previewRawWeights: readonly number[] | null;
  setPreviewRawWeights: (weights: readonly number[] | null) => void;
  select: (id: string, action?: ActionValue) => void;
  addCandidate: (candidate: WeightedCandidate) => void;
  updateCustomCandidate: (candidate: WeightedCandidate) => void;
  removeCustomCandidate: (id: string) => void;
  /** Push one weight per criterion into its registered `$state` setter. */
  applyPreset: (weights: number[]) => void;
  registerCriterion: (entry: WeightedCriterion) => void;
  removeCriterion: (id: string) => void;
  registerCandidate: (entry: WeightedCandidate) => void;
  removeCandidate: (id: string) => void;
}

/** Live registry shared by WeightedMatrix with its criteria, rows and spotlight. */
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

export function hasScores(scores: readonly number[], count: number): boolean {
  return count > 0 && scores.length === count && scores.every(value => Number.isFinite(value) && value >= 0 && value <= 100);
}

/** Weighted 0–100 score for one candidate against the normalized weights. */
export function weightedScore(scores: readonly number[], weights: readonly number[]): number {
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

/**
 * Candidates sorted by live weighted score descending. Equal scores keep the
 * original registration order, so the list never flickers on ties.
 */
export function rankCandidates(
  candidates: WeightedCandidate[],
  weights: number[],
): WeightedCandidate[] {
  return candidates
    .filter(candidate => hasScores(candidate.scores, weights.length))
    .map((candidate, order) => ({
      candidate,
      order,
      score: weightedScore(candidate.scores, weights),
    }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.candidate);
}

/** Highest weighted candidate; the first registered candidate wins a tie. */
export function pickLeader(
  candidates: WeightedCandidate[],
  weights: number[],
): WeightedLeader | null {
  const top = rankCandidates(candidates, weights)[0];
  if (!top) return null;
  return { id: top.id, name: top.name, score: weightedScore(top.scores, weights) };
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

/** Parse persisted custom matrix candidates from OpenUI form state. */
export function parseStoredCandidates(value: unknown): WeightedCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Partial<WeightedCandidate>;
    if (typeof record.id !== "string" || typeof record.name !== "string") return [];
    return [
      {
        id: record.id,
        name: record.name,
        meta: typeof record.meta === "string" ? record.meta : "",
        scores: Array.isArray(record.scores)
          ? record.scores.every((score) => Number.isFinite(score)) ? record.scores : []
          : [],
        highlight: typeof record.highlight === "string" ? record.highlight : "",
        tradeoff: typeof record.tradeoff === "string" ? record.tradeoff : "",
        tag: typeof record.tag === "string" ? record.tag : undefined,
        isCustom: true,
      },
    ];
  });
}
