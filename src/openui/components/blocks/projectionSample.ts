import type { PlotPoint } from "./projectionMath";

/** Same limited tangent as the SVG path. Both neighbours share the same sign. */
export function limitedSlope(before: number, after: number) {
  if (before * after <= 0) return 0;
  const avg = (before + after) / 2;
  return Math.sign(avg) * Math.min(Math.abs(avg), 3 * Math.min(Math.abs(before), Math.abs(after)));
}

/** Series are equally spaced. Evaluate one Hermite segment in constant time. */
export function sampleAt<T>(series: readonly T[], pos: number, read: (item: T) => number): number {
  const i = Math.floor(pos);
  if (!series.length || i < 0 || i >= series.length) return 0;
  const t = pos - i, a = read(series[i]!);
  if (t === 0 || i + 1 === series.length) return a;
  const b = read(series[i + 1]!), delta = b - a;
  const l = i === 0 ? delta : limitedSlope(a - read(series[i - 1]!), delta);
  const r = i + 2 >= series.length ? delta : limitedSlope(delta, read(series[i + 2]!) - b);
  return a + t * (l + t * (3 * delta - 2 * l - r + t * (l + r - 2 * delta)));
}

export function markerAt(series: readonly PlotPoint[], pos: number | null): PlotPoint | null {
  if (pos === null || series.length === 0) return null;
  const i = Math.floor(pos);
  const a = series[i]!, b = series[i + 1] ?? a;
  return { x: a.x + (b.x - a.x) * (pos - i), y: sampleAt(series, pos, point => point.y) };
}

export function readHorizon(label: string, fraction: number, lang: "fr" | "en" = "en"): string {
  const time = /(\d+(?:\.\d+)?)\s*[- ]?\s*(year|yr|month|mo|week|wk|day|an|ann[eé]e|mois|semaine|sem|jour|j)s?\b/i.exec(label);
  if (!time?.[2]) return (fraction * 100).toFixed(1) + "%";
  const token = time[2].toLowerCase();
  const fr = lang === "fr";
  const unit = /^[ya]/.test(token)
    ? (fr ? "An" : "Year")
    : token.startsWith("m")
      ? (fr ? "Mois" : "Month")
      : /^[ws]/.test(token)
        ? (fr ? "Semaine" : "Week")
        : (fr ? "Jour" : "Day");
  return unit + " " + (Number(time[1]) * fraction).toFixed(1);
}
