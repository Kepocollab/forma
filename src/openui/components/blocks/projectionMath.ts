import { clamp, formatNumber } from "../../format";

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
  primaryPath: string;
  basePath: string;
  bandPath: string;
  areaPath: string;
  end: PlotPoint | null;
  cursor: PlotPoint | null;
  baseCursor: PlotPoint | null;
}

export const VIEW_W = 600;
export const VIEW_H = 160;
export const PLOT_L = 52;
export const PLOT_R = 586;
export const PLOT_T = 12;
export const PLOT_B = 146;

/** Format compact Y-axis ticks ("48.2k", "50k") with trailing ".0" stripped. */
export function compactAmount(value: number, decimals = 1): string {
  const abs = Math.abs(value);
  const text =
    abs >= 1_000_000
      ? `${formatNumber(abs / 1_000_000, decimals)}M`
      : abs >= 1_000
        ? `${formatNumber(abs / 1_000, decimals)}k`
        : formatNumber(abs, decimals);
  return text.replace(/\.0+(?=[kM]?$)/, "");
}

/** Exact integer grouping or trimmed 2-decimal precision for hero readouts. */
export function preciseAmount(value: number): string {
  const abs = Math.abs(value);
  const text = Number.isInteger(abs)
    ? formatNumber(abs)
    : formatNumber(abs, 2).replace(/0+$/, "").replace(/\.$/, "");
  return `${value < 0 ? "-" : ""}${text}`;
}

function niceStep(span: number): number {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const rough = span / 2;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  const factor =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return factor * magnitude;
}

/** Snap domain to clean 2-interval ticks without inventing negative ticks for >= 0 data. */
export function computeDomain(values: number[]): { min: number; max: number } {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { min: 0, max: 1 };
  let lo = Math.min(...finite);
  let hi = Math.max(...finite);
  if (hi - lo < 1e-9) {
    const pad = Math.max(Math.abs(hi) * 0.2, 1);
    lo = lo >= 0 ? 0 : lo - pad;
    hi += pad;
  }
  const margin = (hi - lo) * 0.06;
  const rawMin = lo >= 0 && lo <= (hi - lo) * 0.25 ? 0 : lo - margin;
  const step = niceStep(hi + margin - Math.max(0, rawMin));
  const snap = (v: number) => Number(v.toPrecision(12));
  const min = lo >= 0 ? Math.max(0, snap(Math.floor(rawMin / step) * step)) : snap(Math.floor((lo - margin) / step) * step);
  const max = snap(Math.ceil((hi + margin) / step) * step);
  return { min, max: max <= min ? min + step : max };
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
  const { min, max } = computeDomain([
    ...values,
    ...(baseline ?? []),
    ...(target === null ? [] : [target]),
  ]);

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
