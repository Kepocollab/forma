/**
 * Geometry for the hostless liquid skin used on real OS windows.
 * Real windows cannot be DOM-scaled (no jelly): instead a thin liquid rim wraps
 * their whole frame, outside the clip that still removes the window interior.
 */

/** Outward offset (CSS px) of the liquid path when a real window is linked. */
export const REAL_RIM_LINKED = 3.2;
/** Outward offset while hovering a real window: the rim swells to invite the drop. */
export const REAL_RIM_HOVER = 4;
/** Share of the rim kept visible under a ripple trough, so the ring never breaks. */
export const REAL_RIM_FLOOR = 0.3;
/** Rim spring: quick swell, one small bounce on impact, then sleeps at rest. */
export const REAL_RIM_SPRING = { k: 320, c: 26 } as const;

/** Even-odd clip: the whole svg area minus the window's own rounded box. */
export function windowClipPath(w: number, h: number, r: number): string {
  return `M-60,-110H${w + 60}V${h + 60}H-60Z M${r},0H${w - r}A${r},${r} 0 0 1 ${w},${r}V${h - r}A${r},${r} 0 0 1 ${w - r},${h}H${r}A${r},${r} 0 0 1 0,${h - r}V${r}A${r},${r} 0 0 1 ${r},0Z`;
}

/** Effective rim offset: positive only for hostless (real) skips, never negative. */
export function realRim(hostless: boolean, rim: number): number {
  return hostless ? Math.max(0, rim) : 0;
}

/**
 * Outward displacement of the liquid path.
 * DOM windows only rise beyond their edges (exact previous behaviour);
 * real windows keep a continuous rim around the frame even in a ripple trough.
 */
export function realDisplacement(hostless: boolean, rim: number, rise: number): number {
  if (!hostless) return rise;
  const base = realRim(true, rim);
  const total = base + rise;
  return base > 0.05 ? Math.max(base * REAL_RIM_FLOOR, total) : total;
}
