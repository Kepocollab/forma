import type { TraitMemeKind } from "./memeTrigger";

export interface TraitSpot {
  readonly cx: number;
  readonly cy: number;
  readonly diameter: number;
}

export interface MemeStageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly pxPerUnit: number;
  readonly heroOriginX: number;
  readonly heroOriginY: number;
  readonly shiftX: number;
  readonly shiftY: number;
  readonly heroDiameterPx: number;
  readonly startScale: number;
  readonly anchorCx: number;
  readonly anchorCy: number;
}

const VIEW_W = 600;
const VIEW_H = 375;
const HERO_UNIT_DIAMETER = 86;
const VIEWPORT_PAD = 8;

export const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));

export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;

export const invLerp = (a: number, b: number, v: number): number =>
  clamp((v - a) / (b - a), 0, 1);

export const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

export const easeOutCubic = (t: number): number =>
  1 - Math.pow(1 - clamp(t, 0, 1), 3);

export const easeInCubic = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * c;
};

export const easeInOutCubic = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};

export const easeOutBack = (t: number, s = 1.70158): number => {
  const c = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * c * c * c + s * c * c;
};

export function rngSeed(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Computes the fixed 600x375 overlay box so the hero circle (r = 43, diameter = 86 SVG units)
 * matches Trait's exact live pixel diameter at scale = startScale, clamped cleanly inside the viewport.
 */
export function computeMemeStageBox(
  kind: TraitMemeKind,
  spot: TraitSpot,
  vp: { w: number; h: number },
): MemeStageBox {
  const safeW = Math.max(VIEWPORT_PAD * 2 + 1, vp.w);
  const safeH = Math.max(VIEWPORT_PAD * 2 + 1, vp.h);
  const safeDiameter = Math.max(16, spot.diameter);

  const pxPerUnit = Math.min(
    safeDiameter / HERO_UNIT_DIAMETER,
    (safeW - VIEWPORT_PAD * 2) / VIEW_W,
    (safeH - VIEWPORT_PAD * 2) / VIEW_H,
  );
  const width = VIEW_W * pxPerUnit;
  const height = VIEW_H * pxPerUnit;
  const heroOriginX = 300;
  const heroOriginY = kind === "mog" ? 172 : kind === "tung" ? 166 : 156;

  const idealLeft = spot.cx - heroOriginX * pxPerUnit;
  const idealTop = spot.cy - heroOriginY * pxPerUnit;
  const maxLeft = Math.max(VIEWPORT_PAD, safeW - width - VIEWPORT_PAD);
  const maxTop = Math.max(VIEWPORT_PAD, safeH - height - VIEWPORT_PAD);

  const left = clamp(idealLeft, VIEWPORT_PAD, maxLeft);
  const top = clamp(idealTop, VIEWPORT_PAD, maxTop);
  const shiftX = (spot.cx - left) / pxPerUnit - heroOriginX;
  const shiftY = (spot.cy - top) / pxPerUnit - heroOriginY;
  const heroDiameterPx = HERO_UNIT_DIAMETER * pxPerUnit;
  const startScale = heroDiameterPx > 0 ? safeDiameter / heroDiameterPx : 1;

  return {
    left,
    top,
    width,
    height,
    pxPerUnit,
    heroOriginX,
    heroOriginY,
    shiftX,
    shiftY,
    heroDiameterPx,
    startScale,
    anchorCx: spot.cx,
    anchorCy: spot.cy,
  };
}
