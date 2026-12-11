import { clamp } from "../../format";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, computeDomain } from "./projectionDomain";
export { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, computeDomain } from "./projectionDomain";
export type { Domain } from "./projectionDomain";

export interface PlotPoint { x: number; y: number; }
export interface BreakEvenPoint { x: number; y: number; value: number; fraction: number; index: number; }

export interface ProjectionModel {
  last: number;
  index: number | null;
  count: number;
  value: number;
  delta: number;
  percent: number | null;
  hasBaseline: boolean;
  target: number | null;
  targetY: number | null;
  breakEven: BreakEvenPoint | null;
  zeroY: number | null;
  symbol: string;
  min: number;
  max: number;
  primary: PlotPoint[];
  basePts: PlotPoint[];
  yTicks: number[];
  primaryPath: string;
  basePath: string;
  bandPath: string;
  preBandPath: string;
  postBandPath: string;
  baseValue: number | null;
  areaPath: string;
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
    if (s0 * s1 <= 0) {
      tangents.push(0);
    } else {
      const avg = (s0 + s1) / 2;
      const cap = 3 * Math.min(Math.abs(s0), Math.abs(s1));
      tangents.push(Math.sign(avg) * Math.min(Math.abs(avg), cap));
    }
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

/** Closed area under the primary curve when no baseline series is present. */
export function areaUnderPath(points: readonly PlotPoint[]): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || points.length < 2) return "";
  return `${smoothCurvePath(points)} L ${roundCoord(last.x)} ${PLOT_B} L ${roundCoord(first.x)} ${PLOT_B} Z`;
}

/** Shaded upside band between the projected and baseline curves. */
export function deltaBandPath(upper: readonly PlotPoint[], lower: readonly PlotPoint[]): string {
  if (upper.length < 2 || lower.length !== upper.length) return "";
  return `${smoothCurvePath(upper)} ${smoothCurvePath([...lower].reverse(), true)} Z`;
}

/** Scrub-invariant SVG geometry for ProjectionChart, computed once per series change. */
export interface ProjectionGeometry {
  values: number[];
  baseline: number[] | null;
  last: number;
  count: number;
  hasBaseline: boolean;
  target: number | null;
  targetY: number | null;
  breakEven: BreakEvenPoint | null;
  zeroY: number | null;
  symbol: string;
  min: number;
  max: number;
  yTicks: number[];
  primary: PlotPoint[];
  basePts: PlotPoint[];
  primaryPath: string;
  basePath: string;
  bandPath: string;
  preBandPath: string;
  postBandPath: string;
  areaPath: string;
  end: PlotPoint | null;
}

/** Closed band polygon on one side of the exact break-even crossing. */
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

/** Compute the static spline geometry once; pointer scrubbing never re-enters this. */
export function buildProjectionGeometry(input: {
  rawPoints: number[];
  rawBaseline?: number[];
  rawTarget?: number;
  rawSymbol?: string;
}): ProjectionGeometry {
  const values = input.rawPoints.map((v) => (Number.isFinite(v) ? v : 0));
  const cleanBase = input.rawBaseline?.map((v) => (Number.isFinite(v) ? v : 0)) ?? null;
  const baseline = cleanBase !== null && cleanBase.length === values.length ? cleanBase : null;
  const target =
    typeof input.rawTarget === "number" && Number.isFinite(input.rawTarget) ? input.rawTarget : null;
  const symbol = input.rawSymbol?.trim() ?? "";
  const last = values.length - 1;
  const domain = computeDomain([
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
  const band = deltaBandPath(primary, basePts);
  const area = band ? "" : areaUnderPath(primary);
  let breakEven: BreakEvenPoint | null = null;
  if (baseline !== null && values.length >= 2) {
    for (let i = 0; i < values.length - 1 && breakEven === null; i += 1) {
      const d0 = values[i]! - baseline[i]!;
      const d1 = values[i + 1]! - baseline[i + 1]!;
      if (d0 === 0 && d1 === 0) continue;
      if (!((d0 < 0 && d1 >= 0) || (d0 > 0 && d1 <= 0))) continue;
      const t = Math.abs(d0) / (Math.abs(d0) + Math.abs(d1));
      const crossIndex = i + t;
      const value = values[i]! + t * (values[i + 1]! - values[i]!);
      breakEven = { x: xAt(crossIndex), y: yAt(value), value, fraction: last === 0 ? 0 : crossIndex / last, index: crossIndex };
    }
  }

  const preBandPath = breakEven ? bandSegment(primary, basePts, breakEven, true) : "";
  const postBandPath = breakEven ? bandSegment(primary, basePts, breakEven, false) : "";

  return {
    values, baseline, last, count: values.length, hasBaseline: baseline !== null,
    target, targetY: target === null ? null : yAt(target), breakEven, zeroY: domain.zeroY,
    symbol, min, max, yTicks: domain.yTicks, primary, basePts,
    primaryPath: primary.length > 1 ? smoothCurvePath(primary) : "",
    basePath: basePts.length > 0 ? smoothCurvePath(basePts) : "", bandPath: band,
    preBandPath, postBandPath, areaPath: area,
    end: primary[last] ?? null,
  };
}

/** Resolve one cursor frame from precomputed geometry — O(1), zero spline math. */
export function resolveProjectionModel(
  geometry: ProjectionGeometry,
  active: number | null,
): ProjectionModel {
  const { values, baseline, last } = geometry;
  const index = active === null ? null : clamp(Math.trunc(active), 0, last);
  const read = index ?? last;
  const value = values[read] ?? 0;
  const reference = baseline ? (baseline[read] ?? 0) : (values[0] ?? 0);
  const baseValue = baseline ? (baseline[read] ?? null) : null;
  const delta = value - reference;
  const percent = reference === 0 ? null : (delta / Math.abs(reference)) * 100;

  return {
    last, index, count: geometry.count, value, delta, percent,
    hasBaseline: geometry.hasBaseline, target: geometry.target, targetY: geometry.targetY,
    breakEven: geometry.breakEven, zeroY: geometry.zeroY, symbol: geometry.symbol,
    min: geometry.min, max: geometry.max, yTicks: geometry.yTicks, primary: geometry.primary,
    basePts: geometry.basePts, primaryPath: geometry.primaryPath, basePath: geometry.basePath,
    bandPath: geometry.bandPath, preBandPath: geometry.preBandPath, postBandPath: geometry.postBandPath,
    baseValue, areaPath: geometry.areaPath, end: geometry.end,
    cursor: index === null ? null : (geometry.primary[index] ?? null),
    baseCursor: index === null ? null : (geometry.basePts[index] ?? null),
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
