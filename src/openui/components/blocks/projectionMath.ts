import { clamp } from "../../format";

export interface PlotPoint {
  x: number;
  y: number;
}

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
  symbol: string;
  min: number;
  max: number;
  primary: PlotPoint[];
  basePts: PlotPoint[];
  yTicks: number[];
  primaryPath: string;
  basePath: string;
  bandPath: string;
  areaPath: string;
  end: PlotPoint | null;
  cursor: PlotPoint | null;
  baseCursor: PlotPoint | null;
}

export const VIEW_W = 600;
export const VIEW_H = 196;
export const PLOT_L = 52;
export const PLOT_R = 588;
export const PLOT_T = 18;
export const PLOT_B = 176;

export interface Domain {
  min: number;
  max: number;
  yTicks: number[];
}

const NICE_FACTORS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

function niceSteps(span: number): number[] {
  if (!Number.isFinite(span) || span <= 0) return [1];
  const exp = Math.floor(Math.log10(span)) - 1;
  const steps: number[] = [];
  for (let e = exp; e <= exp + 2; e += 1) {
    for (const factor of NICE_FACTORS) steps.push(Number((factor * 10 ** e).toPrecision(12)));
  }
  return steps;
}

type DomainCandidate = { min: number; max: number; intervals: number };

/**
 * Snap the Y domain to clean ticks with tight headroom over the data peak:
 * prefer 3-4 intervals whose max is the smallest clean step covering the peak.
 */
export function computeDomain(values: number[]): Domain {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { min: 0, max: 1, yTicks: [0, 0.5, 1] };
  const dataLo = Math.min(...finite);
  const dataHi = Math.max(...finite);
  const flat = dataHi - dataLo < 1e-9;
  const pad = flat ? Math.max(Math.abs(dataHi) * 0.16, 1) : 0;
  const lo = flat ? Math.max(0, dataLo - pad) : dataLo;
  const hi = flat ? dataHi + pad : dataHi;
  const span = hi - lo;
  const keepZero = lo <= 0 || span / Math.max(Math.abs(hi), 1e-9) >= 0.7;
  const snap = (v: number) => Number(v.toPrecision(12));
  const topTarget = hi + span * 0.02;
  let best: DomainCandidate | null = null;
  for (const step of niceSteps(span)) {
    const min = keepZero && lo >= 0 ? 0 : snap(Math.floor((keepZero ? lo - span * 0.08 : lo) / step) * step);
    const intervals = Math.ceil((topTarget - min) / step - 1e-9);
    if (intervals < 1 || intervals > 8) continue;
    const candidate: DomainCandidate = { min, max: snap(min + intervals * step), intervals };
    const group = intervals >= 3 && intervals <= 4 ? 0 : 1;
    const bestGroup = best !== null && best.intervals >= 3 && best.intervals <= 4 ? 0 : 1;
    const tie = best !== null && Math.abs(candidate.max - best.max) <= 1e-9 && intervals < best.intervals;
    if (best === null || group < bestGroup || (group === bestGroup && (candidate.max < best.max - 1e-9 || tie))) {
      best = candidate;
    }
  }
  if (!best) return { min: snap(lo), max: snap(hi), yTicks: [snap(lo), snap(hi)] };
  const yTicks = Array.from({ length: best.intervals + 1 }, (_, i) =>
    snap(best.min + (best.max - best.min) * (i / best.intervals)),
  );
  return { min: best.min, max: best.max, yTicks };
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

/**
 * Scrub-invariant SVG geometry for ProjectionChart: sanitized values, domain,
 * plot coordinates, spline paths and endpoints. Computed once per series/
 * baseline/target/symbol change, never per pointer frame.
 */
export interface ProjectionGeometry {
  values: number[];
  baseline: number[] | null;
  last: number;
  count: number;
  hasBaseline: boolean;
  target: number | null;
  targetY: number | null;
  symbol: string;
  min: number;
  max: number;
  yTicks: number[];
  primary: PlotPoint[];
  basePts: PlotPoint[];
  primaryPath: string;
  basePath: string;
  bandPath: string;
  areaPath: string;
  end: PlotPoint | null;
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

  return {
    values,
    baseline,
    last,
    count: values.length,
    hasBaseline: baseline !== null,
    target,
    targetY: target === null ? null : yAt(target),
    symbol,
    min,
    max,
    yTicks: domain.yTicks,
    primary,
    basePts,
    primaryPath: primary.length > 1 ? smoothCurvePath(primary) : "",
    basePath: basePts.length > 0 ? smoothCurvePath(basePts) : "",
    bandPath: band,
    areaPath: area,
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
  const delta = value - reference;
  const percent = reference === 0 ? null : (delta / Math.abs(reference)) * 100;

  return {
    last,
    index,
    count: geometry.count,
    value,
    delta,
    percent,
    hasBaseline: geometry.hasBaseline,
    target: geometry.target,
    targetY: geometry.targetY,
    symbol: geometry.symbol,
    min: geometry.min,
    max: geometry.max,
    yTicks: geometry.yTicks,
    primary: geometry.primary,
    basePts: geometry.basePts,
    primaryPath: geometry.primaryPath,
    basePath: geometry.basePath,
    bandPath: geometry.bandPath,
    areaPath: geometry.areaPath,
    end: geometry.end,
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
