/**
 * Cover-time prewarm helpers for the native overlay. The desktop stage is mounted while the
 * opaque app-snapshot curtain still covers the window, so Trait's SVG filters, its actor setup
 * and the dock DOM rasterize under the cover; the twin flame then reveals an already-painted
 * stage and the burn→open handoff only flips props (no React mount at all).
 */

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

/** Half-extent around Trait's home center covering the resting body, props and small accessories. */
export const TRAIT_MASK_RADIUS = 92;

export function prefersStageReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Clip-path for the prewarmed companion layer, or null when the snapshot cover already hides
 * the whole Trait (the usual centered app window), and when the paper fallback covers the full
 * viewport. On wide displays the cover rect can end left of the bottom-right home spot: clipping
 * to that rect keeps Trait out of the transparent margin until the stage actually opens.
 */
export function prewarmTraitClip(
  coverRect: WarmCoverRect | null,
  viewport: WarmViewport,
  center: { readonly x: number; readonly y: number },
): string | null {
  if (!coverRect) return null;
  const coversX = center.x - TRAIT_MASK_RADIUS >= coverRect.x
    && center.x + TRAIT_MASK_RADIUS <= coverRect.x + coverRect.w;
  const coversY = center.y - TRAIT_MASK_RADIUS >= coverRect.y
    && center.y + TRAIT_MASK_RADIUS <= coverRect.y + coverRect.h;
  if (coversX && coversY) return null;
  const clampX = (n: number): number => Math.min(viewport.w, Math.max(0, Math.round(n)));
  const clampY = (n: number): number => Math.min(viewport.h, Math.max(0, Math.round(n)));
  const left = clampX(coverRect.x);
  const top = clampY(coverRect.y);
  const right = clampX(viewport.w - (coverRect.x + coverRect.w));
  const bottom = clampY(viewport.h - (coverRect.y + coverRect.h));
  return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
}
