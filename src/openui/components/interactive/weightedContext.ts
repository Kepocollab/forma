import { createContext, useContext } from "react";
import type { ActionValue } from "../../types";
import type { MatrixLanguage } from "./matrixLabels";
import type { TippingPoint } from "./weightedSensitivity";

export interface WeightedCriterion {
  id: string;
  label: string;
  weight: number;
  isCustom?: boolean;
  /** Writes this criterion's weight back to its OpenUI `$state` variable. */
  setWeight?: (weight: number) => void;
}

export interface StoredCustomCriterion {
  id: string;
  label: string;
  weight: number;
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
  canEdit?: boolean;
  criterionLabels?: Readonly<Record<string, string>>;
  resolveCandidateScores?: (id: string, baseScores: readonly number[]) => number[];
  setCandidateScores?: (id: string, scores: number[]) => void;
  addCustomCriterion?: (label: string, weight: number) => void;
  removeCustomCriterion?: (id: string) => void;
  renameCriterion?: (id: string, label: string) => void;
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

const isValidScore = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

/** Parse persisted custom criteria (`weightedMatrix.customCriteria`) from OpenUI form state. */
export function parseCustomCriteria(value: unknown): StoredCustomCriterion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const rec = entry as Partial<StoredCustomCriterion>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const label = typeof rec.label === "string" ? rec.label.trim() : "";
    if (!id || !label) return [];
    const raw = typeof rec.weight === "number" && Number.isFinite(rec.weight) ? rec.weight : 50;
    return [{ id, label, weight: Math.max(0, Math.min(100, Math.round(raw))) }];
  });
}

/** Parse persisted per-candidate score overrides (`weightedMatrix.scoreOverrides`). */
export function parseScoreOverrides(value: unknown): Record<string, number[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number[]> = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!key || !Array.isArray(list)) continue;
    if (list.every(isValidScore)) out[key] = list.map((n) => Math.round(n));
  }
  return out;
}

/** Parse persisted criterion label renames (`weightedMatrix.criterionLabels`). */
export function parseCriterionLabels(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (key && typeof raw === "string" && raw.trim()) out[key] = raw.trim();
  }
  return out;
}

/** Resolve live scores for a candidate: override wins, then base score, defaulting newly added criteria to 50. */
export function resolveCandidateScores(
  baseScores: readonly number[],
  overrideScores: readonly number[] | undefined,
  criterionCount: number,
  fillMissing: boolean,
): number[] {
  if (criterionCount <= 0) return [];
  if (overrideScores && overrideScores.length > 0) {
    return Array.from({ length: criterionCount }, (_, i) => {
      const o = overrideScores[i];
      if (isValidScore(o)) return o;
      const b = baseScores[i];
      return isValidScore(b) ? b : 50;
    });
  }
  if (baseScores.length === criterionCount) return baseScores.slice();
  if (!fillMissing) return baseScores.slice();
  return Array.from({ length: criterionCount }, (_, i) => {
    const b = baseScores[i];
    return isValidScore(b) ? b : 50;
  });
}

/** Remove one criterion index from every stored score-override array. */
export function spliceScoreOverrides(
  prev: Record<string, number[]>,
  removeAt: number,
): Record<string, number[]> {
  let changed = false;
  const next: Record<string, number[]> = {};
  for (const [id, scores] of Object.entries(prev)) {
    if (scores.length > removeAt) {
      next[id] = scores.filter((_, i) => i !== removeAt);
      changed = true;
    } else {
      next[id] = scores;
    }
  }
  return changed ? next : prev;
}
