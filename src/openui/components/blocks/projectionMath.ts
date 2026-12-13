import { limitedSlope, markerAt, sampleAt } from "./projectionSample";
import { clamp } from "../../format";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, computeDomain, type Domain } from "./projectionDomain";
export { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, computeDomain } from "./projectionDomain";
export type { Domain } from "./projectionDomain";

export interface PlotPoint { x: number; y: number; }
export interface BreakEvenPoint { x: number; y: number; value: number; fraction: number; index: number; }
export interface TargetHitPoint { x: number; y: number; index: number; }

export interface ProjectionModel extends ProjectionPaths {
  last: number;
  index: number | null;
  count: number;
  value: number;
  delta: number;
  percent: number | null;
  hasBaseline: boolean;
  target: number | null;
  targetY: number | null;
  targetHit: TargetHitPoint | null;
  breakEven: BreakEvenPoint | null;
  crossingCount: number;
  zeroY: number | null;
  symbol: string;
  min: number;
  max: number;
  primary: PlotPoint[];
  basePts: PlotPoint[];
  yTicks: number[];
  baseValue: number | null;
  end: PlotPoint | null;
  cursor: PlotPoint | null;
  baseCursor: PlotPoint | null;
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Monotone Fritsch-Carlson cubic Bezier curve: silky smooth with zero S-wave ripples or overshoot. */
export function smoothCurvePath(points: readonly PlotPoint[], connect = false): string {
  const n = points.length;
  const head = points[0];
  if (!head) return "";
  const prefix = connect
    ? `L ${roundCoord(head.x)} ${roundCoord(head.y)}`
    : `M ${roundCoord(head.x)} ${roundCoord(head.y)}`;
  if (n === 1) return prefix;

  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b.x - a.x;
    slopes.push(dx === 0 ? 0 : (b.y - a.y) / dx);
  }

  const tangents: number[] = [slopes[0] ?? 0];
  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slopes[i - 1] ?? 0;
    const s1 = slopes[i] ?? 0;
    tangents.push(limitedSlope(s0, s1));
  }
  tangents.push(slopes[n - 2] ?? 0);

  const parts = [prefix];
  for (let i = 0; i < n - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = (b.x - a.x) / 3;
    const c1x = roundCoord(a.x + dx);
    const c1y = roundCoord(a.y + (tangents[i] ?? 0) * dx);
    const c2x = roundCoord(b.x - dx);
    const c2y = roundCoord(b.y - (tangents[i + 1] ?? 0) * dx);
    parts.push(`C ${c1x} ${c1y} ${c2x} ${c2y} ${roundCoord(b.x)} ${roundCoord(b.y)}`);
  }
  return parts.join(" ");
}

interface ProjectionPaths {
  primaryPath: string;
  basePath: string;
  negativeBandPath: string;
  positiveBandPath: string;
  areaPath: string;
}

/** One closed polygon per interval during which the same curve is ahead.
 * SVG y increases downward, so a smaller y means a higher projected value. */
export function projectionPaths(primary: readonly PlotPoint[], baseline: readonly PlotPoint[]): ProjectionPaths {
  const primaryPath = primary.length > 1 ? smoothCurvePath(primary) : "";
  const paths = { primaryPath, basePath: "", negativeBandPath: "", positiveBandPath: "", areaPath: "" };
  if (!primaryPath) return paths;
  paths.areaPath = `${primaryPath} L ${roundCoord(primary.at(-1)!.x)} ${PLOT_B} L ${roundCoord(primary[0]!.x)} ${PLOT_B} Z`;
  if (baseline.length !== primary.length) return paths;
  paths.basePath = smoothCurvePath(baseline);
  let top = [primary[0]!];
  let bottom = [baseline[0]!];
  let previous = bottom[0]!.y - top[0]!.y;
  const closeBand = (delta: number) => {
    if (!delta || top.length < 2) return;
    const path = `${smoothCurvePath(top)} ${smoothCurvePath(bottom.reverse(), true)} Z `;
    if (delta > 0) paths.positiveBandPath += path;
    else paths.negativeBandPath += path;
  };

  for (let i = 1; i < primary.length; i++) {
    const point = primary[i]!;
    const base = baseline[i]!;
    const delta = base.y - point.y;
    if (previous * delta < 0) {
      const t = previous / (previous - delta);
      const from = primary[i - 1]!;
      const cross = { x: from.x + t * (point.x - from.x), y: from.y + t * (point.y - from.y) };
      top.push(cross);
      bottom.push(cross);
      closeBand(previous);
      top = [cross];
      bottom = [cross];
    }
    top.push(point);
    bottom.push(base);
    if (delta === 0) {
      closeBand(previous);
      top = [point];
      bottom = [base];
    }
    previous = delta;
  }
  closeBand(previous);
  return paths;
}

/** Scrub-invariant SVG geometry for ProjectionChart, computed once per series change. */
export interface ProjectionGeometry extends ProjectionPaths {
  values: number[];
  baseline: number[] | null;
  last: number;
  count: number;
  hasBaseline: boolean;
  target: number | null;
  targetY: number | null;
  targetHit: TargetHitPoint | null;
  breakEven: BreakEvenPoint | null;
  crossingCount: number;
  zeroY: number | null;
  symbol: string;
  min: number;
  max: number;
  yTicks: number[];
  primary: PlotPoint[];
  basePts: PlotPoint[];
  end: PlotPoint | null;
}

