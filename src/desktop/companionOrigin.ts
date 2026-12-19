/** Shared live screen-coordinate helpers so Trait never teleports across flame transitions. */

export interface ScreenSpot {
  readonly x: number;
  readonly y: number;
}

export interface AvoidBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Reads the live screen center of Trait's `.trait-body` (falling back to `.trait-slot` when body is 0×0). */
export function readLiveTraitCenter(selector = '[data-testid="forma-companion-orb"]'): ScreenSpot | null {
  if (typeof document === "undefined") return null;
  const slot = document.querySelector<HTMLElement>(selector);
  if (!slot) return null;
  const sr = slot.getBoundingClientRect();
  if (sr.width <= 4 || sr.height <= 4) return null;
  const body = slot.querySelector<HTMLElement>(".trait-body");
  const br = body?.getBoundingClientRect();
  if (br && (br.left !== 0 || br.top !== 0 || (sr.left === 0 && sr.top === 0))) {
    return { x: Math.round(br.left + br.width / 2), y: Math.round(br.top + br.height / 2) };
  }
  return { x: Math.round(sr.left + sr.width / 2), y: Math.round(sr.top + sr.height / 2) };
}

/** Reads the exact flex-centered Home `.fm-companion-stack` origin where `<FormaOrb>` remounts on exit. */
export function readHomeStackCenter(): ScreenSpot | null {
  if (typeof document === "undefined") return null;
  const stack = document.querySelector<HTMLElement>(".fm-companion-stack");
  if (!stack) return null;
  const r = stack.getBoundingClientRect();
  if (r.width <= 4) return null;
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

/** Clamps a companion origin cleanly inside safe viewport bounds. */
export function clampCompanionOrigin(p: ScreenSpot, vp: { w: number; h: number }): ScreenSpot {
  return {
    x: Math.min(Math.max(p.x, 48), Math.max(48, vp.w - 48)),
    y: Math.min(Math.max(p.y, 48), Math.max(48, vp.h - 88)),
  };
}

export interface AvoidMargins {
  readonly top: number;
  readonly side: number;
  readonly bottom: number;
  readonly radius?: number;
}

/** True when an orb centered at `spot` with `radius` comes within `extraPad` px of `avoidRect`. */
export function spotHitsAvoidRect(
  spot: ScreenSpot,
  avoidRect: AvoidBox | null,
  radius: number,
  extraPad = 12,
): boolean {
  if (!avoidRect) return false;
  const pad = Math.ceil(Math.max(0, radius)) + extraPad;
  return spot.x >= avoidRect.left - pad && spot.x <= avoidRect.right + pad
    && spot.y >= avoidRect.top - pad && spot.y <= avoidRect.bottom + pad;
}

/** Resolves DesktopCompanion's resting spot, nudging cleanly outside `avoidRect` when unlinked. */
export function resolveCompanionCenter(
  origin: ScreenSpot,
  vp: { w: number; h: number },
  avoidRect: AvoidBox | null,
  linkActive: boolean,
  margins?: AvoidMargins,
): ScreenSpot {
  const mobile = vp.w <= 639;
  const r = margins?.radius ?? (mobile ? 26 : 30);
  const bottomClear = margins ? Math.max(margins.bottom, mobile ? 82 : Math.ceil(r) + 56) : (mobile ? 82 : 108);
  const raw = margins && !linkActive
    ? clampSpotToViewport(origin, vp, { top: margins.top, side: margins.side, bottom: bottomClear })
    : clampCompanionOrigin(origin, vp);
  if (!avoidRect || linkActive) return raw;
  const pad = margins ? Math.ceil(r) + 24 : 56;
  const gap = margins ? pad + 10 : 72;
  const hits = raw.x >= avoidRect.left - pad && raw.x <= avoidRect.right + pad
    && raw.y >= avoidRect.top - pad && raw.y <= avoidRect.bottom + pad;
  if (!hits) return raw;
  const minX = margins ? margins.side : (mobile ? 38 : 48);
  const maxX = Math.max(minX, vp.w - (margins ? margins.side : (mobile ? 38 : 64)));
  const minY = margins ? margins.top : (mobile ? 44 : 88);
  const maxY = Math.max(minY, vp.h - bottomClear);
  const sideY = Math.min(maxY, Math.max(minY, Math.round(avoidRect.top + (margins ? r + 16 : 56))));
  if (avoidRect.right + gap <= maxX) return { x: Math.min(maxX, Math.round(avoidRect.right + gap)), y: sideY };
  if (avoidRect.left - gap >= minX) return { x: Math.max(minX, Math.round(avoidRect.left - gap)), y: sideY };
  const vertClear = Math.ceil(r) + 12;
  if (avoidRect.bottom + vertClear <= maxY) {
    return { x: maxX, y: mobile ? maxY : Math.min(maxY, Math.round(avoidRect.bottom + vertClear)) };
  }
  if (avoidRect.top - vertClear >= minY) {
    return { x: Math.min(maxX, Math.max(minX, Math.round(avoidRect.right - r))), y: Math.round(avoidRect.top - vertClear) };
  }
  return { x: maxX, y: maxY };
}

/** Clamps a live companion spot inside safe viewport margins (prevents off-screen post-resize drift). */
export function clampSpotToViewport(spot: ScreenSpot, vp: { w: number; h: number }, m: AvoidMargins): ScreenSpot {
  return {
    x: Math.min(Math.max(spot.x, m.side), Math.max(m.side, vp.w - m.side)),
    y: Math.min(Math.max(spot.y, m.top), Math.max(m.top, vp.h - m.bottom)),
  };
}

/** True while a notebook or tool draw owns or is about to own the Trait handoff lock. */
export function isAnyDrawActive(): boolean {
  if (typeof document === "undefined") return false;
  const ds = document.documentElement.dataset;
  return ds.formaNotebookDrawing === "true" || ds.formaOutilDrawing === "true"
    || Boolean(document.querySelector('.nb-board-box[data-drawing="true"], .outil-frame[data-draw-state="pending"], .outil-frame[data-draw-state="drawing"]'));
}
