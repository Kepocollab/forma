import { clamp } from "../../format";

export type FormaRangeMarkKind = "origin" | "target" | "tipping";

export interface FormaRangeMark {
  value: number;
  kind: FormaRangeMarkKind;
  label?: string;
}

export interface NormalizedRangeMark {
  ratio: number;
  value: number;
  kind: FormaRangeMarkKind;
  label?: string;
}

const DETENT_WINDOW = 0.012;
const SHIFT_PRECISION_SCALE = 0.2;

/** Convert domain marks into clamped 0..1 rail ratios, dropping out-of-range or duplicate entries. */
export function normalizeRangeMarks(
  min: number,
  max: number,
  marks?: readonly FormaRangeMark[],
  defaultValue?: number,
  currentValue?: number,
  step = 1,
  showOriginMark = true,
): NormalizedRangeMark[] {
  if (max <= min) return [];
  const span = max - min;
  const out: NormalizedRangeMark[] = [];

  const hasExplicitMarks = Boolean(marks && marks.length > 0);
  if (
    showOriginMark &&
    !hasExplicitMarks &&
    typeof defaultValue === "number" &&
    Number.isFinite(defaultValue) &&
    defaultValue >= min &&
    defaultValue <= max &&
    (currentValue === undefined || Math.abs(currentValue - defaultValue) >= Math.max(step * 0.45, 1e-6))
  ) {
    out.push({ ratio: clamp((defaultValue - min) / span, 0, 1), value: defaultValue, kind: "origin" });
  }

  if (!marks || marks.length === 0) return out;
  for (const mark of marks) {
    if (!Number.isFinite(mark.value) || mark.value < min || mark.value > max) continue;
    const ratio = clamp((mark.value - min) / span, 0, 1);
    const duplicate = out.some((existing) => existing.kind === mark.kind && Math.abs(existing.ratio - ratio) < 0.015);
    if (!duplicate) out.push({ ratio, value: mark.value, kind: mark.kind, label: mark.label });
  }
  return out;
}

/** Gentle magnetic micro-detent when a human drag passes directly across a scented mark. */
export function applyMagneticDetent(
  ratio: number,
  marks: readonly NormalizedRangeMark[],
): { ratio: number; snappedMark: NormalizedRangeMark | null } {
  let best: NormalizedRangeMark | null = null;
  let bestDist = DETENT_WINDOW;
  for (const mark of marks) {
    const dist = Math.abs(mark.ratio - ratio);
    if (dist <= bestDist) {
      bestDist = dist;
      best = mark;
    }
  }
  return best ? { ratio: best.ratio, snappedMark: best } : { ratio, snappedMark: null };
}

/** Compute 5x fine-tuned ratio while Shift is held around the anchor point. */
export function computeFineRatio(
  anchorRatio: number,
  anchorClientX: number,
  clientX: number,
  railWidth: number,
): number {
  if (railWidth <= 0) return anchorRatio;
  const deltaRatio = ((clientX - anchorClientX) / railWidth) * SHIFT_PRECISION_SCALE;
  return clamp(anchorRatio + deltaRatio, 0, 1);
}

/** Snap a 0..1 ratio to the nearest domain value respecting min/max/step (with optional fine precision). */
export function snapRatioToDomain(
  ratio: number,
  min: number,
  max: number,
  step: number,
  fine = false,
): number {
  if (max <= min) return min;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const effectiveStep = fine ? (safeStep >= 5 ? 1 : Number((safeStep / 5).toFixed(4))) : safeStep;
  const raw = min + clamp(ratio, 0, 1) * (max - min);
  const snapped = min + Math.round((raw - min) / effectiveStep) * effectiveStep;
  return clamp(Number(snapped.toFixed(4)), min, max);
}