/** Compute the static spline geometry once; pointer scrubbing never re-enters this. */
export function buildProjectionGeometry(input: {
  rawPoints: number[];
  rawBaseline?: number[];
  rawTarget?: number;
  rawSymbol?: string;
  /** Fixed value domain (sculpting keeps the scale still under the pointer). */
  rawDomain?: Domain | null;
}): ProjectionGeometry {
  // Do not invent a zero or squeeze out a missing period and move later observations.
  const values = input.rawPoints.every(Number.isFinite) ? input.rawPoints : [];
  const cleanBase = input.rawBaseline?.every(Number.isFinite) ? input.rawBaseline : null;
  const baseline = cleanBase && values.length && cleanBase.length === values.length ? cleanBase : null;
  const target =
    typeof input.rawTarget === "number" && Number.isFinite(input.rawTarget) ? input.rawTarget : null;
  const symbol = input.rawSymbol?.trim() ?? "";
  const last = values.length - 1;
  const domain = input.rawDomain ?? computeDomain([
    ...values,
    ...(baseline ?? []),
    ...(target === null ? [] : [target]),
  ]);
  const { min, max } = domain;

  const xAt = (i: number) =>
    last === 0 ? (PLOT_L + PLOT_R) / 2 : PLOT_L + (i / last) * (PLOT_R - PLOT_L);
  const yAt = (v: number) => PLOT_T + (1 - (v - min) / (max - min || 1)) * (PLOT_B - PLOT_T);

  const primary = values.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
  const basePts = baseline ? baseline.map((v, i) => ({ x: xAt(i), y: yAt(v) })) : [];
  let crossingCount = 0;
  let breakEven: BreakEvenPoint | null = null;
  if (baseline !== null && values.length >= 2) {
    for (let i = 0; i < values.length - 1; i += 1) {
      const d0 = values[i]! - baseline[i]!;
      const d1 = values[i + 1]! - baseline[i + 1]!;
      if (d0 === 0 && d1 === 0) continue;
      if (!((d0 < 0 && d1 >= 0) || (d0 > 0 && d1 <= 0))) continue;
      crossingCount += 1;
      if (breakEven) continue;
      const t = Math.abs(d0) / (Math.abs(d0) + Math.abs(d1));
      const crossIndex = i + t;
      const value = values[i]! + t * (values[i + 1]! - values[i]!);
      breakEven = { x: xAt(crossIndex), y: yAt(value), value, fraction: last === 0 ? 0 : crossIndex / last, index: crossIndex };
    }
  }

  let targetHit: TargetHitPoint | null = null;
  if (target !== null && values.length >= 2 && values[0]! < target) {
    for (let i = 0; i < values.length - 1; i += 1) {
      const v0 = values[i]!;
      const v1 = values[i + 1]!;
      if (v0 < target && v1 >= target) {
        const crossIndex = i + (target - v0) / (v1 - v0);
        targetHit = { x: xAt(crossIndex), y: yAt(target), index: crossIndex };
        break;
      }
    }
  }

  return {
    values, baseline, last, count: values.length, hasBaseline: baseline !== null,
    target, targetY: target === null ? null : yAt(target), targetHit, breakEven, zeroY: domain.zeroY,
    symbol, min, max, yTicks: domain.yTicks, primary, basePts,
    crossingCount, ...projectionPaths(primary, basePts),
    end: primary[last] ?? null,
  };
}

/** Resolve one cursor frame from precomputed geometry — O(1), zero spline math. */
export function resolveProjectionModel(
  geometry: ProjectionGeometry,
  active: number | null,
): ProjectionModel {
  const { values, baseline, last } = geometry;
  const index = active === null || last < 0 || !Number.isFinite(active) ? null : clamp(active, 0, last);
  const read = index ?? last;
  const value = sampleAt(values, read, v => v);
  const reference = baseline ? sampleAt(baseline, read, v => v) : (values[0] ?? 0);
  const baseValue = baseline ? reference : null;
  const delta = value - reference;
  const percent = reference === 0 ? null : (delta / Math.abs(reference)) * 100;

  return {
    last, index, count: geometry.count, value, delta, percent,
    hasBaseline: geometry.hasBaseline, target: geometry.target, targetY: geometry.targetY,
    targetHit: geometry.targetHit, breakEven: geometry.breakEven, zeroY: geometry.zeroY, symbol: geometry.symbol,
    min: geometry.min, max: geometry.max, yTicks: geometry.yTicks, primary: geometry.primary,
    basePts: geometry.basePts, primaryPath: geometry.primaryPath, basePath: geometry.basePath,
    crossingCount: geometry.crossingCount, positiveBandPath: geometry.positiveBandPath, negativeBandPath: geometry.negativeBandPath,
    baseValue, areaPath: geometry.areaPath, end: geometry.end,
    cursor: markerAt(geometry.primary, index),
    baseCursor: markerAt(geometry.basePts, index),
  };
}

/** Backwards-compatible one-shot model builder: geometry plus cursor in one call. */
export function buildProjectionModel(input: {
  rawPoints: number[];
  rawBaseline?: number[];
  rawTarget?: number;
  rawSymbol?: string;
  active: number | null;
}): ProjectionModel {
  return resolveProjectionModel(buildProjectionGeometry(input), input.active);
}
