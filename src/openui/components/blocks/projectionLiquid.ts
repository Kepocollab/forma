import {
  PLOT_B,
  PLOT_T,
  areaUnderPath,
  deltaBandPath,
  smoothCurvePath,
  type BreakEvenPoint,
  type PlotPoint,
  type ProjectionGeometry,
} from "./projectionMath";

const PLOT_H = PLOT_B - PLOT_T;
const REST_EPSILON_PX = 0.05;
const MAX_DT_MS = 50;

/** Interpolatable rendered geometry: every numeric layer the SVG paints from. */
export interface LiquidFrame {
  primary: PlotPoint[];
  basePts: PlotPoint[];
  min: number;
  max: number;
  targetY: number | null;
  zeroY: number | null;
  breakEven: BreakEvenPoint | null;
  /** Tick positions as 0..1 fractions of the plot height (labels = min + frac * span). */
  tickFracs: number[];
}

export interface LiquidPaths {
  primaryPath: string;
  basePath: string;
  bandPath: string;
  preBandPath: string;
  postBandPath: string;
  areaPath: string;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function frameFromGeometry(geometry: ProjectionGeometry): LiquidFrame {
  const span = geometry.max - geometry.min || 1;
  return {
    primary: geometry.primary.map((p) => ({ ...p })),
    basePts: geometry.basePts.map((p) => ({ ...p })),
    min: geometry.min,
    max: geometry.max,
    targetY: geometry.targetY,
    zeroY: geometry.zeroY,
    breakEven: geometry.breakEven ? { ...geometry.breakEven } : null,
    tickFracs: geometry.yTicks.map((v) => (v - geometry.min) / span),
  };
}

export function cloneFrame(frame: LiquidFrame): LiquidFrame {
  return {
    primary: frame.primary.map((p) => ({ ...p })),
    basePts: frame.basePts.map((p) => ({ ...p })),
    min: frame.min,
    max: frame.max,
    targetY: frame.targetY,
    zeroY: frame.zeroY,
    breakEven: frame.breakEven ? { ...frame.breakEven } : null,
    tickFracs: [...frame.tickFracs],
  };
}

/** Linear index-space resample. Point-count changes glide over the longer
 *  length instead of snapping, then settle onto the exact target frame. */
function resamplePoints(points: readonly PlotPoint[], length: number): PlotPoint[] {
  if (points.length === 0 || length <= 0) return [];
  if (length === points.length) return points.map((p) => ({ ...p }));
  if (length === 1 || points.length === 1) return [{ ...points[0]! }];
  return Array.from({ length }, (_, i) => {
    const pos = (i * (points.length - 1)) / (length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(points.length - 1, lo + 1);
    const t = pos - lo;
    const a = points[lo]!;
    const b = points[hi]!;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}

function resampleNumbers(values: readonly number[], length: number): number[] {
  if (values.length === 0 || length <= 0) return [];
  if (length === values.length) return [...values];
  if (length === 1 || values.length === 1) return [values[0]!];
  return Array.from({ length }, (_, i) => {
    const pos = (i * (values.length - 1)) / (length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(values.length - 1, lo + 1);
    const t = pos - lo;
    return values[lo]! + (values[hi]! - values[lo]!) * t;
  });
}

/** Largest remaining error of `a` vs `b`, expressed in plot pixels. */
function frameDeltaPx(a: LiquidFrame, b: LiquidFrame): number {
  let max = 0;
  const scan = (pa: readonly PlotPoint[], pb: readonly PlotPoint[]) => {
    const n = Math.min(pa.length, pb.length);
    for (let i = 0; i < n; i += 1) {
      max = Math.max(max, Math.abs(pa[i]!.x - pb[i]!.x), Math.abs(pa[i]!.y - pb[i]!.y));
    }
  };
  scan(a.primary, b.primary);
  scan(a.basePts, b.basePts);
  if (a.targetY !== null && b.targetY !== null) max = Math.max(max, Math.abs(a.targetY - b.targetY));
  if (a.zeroY !== null && b.zeroY !== null) max = Math.max(max, Math.abs(a.zeroY - b.zeroY));
  const range = Math.abs(b.max - b.min) || Math.abs(a.max - a.min) || 1;
  max = Math.max(
    max,
    (Math.abs(a.min - b.min) / range) * PLOT_H,
    (Math.abs(a.max - b.max) / range) * PLOT_H,
  );
  const tickN = Math.min(a.tickFracs.length, b.tickFracs.length);
  for (let i = 0; i < tickN; i += 1) {
    max = Math.max(max, Math.abs(a.tickFracs[i]! - b.tickFracs[i]!) * PLOT_H);
  }
  if (a.breakEven && b.breakEven) {
    max = Math.max(max, Math.abs(a.breakEven.x - b.breakEven.x), Math.abs(a.breakEven.y - b.breakEven.y));
  }
  return max;
}

/**
 * Build the from/to pair for one rAF glide. Presence changes snap (a baseline
 * or break-even appearing/disappearing cannot morph from nothing); everything
 * present on both sides glides. `done` when already at rest (< 0.05px).
 */
export function prepareAnimation(
  current: LiquidFrame,
  target: LiquidFrame,
): { from: LiquidFrame; to: LiquidFrame; done: boolean } {
  const pLen = Math.max(current.primary.length, target.primary.length);
  const bLen = Math.max(current.basePts.length, target.basePts.length);
  const tLen = Math.max(current.tickFracs.length, target.tickFracs.length);
  const baseSnap = current.basePts.length === 0 || target.basePts.length === 0;
  const baseSrc =
    baseSnap && target.basePts.length > 0 ? target.basePts : current.basePts;
  const toBaseSrc = baseSnap ? baseSrc : target.basePts;
  // Break-even index lives in its own series' point space; rescale it into the
  // shared resampled length so the two-zone band split glides at the same x.
  const scaledBe = (be: BreakEvenPoint | null, srcLen: number): BreakEvenPoint | null => {
    if (!be) return null;
    if (srcLen <= 1 || pLen <= 1) return { ...be, index: 0 };
    return { ...be, index: (be.index * (pLen - 1)) / (srcLen - 1) };
  };
  const fromBe = current.breakEven ?? target.breakEven;
  const toBe = target.breakEven ?? current.breakEven;
  const from: LiquidFrame = {
    primary: resamplePoints(current.primary, pLen),
    basePts: resamplePoints(baseSrc, bLen),
    min: current.min,
    max: current.max,
    targetY: current.targetY ?? target.targetY,
    zeroY: current.zeroY ?? target.zeroY,
    breakEven: scaledBe(fromBe, current.breakEven ? current.primary.length : target.primary.length),
    tickFracs: resampleNumbers(current.tickFracs, tLen),
  };
  const to: LiquidFrame = {
    primary: resamplePoints(target.primary, pLen),
    basePts: resamplePoints(toBaseSrc, bLen),
    min: target.min,
    max: target.max,
    targetY: target.targetY ?? current.targetY,
    zeroY: target.zeroY ?? current.zeroY,
    breakEven: scaledBe(toBe, target.breakEven ? target.primary.length : current.primary.length),
    tickFracs: resampleNumbers(target.tickFracs, tLen),
  };
  return { from, to, done: frameDeltaPx(from, to) < REST_EPSILON_PX };
}

/**
 * Advance `current` toward `to` by one exponential-damping step
 * (factor = 1 - exp(-dt * 18), dt clamped to 50ms so tab-switches never jump).
 * Mutates `current`; returns true when every delta is below 0.05px (rest).
 */
export function stepFrame(current: LiquidFrame, to: LiquidFrame, dtMs: number): boolean {
  const dtSec = Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1000;
  const factor = 1 - Math.exp(-dtSec * 18);
  const lerpPoints = (cur: PlotPoint[], dst: readonly PlotPoint[]) => {
    const n = Math.min(cur.length, dst.length);
    for (let i = 0; i < n; i += 1) {
      cur[i]!.x += (dst[i]!.x - cur[i]!.x) * factor;
      cur[i]!.y += (dst[i]!.y - cur[i]!.y) * factor;
    }
  };
  lerpPoints(current.primary, to.primary);
  lerpPoints(current.basePts, to.basePts);
  current.min += (to.min - current.min) * factor;
  current.max += (to.max - current.max) * factor;
  if (current.targetY !== null && to.targetY !== null) {
    current.targetY += (to.targetY - current.targetY) * factor;
  }
  if (current.zeroY !== null && to.zeroY !== null) {
    current.zeroY += (to.zeroY - current.zeroY) * factor;
  }
  if (current.breakEven && to.breakEven) {
    current.breakEven.x += (to.breakEven.x - current.breakEven.x) * factor;
    current.breakEven.y += (to.breakEven.y - current.breakEven.y) * factor;
    current.breakEven.value += (to.breakEven.value - current.breakEven.value) * factor;
    current.breakEven.fraction += (to.breakEven.fraction - current.breakEven.fraction) * factor;
    current.breakEven.index += (to.breakEven.index - current.breakEven.index) * factor;
  }
  const tickN = Math.min(current.tickFracs.length, to.tickFracs.length);
  for (let i = 0; i < tickN; i += 1) {
    current.tickFracs[i] = current.tickFracs[i]! + (to.tickFracs[i]! - current.tickFracs[i]!) * factor;
  }
  return frameDeltaPx(current, to) < REST_EPSILON_PX;
}

/** Point at a 0..1 fraction along a (possibly resampled) point series. */
export function pointAtFraction(points: readonly PlotPoint[], fraction: number): PlotPoint | null {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0]!;
  const pos = Math.min(1, Math.max(0, fraction)) * (points.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(points.length - 1, lo + 1);
  const t = pos - lo;
  const a = points[lo]!;
  const b = points[hi]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Closed band polygon on one side of the exact break-even crossing (rendered coords). */
function bandSegment(
  primary: readonly PlotPoint[],
  basePts: readonly PlotPoint[],
  be: BreakEvenPoint,
  pre: boolean,
): string {
  if (primary.length < 2 || basePts.length !== primary.length) return "";
  const bePoint: PlotPoint = { x: be.x, y: be.y };
  const floorIdx = Math.min(primary.length - 1, Math.max(0, Math.floor(be.index)));
  const dedupe = (pts: PlotPoint[]): PlotPoint[] =>
    pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1]!.x) > 0.01);
  const upper = dedupe(pre ? [...primary.slice(0, floorIdx + 1), bePoint] : [bePoint, ...primary.slice(floorIdx + 1)]);
  const lower = dedupe(
    pre ? [bePoint, ...basePts.slice(0, floorIdx + 1).reverse()] : [...basePts.slice(floorIdx + 1).reverse(), bePoint],
  );
  if (upper.length < 2 || lower.length < 2) return "";
  return `${smoothCurvePath(upper)} ${smoothCurvePath(lower, true)} Z`;
}

/** Derive every painted path from one rendered frame (Fritsch-Carlson splines). */
export function pathsFromFrame(
  frame: LiquidFrame,
  hasBaseline: boolean,
  hasBreakEven: boolean,
): LiquidPaths {
  const primaryPath = frame.primary.length > 1 ? smoothCurvePath(frame.primary) : "";
  const basePath = hasBaseline && frame.basePts.length > 0 ? smoothCurvePath(frame.basePts) : "";
  let bandPath = "";
  let preBandPath = "";
  let postBandPath = "";
  let areaPath = "";
  if (
    hasBaseline &&
    frame.primary.length >= 2 &&
    frame.basePts.length === frame.primary.length
  ) {
    if (hasBreakEven && frame.breakEven) {
      preBandPath = bandSegment(frame.primary, frame.basePts, frame.breakEven, true);
      postBandPath = bandSegment(frame.primary, frame.basePts, frame.breakEven, false);
    }
    if (!preBandPath && !postBandPath) bandPath = deltaBandPath(frame.primary, frame.basePts);
  } else if (!hasBaseline) {
    areaPath = areaUnderPath(frame.primary);
  }
  return { primaryPath, basePath, bandPath, preBandPath, postBandPath, areaPath };
}

const NICE_STEP_FACTORS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

/** Snap an interpolated tick value to the nearest nice step for the current span (kills `$239.9k` mid-morph labels). */
export function niceTickValue(value: number, span: number, intervals: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0 || intervals < 1) return value;
  const rawStep = span / intervals;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  let step = magnitude;
  let bestGap = Infinity;
  for (const factor of NICE_STEP_FACTORS) {
    const candidate = factor * magnitude;
    const gap = Math.abs(candidate - rawStep);
    if (gap < bestGap) { bestGap = gap; step = candidate; }
  }
  return Number((Math.round(value / step) * step).toPrecision(12));
}
