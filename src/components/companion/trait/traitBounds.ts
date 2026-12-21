/**
 * Single source of truth for Trait's asymmetric visual safe envelope (body + headwear + hand tools
 * + Web Desktop 48px Taskbar) and 240 Hz wall-bounce / drag-clamping physics. Pure & DOM-safe.
 */
import { isNativeOverlay } from "@/desktop/native/shellEnv";
import { getTraitOutfit } from "./accessories/traitOutfitStore";
import { clamp } from "./traitPhysics";

export { isNativeOverlay };

export const DESKTOP_TASKBAR_H = 48;
export const MAX_THROW_SPEED = 2200;
export const WALL_BOUNCE = 0.36;
/** `.trait-svg` extends `1.395 * s = 2.79 * r` from center on every side; native overlay clamps to keep it unclipped. */
export const TRAIT_SVG_HALF_RATIO = 2.79;

export interface TraitOutfitExtent {
  readonly head?: string | null;
  readonly hand?: string | null;
}

export interface TraitBoundsRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface TraitSafeMargins {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  /** Symmetric fallback (`Math.max(left, right)`) for callers expecting a single horizontal margin. */
  readonly side: number;
  readonly radius: number;
}

export interface TraitSafeBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly margins: TraitSafeMargins;
}

export interface WallAxisResult {
  readonly v: number;
  readonly vel: number;
  readonly target: number;
  readonly hitSpeed: number;
}

export function isNativeShell(): boolean {
  return isNativeOverlay();
}

/** Resolves bottom chrome clearance for a Trait drag stage (`48px` on Web Desktop, `0` on Home & Native). */
export function resolveStageBottomChrome(stageEl: HTMLElement | null): number {
  if (stageEl?.dataset.nativeBounds === "true" || isNativeOverlay()) return 0;
  if (stageEl?.classList.contains("wd-desktop-companion-bounds")) return DESKTOP_TASKBAR_H;
  if (!stageEl && typeof document !== "undefined" && document.querySelector(".wd-taskbar") !== null) {
    return DESKTOP_TASKBAR_H;
  }
  return 0;
}

/** Returns measured simulated Web Desktop taskbar height (`48px` fallback) outside the native overlay. */
export function detectWebTaskbarBottom(): number {
  if (isNativeOverlay() || typeof document === "undefined") return 0;
  const bar = document.querySelector<HTMLElement>(".wd-taskbar");
  if (!bar) return 0;
  const h = Math.round(bar.getBoundingClientRect?.().height ?? 0);
  return h >= 24 ? h : DESKTOP_TASKBAR_H;
}

/**
 * Asymmetric viewport margins that keep Trait's full visual silhouette inside screen bounds across
 * zooms (`0.7x..1.45x`): wizard/chef hats extend `~1.91R` upward, hand tools extend `~2.09R` right.
 */
export function computeTraitSafeMargins(
  radius: number,
  outfit?: TraitOutfitExtent | null,
  bottomChrome = 0,
  fullFrame = isNativeShell(),
): TraitSafeMargins {
  const r = Math.max(16, Number.isFinite(radius) ? radius : 28);
  const o = outfit === undefined ? getTraitOutfit() : outfit;
  const hasHead = Boolean(o?.head);
  const hasHand = Boolean(o?.hand);
  const pad = 10;
  const frameFloor = fullFrame ? Math.ceil(r * TRAIT_SVG_HALF_RATIO) + 2 : 0;
  const top = Math.max(Math.ceil(r * (hasHead ? 2.02 : 1.18)) + pad, frameFloor);
  const left = Math.max(Math.ceil(r * (hasHead ? 1.24 : 1.18)) + pad, frameFloor);
  const right = Math.max(Math.ceil(r * (hasHand ? 2.12 : hasHead ? 1.38 : 1.18)) + pad, frameFloor);
  const bottom = Math.max(Math.ceil(r * 1.18) + pad, frameFloor) + Math.max(0, Number.isFinite(bottomChrome) ? bottomChrome : 0);
  return { top, left, right, bottom, side: Math.max(left, right), radius: r };
}

/**
 * Silhouette-only margins for a perched Trait: keeps head, hat, hand tools, and feet inside
 * the viewport without adding the empty transparent `.trait-svg` ring (`frameFloor`), so
 * top-flush macOS windows never push Trait 107..153 px down into browser/editor tabs.
 */
