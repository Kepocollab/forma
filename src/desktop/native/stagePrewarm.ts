/**
 * Cover-time prewarm helpers for the native overlay. The desktop stage is mounted while the
 * opaque app-snapshot curtain still covers the window, so Trait's SVG filters, its actor setup
 * and the dock DOM rasterize under the cover; the twin flame then reveals an already-painted
 * stage and the burn→open handoff only flips props (no React mount at all).
 */

import { readZoom, ZOOM_STEPS } from "@/components/companion/trait/avatarZoom";
import { computeTraitSafeMargins } from "@/components/companion/trait/traitBounds";

export interface WarmCoverRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface WarmViewport {
  readonly w: number;
  readonly h: number;
}

const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1] ?? 1.45;

/** Worst-case half-extent (`>= 116px` at `zoom = 1.45`) derived from `computeTraitSafeMargins`. */
export const TRAIT_MASK_RADIUS = computeTraitSafeMargins(28 * MAX_ZOOM, { head: "max", hand: "max" }, 0, true).side;

export function prefersStageReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Clip-path for the prewarmed companion layer, or null when the snapshot cover already hides
 * the whole Trait (derived from live zoom & outfit via `computeTraitSafeMargins`).
 */
export function prewarmTraitClip(
  coverRect: WarmCoverRect | null,
  viewport: WarmViewport,
  center: { readonly x: number; readonly y: number },
): string | null {
  if (!coverRect) return null;
  const baseRadius = viewport.w <= 639 ? 26 : 30;
  const m = computeTraitSafeMargins(baseRadius * readZoom(), undefined, 0, true);
  const coversX = center.x - m.left >= coverRect.x
    && center.x + m.right <= coverRect.x + coverRect.w;
  const coversY = center.y - m.top >= coverRect.y
    && center.y + m.bottom <= coverRect.y + coverRect.h;
  if (coversX && coversY) return null;
  const clampX = (n: number): number => Math.min(viewport.w, Math.max(0, Math.round(n)));
  const clampY = (n: number): number => Math.min(viewport.h, Math.max(0, Math.round(n)));
  const left = clampX(coverRect.x);
  const top = clampY(coverRect.y);
  const right = clampX(viewport.w - (coverRect.x + coverRect.w));
  const bottom = clampY(viewport.h - (coverRect.y + coverRect.h));
  return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
}
