/**
 * Where a burn starts and where embers land later. Coordinates are shader
 * uv (y up); distances are in screen heights.
 */
export type Vec2 = readonly [number, number];

export interface BurnPlan {
  ig0: Vec2;
  ig1: Vec2;
  ig2: Vec2;
  delays: Vec2;
  seed: number;
}

/** Front value when the spark is struck; the first hole opens at 0. */
export const BURN_FROM = -0.04;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export interface BurnPlanOptions {
  twin?: boolean;
}

export function planBurn(x: number, y: number, width: number, height: number, seed = Math.random() * 9, options?: BurnPlanOptions): BurnPlan {
  const ax = width / Math.max(1, height);
  const ig0: Vec2 = [clamp01(x / Math.max(1, width)), clamp01(1 - y / Math.max(1, height))];
  const right = ig0[0] > 0.5;
  const top = ig0[1] > 0.5;
  const twin = options?.twin === true;
  const ig1: Vec2 = twin
    ? [clamp01(right ? 0.22 : 0.78), clamp01(top ? 0.34 : 0.66)]
    : [right ? 0.2 : 0.8, top ? 0.3 : 0.7];
  const ig2: Vec2 = [right ? 0.58 : 0.42, top ? 0.1 : 0.9];
  const dist = (p: Vec2, u: number, v: number) => Math.hypot((u - p[0]) * ax, v - p[1]);
  let far = 0;
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) far = Math.max(far, dist(ig0, u, v));
  const delays: Vec2 = twin ? [0.02, far * 0.42] : [far * 0.4, far * 0.58];
  return { ig0, ig1, ig2, delays, seed };
}

/** Past the last scrap the front keeps going this far, so flames and smoke leave the screen. */
export const BURN_TAIL = 0.24;

const SMOULDER = 0.07;

/**
 * Where the front is at `progress`, for a front that must reach `to`.
 * The spark smoulders for a beat (scorch grows under it), then the fire
 * spreads with a little acceleration as its perimeter grows.
 */
export function burnFront(from: number, to: number, progress: number): number {
  const p = clamp01(progress);
  if (p < SMOULDER) return from - 0.045 * (1 - p / SMOULDER);
  const q = (p - SMOULDER) / (1 - SMOULDER);
  return from + (to - from) * (0.42 * q + 0.58 * q * q);
}

/** The ignition spark: flares at once, then gives way to the flames. */
export function igniteGlow(progress: number): number {
  const p = clamp01(progress);
  return Math.min(1, p / 0.025) * (1 - clamp01((p - 0.06) / 0.14));
}