export function computePerchMargins(
  radius: number,
  outfit?: TraitOutfitExtent | null,
  bottomChrome = 0,
): TraitSafeMargins {
  return computeTraitSafeMargins(radius, outfit, bottomChrome, false);
}

/** Extra clearance above Trait's base box top (`cy - r`) required when headwear is equipped. */
export function headClearanceExtra(radius: number, outfit?: TraitOutfitExtent | null): number {
  const o = outfit === undefined ? getTraitOutfit() : outfit;
  if (!o?.head) return 0;
  return Math.ceil(Math.max(16, Number.isFinite(radius) ? radius : 28) * 0.96);
}

/** Computes the exact safe center rectangle for Trait inside `bounds`. */
export function computeSafeTraitBox(
  bounds: TraitBoundsRect,
  baseSize: number,
  zoom: number,
  outfit?: TraitOutfitExtent | null,
  bottomChrome = 0,
): TraitSafeBox {
  const z = clamp(Number.isFinite(zoom) && zoom > 0 ? zoom : 1, 0.7, 1.45);
  const s = Number.isFinite(baseSize) && baseSize > 8 ? baseSize : 56;
  const margins = computeTraitSafeMargins((s * z) / 2, outfit, bottomChrome);
  const w = Math.max(0, bounds.right - bounds.left);
  const h = Math.max(0, bounds.bottom - bounds.top);
  const cx = bounds.left + w / 2;
  const cy = bounds.top + h / 2;
  const fitX = w > margins.left + margins.right;
  const fitY = h > margins.top + margins.bottom;
  return {
    minX: fitX ? bounds.left + margins.left : cx,
    maxX: fitX ? bounds.right - margins.right : cx,
    minY: fitY ? bounds.top + margins.top : cy,
    maxY: fitY ? bounds.bottom - margins.bottom : cy,
    margins,
  };
}

export function clampPointToSafeBox(x: number, y: number, box: TraitSafeBox): { readonly x: number; readonly y: number } {
  const sx = Number.isFinite(x) ? x : (box.minX + box.maxX) / 2;
  const sy = Number.isFinite(y) ? y : (box.minY + box.maxY) / 2;
  return { x: clamp(sx, box.minX, box.maxX), y: clamp(sy, box.minY, box.maxY) };
}

export function capThrowVelocity(vx: number, vy: number, maxSpeed = MAX_THROW_SPEED): { readonly vx: number; readonly vy: number } {
  const sx = Number.isFinite(vx) ? vx : 0;
  const sy = Number.isFinite(vy) ? vy : 0;
  const speed = Math.hypot(sx, sy);
  if (speed <= maxSpeed || speed < 1e-6) return { vx: sx, vy: sy };
  const k = maxSpeed / speed;
  return { vx: sx * k, vy: sy * k };
}

/** Enforces a damped physical wall on `[min, max]` for a 240 Hz spring substep (zero off-screen flight). */
export function bounceWallAxis(
  v: number,
  vel: number,
  target: number,
  min: number,
  max: number,
  bounce = WALL_BOUNCE,
): WallAxisResult {
  let nv = v, nvel = vel, nt = clamp(target, min, max), hitSpeed = 0;
  if (nv < min) {
    nv = min;
    if (nvel < 0) { hitSpeed = -nvel; nvel = hitSpeed * bounce; }
  } else if (nv > max) {
    nv = max;
    if (nvel > 0) { hitSpeed = nvel; nvel = -hitSpeed * bounce; }
  }
  return { v: nv, vel: nvel, target: nt, hitSpeed };
}

/** Clamps a live screen-space body position inside `box` and reports active wall contact (`-1 | 0 | 1`). */
export function clampBodyToWall(
  absX: number,
  absY: number,
  box: TraitSafeBox,
): { readonly x: number; readonly y: number; readonly wallX: -1 | 0 | 1; readonly wallY: -1 | 0 | 1 } {
  let x = Number.isFinite(absX) ? absX : (box.minX + box.maxX) / 2;
  let y = Number.isFinite(absY) ? absY : (box.minY + box.maxY) / 2;
  let wallX: -1 | 0 | 1 = 0;
  let wallY: -1 | 0 | 1 = 0;
  if (x <= box.minX) { x = box.minX; wallX = -1; }
  else if (x >= box.maxX) { x = box.maxX; wallX = 1; }
  if (y <= box.minY) { y = box.minY; wallY = -1; }
  else if (y >= box.maxY) { y = box.maxY; wallY = 1; }
  return { x, y, wallX, wallY };
}
