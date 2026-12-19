/**
 * Shared math for the Aurora theme transition: night falls from the top as a
 * draped curtain that pours out of the toggle, dawn rises from the bottom.
 * Pure functions so the view-transition clip, the ribbon overlay and the RGB
 * lattice stars all read the exact same leading edge.
 */
export type Rgb = readonly [number, number, number];

export const AURORA_MS = 1050;
export const SKY_TAIL_MS = 2300;
export const NIGHT_RIBBONS: readonly Rgb[] = [[87, 184, 148], [108, 180, 217], [232, 116, 120]];
export const DAWN_RIBBONS: readonly Rgb[] = [[233, 168, 76], [232, 116, 120], [226, 130, 94]];

export interface AuroraField {
  readonly w: number;
  readonly h: number;
  /** Horizontal origin of the drape (the toggle's x). */
  readonly ox: number;
  /** true: night falls from the top; false: dawn rises from the bottom. */
  readonly toDark: boolean;
  readonly phases: readonly [number, number, number];
}

/** A round front instead of the curtain: the intro snap's shockwave. */
export interface AuroraRing {
  /** Viewport px. */
  readonly x: number;
  readonly y: number;
  /** Radius `t` ms after `born` (negative while the wave has not left yet). */
  readonly radius: (t: number) => number;
  /** When the front starts moving and when it has crossed the screen, ms after `born`. */
  readonly startMs: number;
  readonly endMs: number;
}

export interface AuroraSky extends AuroraField {
  /** performance.now() when the front started (curtain) or the snap landed (ring). */
  readonly born: number;
  readonly ring?: AuroraRing;
}

/** Tells the RGB lattice a sky is running (curtain switch or snap ring). */
export const AURORA_SKY_EVENT = "forma:aurora-sky";

/** [start, end] of the moving front, in ms after `born`. */
export function frontSpan(sky: AuroraSky): readonly [number, number] {
  return sky.ring ? [sky.ring.startMs, sky.ring.endMs] : [0, AURORA_MS];
}

/** Starts a sky on the RGB lattice. */
export function startSky(sky: AuroraSky): void {
  setActiveSky(sky);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(AURORA_SKY_EVENT));
}

const OVERSHOOT = 160;
const CLIP_STEP = 48;
const CLIP_FRAMES = 32;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeInOutCubic = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/** Distance in px from the leading screen edge to the curtain front at column x, time t (ms). */
export function curtainDepth(f: AuroraField, x: number, t: number): number {
  const p = clamp01(t / AURORA_MS);
  const e = easeInOutCubic(p);
  const nx = Math.abs(x - f.ox) / f.w;
  const wob = Math.sin(Math.PI * Math.min(1, p * 1.05));
  const drape = e * (f.h + OVERSHOOT) - (1 - e) ** 1.4 * f.h * 1.15 * nx ** 1.15;
  const ripple = 12 * Math.sin(x * 0.012 + t * 0.0026 + f.phases[0]) + 7 * Math.sin(x * 0.029 - t * 0.0041 + f.phases[1]);
  return drape + ripple * wob;
}

/** Maps a curtain depth to a viewport y (flipped for the rising dawn). */
export function depthToY(f: AuroraField, depth: number): number {
  return f.toDark ? depth : f.h - depth;
}

export interface ClipOptions {
  /** Clip to the region the old theme still owns instead of the new one. */
  readonly invert?: boolean;
  /** Top-left of the clipped box in viewport px (paths are box-relative). */
  readonly dx?: number;
  readonly dy?: number;
}

/** CSS `path()` covering the region the new theme already owns at time t (or the rest, inverted). */
export function curtainClipPath(f: AuroraField, t: number, o: ClipOptions = {}): string {
  const dx = o.dx ?? 0, dy = o.dy ?? 0;
  const edge = depthToY(f, o.invert ? f.h + OVERSHOOT + 240 : -30) - dy;
  const n = Math.ceil((f.w + 16) / CLIP_STEP);
  let d = "";
  for (let i = 0; i <= n; i++) {
    const x = -8 + i * CLIP_STEP;
    d += `${i === 0 ? "M" : "L"}${(x - dx).toFixed(1)} ${(depthToY(f, curtainDepth(f, x, t)) - dy).toFixed(1)}`;
  }
  const xEnd = -8 + n * CLIP_STEP - dx, xStart = -8 - dx;
  return `path("${d}L${xEnd.toFixed(1)} ${edge.toFixed(1)}L${xStart.toFixed(1)} ${edge.toFixed(1)}Z")`;
}

/** Linear-interpolable keyframes (same command list every frame) for one view-transition layer. */
export function curtainKeyframes(f: AuroraField, o: ClipOptions = {}, frames = CLIP_FRAMES): Keyframe[] {
  const out: Keyframe[] = [];
  for (let k = 0; k <= frames; k++) {
    out.push({ offset: k / frames, clipPath: curtainClipPath(f, (k / frames) * AURORA_MS, o) });
  }
  return out;
}

export function skyLifetime(sky: AuroraSky): number {
  return frontSpan(sky)[1] + (sky.toDark ? SKY_TAIL_MS : 320);
}

let activeSky: AuroraSky | null = null;

export function setActiveSky(sky: AuroraSky | null): void {
  activeSky = sky;
}

/** The running transition, if any (read by the RGB lattice when it mounts mid-transition). */
export function getActiveSky(now: number): AuroraSky | null {
  if (activeSky && now - activeSky.born > skyLifetime(activeSky)) activeSky = null;
  return activeSky;
}
