/** Plot viewport geometry and Y-domain snapping for ProjectionChart. */

export const VIEW_W = 600;
export const VIEW_H = 168;
export const PLOT_L = 58;
export const PLOT_R = 588;
export const PLOT_T = 18;
export const PLOT_B = 148;

export interface Domain { min: number; max: number; yTicks: number[]; zeroY: number | null; }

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

/** Snap the Y domain to clean ticks with tight headroom: prefer 3 intervals (up to 4 when negative). */
export function computeDomain(values: number[]): Domain {
  const zeroYFor = (loBound: number, hiBound: number): number | null =>
    loBound < 0 && hiBound > 0 ? PLOT_T + (1 - (0 - loBound) / (hiBound - loBound || 1)) * (PLOT_B - PLOT_T) : null;
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { min: 0, max: 1, yTicks: [0, 0.5, 1], zeroY: null };
  const dataLo = Math.min(...finite);
  const dataHi = Math.max(...finite);
  const flat = dataHi - dataLo < 1e-9;
  const pad = flat ? Math.max(Math.abs(dataHi) * 0.16, 1) : 0;
  const lo = flat ? (dataLo < 0 ? dataLo - pad : Math.max(0, dataLo - pad)) : dataLo;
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
    const maxPref = lo < 0 ? 4 : 3;
    const group = intervals >= 3 && intervals <= maxPref ? 0 : 1;
    const bestGroup = best !== null && best.intervals >= 3 && best.intervals <= maxPref ? 0 : 1;
    const candSpan = candidate.max - candidate.min;
    const bestSpan = best !== null ? best.max - best.min : Infinity;
    const tie = best !== null && Math.abs(candSpan - bestSpan) <= 1e-9 && intervals < best.intervals;
    if (best === null || group < bestGroup || (group === bestGroup && (candSpan < bestSpan - 1e-9 || tie))) {
      best = candidate;
    }
  }
  if (!best) return { min: snap(lo), max: snap(hi), yTicks: [snap(lo), snap(hi)], zeroY: zeroYFor(snap(lo), snap(hi)) };
  const yTicks = Array.from({ length: best.intervals + 1 }, (_, i) =>
    snap(best.min + (best.max - best.min) * (i / best.intervals)),
  );
  return { min: best.min, max: best.max, yTicks, zeroY: zeroYFor(best.min, best.max) };
}
