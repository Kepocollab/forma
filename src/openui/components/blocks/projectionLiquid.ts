import { markerAt } from "./projectionSample";
import { PLOT_B, PLOT_T, type BreakEvenPoint, type PlotPoint, type ProjectionGeometry, type TargetHitPoint } from "./projectionMath";

const PLOT_H = PLOT_B - PLOT_T;
const REST_EPSILON_PX = 0.05;
const MAX_DT_MS = 50;

/** Interpolatable rendered geometry: every numeric layer the SVG paints from. */
export interface LiquidFrame {
  primary: PlotPoint[]; basePts: PlotPoint[]; min: number; max: number;
  targetY: number | null; targetHit: TargetHitPoint | null; zeroY: number | null;
  breakEven: BreakEvenPoint | null;
  /** Tick positions as 0..1 fractions of the plot height (labels = min + frac * span). */
  tickFracs: number[];
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function frameFromGeometry(g: ProjectionGeometry): LiquidFrame {
  const span = g.max - g.min || 1;
  return {
    primary: g.primary.map((p) => ({ ...p })), basePts: g.basePts.map((p) => ({ ...p })),
    min: g.min, max: g.max, targetY: g.targetY, zeroY: g.zeroY,
    targetHit: g.targetHit ? { ...g.targetHit } : null,
    breakEven: g.breakEven ? { ...g.breakEven } : null,
    tickFracs: g.yTicks.map((v) => (v - g.min) / span),
  };
}

export function cloneFrame(f: LiquidFrame): LiquidFrame {
  return {
    primary: f.primary.map((p) => ({ ...p })), basePts: f.basePts.map((p) => ({ ...p })),
    min: f.min, max: f.max, targetY: f.targetY, zeroY: f.zeroY,
    targetHit: f.targetHit ? { ...f.targetHit } : null,
    breakEven: f.breakEven ? { ...f.breakEven } : null,
    tickFracs: [...f.tickFracs],
  };
}

/** Linear index-space resample so point-count changes glide instead of snapping. */
function resampleSeries<T>(items: readonly T[], length: number, lerp: (a: T, b: T, t: number) => T, copy: (item: T) => T): T[] {
  if (items.length === 0 || length <= 0) return [];
  if (length === items.length) return items.map(copy);
  if (length === 1 || items.length === 1) return [copy(items[0]!)];
  return Array.from({ length }, (_, i) => {
    const pos = (i * (items.length - 1)) / (length - 1), lo = Math.floor(pos), hi = Math.min(items.length - 1, lo + 1);
    return lerp(items[lo]!, items[hi]!, pos - lo);
  });
}

const copyPt = (p: PlotPoint): PlotPoint => ({ ...p });
const lerpPt = (a: PlotPoint, b: PlotPoint, t: number): PlotPoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const lerpNum = (a: number, b: number, t: number): number => a + (b - a) * t;

function scaleIndex<T extends { index: number }>(item: T | null, srcLen: number, dstLen: number): T | null {
  if (!item) return null;
  return srcLen <= 1 || dstLen <= 1 ? { ...item, index: 0 } : { ...item, index: (item.index * (dstLen - 1)) / (srcLen - 1) };
}

/** Largest remaining error of `a` vs `b`, expressed in plot pixels. */
function frameDeltaPx(a: LiquidFrame, b: LiquidFrame): number {
  let max = 0;
  const scan = (pa: readonly PlotPoint[], pb: readonly PlotPoint[]) => {
    for (let i = 0, n = Math.min(pa.length, pb.length); i < n; i += 1) {
      max = Math.max(max, Math.abs(pa[i]!.x - pb[i]!.x), Math.abs(pa[i]!.y - pb[i]!.y));
    }
  };
  scan(a.primary, b.primary);
  scan(a.basePts, b.basePts);
  if (a.targetY !== null && b.targetY !== null) max = Math.max(max, Math.abs(a.targetY - b.targetY));
  if (a.zeroY !== null && b.zeroY !== null) max = Math.max(max, Math.abs(a.zeroY - b.zeroY));
  const range = Math.abs(b.max - b.min) || Math.abs(a.max - a.min) || 1;
  max = Math.max(max, (Math.abs(a.min - b.min) / range) * PLOT_H, (Math.abs(a.max - b.max) / range) * PLOT_H);
  for (let i = 0, n = Math.min(a.tickFracs.length, b.tickFracs.length); i < n; i += 1) {
    max = Math.max(max, Math.abs(a.tickFracs[i]! - b.tickFracs[i]!) * PLOT_H);
  }
  if (a.breakEven && b.breakEven) max = Math.max(max, Math.abs(a.breakEven.x - b.breakEven.x), Math.abs(a.breakEven.y - b.breakEven.y));
  if (a.targetHit && b.targetHit) max = Math.max(max, Math.abs(a.targetHit.x - b.targetHit.x), Math.abs(a.targetHit.y - b.targetHit.y));
  return max;
}

/**
 * Build the from/to pair for one rAF glide. Presence changes snap (appearing or
 * disappearing layers cannot morph from nothing); persistent layers glide.
 */
export function prepareAnimation(current: LiquidFrame, target: LiquidFrame): { from: LiquidFrame; to: LiquidFrame; done: boolean } {
  const pLen = Math.max(current.primary.length, target.primary.length);
  const bLen = Math.max(current.basePts.length, target.basePts.length);
  const tLen = Math.max(current.tickFracs.length, target.tickFracs.length);
  const baseSnap = current.basePts.length === 0 || target.basePts.length === 0;
  const baseSrc = baseSnap && target.basePts.length > 0 ? target.basePts : current.basePts;
  const toBaseSrc = baseSnap ? baseSrc : target.basePts;
  const fromBe = current.breakEven ?? target.breakEven, toBe = target.breakEven ?? current.breakEven;
  const hitBoth = Boolean(current.targetHit && target.targetHit);
  const from: LiquidFrame = {
    primary: resampleSeries(current.primary, pLen, lerpPt, copyPt), basePts: resampleSeries(baseSrc, bLen, lerpPt, copyPt),
    min: current.min, max: current.max, targetY: current.targetY ?? target.targetY, zeroY: current.zeroY ?? target.zeroY,
    targetHit: scaleIndex(hitBoth ? current.targetHit : target.targetHit, hitBoth ? current.primary.length : target.primary.length, pLen),
    breakEven: scaleIndex(fromBe, current.breakEven ? current.primary.length : target.primary.length, pLen),
    tickFracs: resampleSeries(current.tickFracs, tLen, lerpNum, (n) => n),
  };
  const to: LiquidFrame = {
    primary: resampleSeries(target.primary, pLen, lerpPt, copyPt), basePts: resampleSeries(toBaseSrc, bLen, lerpPt, copyPt),
    min: target.min, max: target.max, targetY: target.targetY ?? current.targetY, zeroY: target.zeroY ?? current.zeroY,
    targetHit: scaleIndex(target.targetHit, target.primary.length, pLen),
    breakEven: scaleIndex(toBe, target.breakEven ? target.primary.length : current.primary.length, pLen),
    tickFracs: resampleSeries(target.tickFracs, tLen, lerpNum, (n) => n),
  };
  return { from, to, done: frameDeltaPx(from, to) < REST_EPSILON_PX };
}

/** Advance `current` toward `to` by exponential damping (`1 - exp(-dt * 18)`). */
export function stepFrame(current: LiquidFrame, to: LiquidFrame, dtMs: number): boolean {
  const factor = 1 - Math.exp(-(Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1000) * 18);
  const step = (a: number, b: number) => a + (b - a) * factor;
  for (const [cur, dst] of [[current.primary, to.primary], [current.basePts, to.basePts]] as const) {
    for (let i = 0, n = Math.min(cur.length, dst.length); i < n; i += 1) { cur[i]!.x = step(cur[i]!.x, dst[i]!.x); cur[i]!.y = step(cur[i]!.y, dst[i]!.y); }
  }
  current.min = step(current.min, to.min); current.max = step(current.max, to.max);
  if (current.targetY !== null && to.targetY !== null) current.targetY = step(current.targetY, to.targetY);
  if (current.zeroY !== null && to.zeroY !== null) current.zeroY = step(current.zeroY, to.zeroY);
  if (current.breakEven && to.breakEven) {
    const c = current.breakEven, d = to.breakEven;
    c.x = step(c.x, d.x); c.y = step(c.y, d.y); c.value = step(c.value, d.value); c.fraction = step(c.fraction, d.fraction); c.index = step(c.index, d.index);
  }
  if (current.targetHit && to.targetHit) {
    const c = current.targetHit, d = to.targetHit;
    c.x = step(c.x, d.x); c.y = step(c.y, d.y); c.index = step(c.index, d.index);
  }
  for (let i = 0, n = Math.min(current.tickFracs.length, to.tickFracs.length); i < n; i += 1) current.tickFracs[i] = step(current.tickFracs[i]!, to.tickFracs[i]!);
  return frameDeltaPx(current, to) < REST_EPSILON_PX;
}

/** Point at a 0..1 fraction along a (possibly resampled) point series. */
export function pointAtFraction(points: readonly PlotPoint[], fraction: number): PlotPoint | null {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0]!;
  return markerAt(points, Math.min(1, Math.max(0, fraction)) * (points.length - 1));
}

const NICE_STEP_FACTORS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

/** Snap an interpolated tick value to the nearest nice step for the current span (kills `$239.9k` mid-morph labels). */
export function niceTickValue(value: number, span: number, intervals: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0 || intervals < 1) return value;
  const rawStep = span / intervals, magnitude = 10 ** Math.floor(Math.log10(rawStep));
  let step = magnitude, bestGap = Infinity;
  for (const factor of NICE_STEP_FACTORS) {
    const candidate = factor * magnitude, gap = Math.abs(candidate - rawStep);
    if (gap < bestGap) { bestGap = gap; step = candidate; }
  }
  return Number((Math.round(value / step) * step).toPrecision(12));
}
