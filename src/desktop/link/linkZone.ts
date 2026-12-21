/**
 * One rule decides both what the window shows and what a drop does: if the surface is
 * swelling under the avatar, letting go links. It is computed from where the avatar's
 * body really is (it hangs and lags behind the pointer), never from the pointer alone.
 */
import type { Point, WinBox } from "./linkTypes";

/** Body centre up to this far above the top edge starts the swell. */
export const REACH_ABOVE = 110;
/** …and down to this far below it (the avatar overlapping the title bar). */
export const REACH_BELOW = 34;
/** Past the side edges, still on the surface: the body is round, the corners forgiving. */
export const REACH_SIDE = 26;
/** Once swelling, it holds a little longer: no flicker on the border. */
export const HOLD = 18;
/** A swell this high is visible: dropping still links even if the avatar just slipped out. */
export const VISIBLE_SWELL = 2.5;

/** Is the avatar's body over the window's surface? `holding` widens the zone (hysteresis). */
export function overSurface(body: Point, box: WinBox, holding: boolean): boolean {
  const m = holding ? HOLD : 0;
  return body.x >= box.x - REACH_SIDE - m && body.x <= box.x + box.w + REACH_SIDE + m
    && body.y >= box.y - REACH_ABOVE - m && body.y <= box.y + REACH_BELOW + m;
}

/** Where a latched drop lands: the pointer x, kept on the window's top edge. */
export function latchX(x: number, box: WinBox): number {
  const safeW = Math.max(0, box.w);
  const safeX = Number.isFinite(x) ? x : box.x;
  return Math.min(box.x + safeW, Math.max(box.x, safeX));
}

/**
 * Active drag target resolver: continuously follows whichever window is currently under the
 * avatar (never permanently locking onto a window after the user drags past it), while still
 * refusing to re-target a blocked window that was just pulled off in this drag.
 */
export function latchWindow(_latched: string | null, candidate: string | null, blocked: string | null): string | null {
  return candidate && candidate !== blocked ? candidate : null;
}

/** What a drop does: link when the swell is up or still visibly there. */
export function dropLinks(swelling: boolean, swellHeight: number, armed: boolean): boolean {
  return armed && (swelling || swellHeight > VISIBLE_SWELL);
}
