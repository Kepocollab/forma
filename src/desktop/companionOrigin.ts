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
  readonly left?: number;
  readonly right?: number;
  readonly bottom: number;
  readonly exactBottom?: boolean;
  readonly radius?: number;
}

const TOAST_SELECTOR = '.forma-toast:not([data-closing="true"]), .oui-sheet:not([data-closing="true"])';

function isValidAvoidBox(box: AvoidBox): boolean {
  return Number.isFinite(box.left) && Number.isFinite(box.top)
    && Number.isFinite(box.right) && Number.isFinite(box.bottom)
    && box.right - box.left > 2 && box.bottom - box.top > 2;
}

/** Reads live bounding boxes of visible non-closing toasts and code sheets so Trait and Ask… clear them cleanly. */
export function readActiveToastRects(): AvoidBox[] {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return [];
  const gcs = typeof getComputedStyle === "function" ? getComputedStyle : null;
  const out: AvoidBox[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(TOAST_SELECTOR)) {
    if (gcs) {
      const st = gcs(el);
      if (st.display === "none" || st.visibility === "hidden") continue;
    }
    const r = el.getBoundingClientRect();
    const box: AvoidBox = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    if (isValidAvoidBox(box)) out.push(box);
  }
  return out;
}

function hitsBoxInclusive(spot: ScreenSpot, box: AvoidBox, pad: number): boolean {
  return spot.x >= box.left - pad && spot.x <= box.right + pad
    && spot.y >= box.top - pad && spot.y <= box.bottom + pad;
}

function spotBoxOverlapArea(spot: ScreenSpot, r: number, box: AvoidBox, pad: number): number {
  const half = Math.ceil(Math.max(0, r)) + pad;
  const ow = Math.min(spot.x + half, box.right) - Math.max(spot.x - half, box.left);
  const oh = Math.min(spot.y + half, box.bottom) - Math.max(spot.y - half, box.top);
  return ow > 0 && oh > 0 ? ow * oh : 0;
}

/** True when an orb centered at `spot` with `radius` comes within `extraPad` px of `avoidRect`. */
export function spotHitsAvoidRect(
  spot: ScreenSpot,
  avoidRect: AvoidBox | null,
  radius: number,
  extraPad = 12,
): boolean {
  if (!avoidRect) return false;
  return hitsBoxInclusive(spot, avoidRect, Math.ceil(Math.max(0, radius)) + extraPad);
}

/** Resolves DesktopCompanion's resting spot, nudging cleanly outside `avoidRect` and active toasts when unlinked. */
export function resolveCompanionCenter(
  origin: ScreenSpot,
  vp: { w: number; h: number },
  avoidRect: AvoidBox | null,
  linkActive: boolean,
  margins?: AvoidMargins,
): ScreenSpot {
  const mobile = vp.w <= 639;
  const r = margins?.radius ?? (mobile ? 26 : 30);
  const bottomClear = margins ? (margins.exactBottom ? margins.bottom : Math.max(margins.bottom, mobile ? 82 : Math.ceil(r) + 56)) : (mobile ? 82 : 108);
  const mLeft = margins ? (margins.left ?? margins.side) : (mobile ? 38 : 48);
  const mRight = margins ? (margins.right ?? margins.side) : (mobile ? 38 : 64);
  const raw = margins && !linkActive
    ? clampSpotToViewport(origin, vp, { top: margins.top, left: margins.left, right: margins.right, side: margins.side, bottom: bottomClear })
    : clampCompanionOrigin(origin, vp);
  if (linkActive) return raw;
  const activeAvoid = avoidRect && isValidAvoidBox(avoidRect) ? avoidRect : null;
  const toasts = readActiveToastRects();
  if (!activeAvoid && toasts.length === 0) return raw;
  const minClear = Math.ceil(r) + 12, strictClear = minClear + 1;
  const pad = margins ? Math.ceil(r) + 24 : 56;
  const gap = margins ? pad + 10 : 72;
  const hitsToasts = (p: ScreenSpot) => toasts.some((t) => hitsBoxInclusive(p, t, minClear));
  const hitsAvoid = (p: ScreenSpot, pPad: number) => Boolean(activeAvoid && hitsBoxInclusive(p, activeAvoid, pPad));
  if (!hitsAvoid(raw, pad) && !hitsToasts(raw)) return raw;

  const minX = mLeft;
  const maxX = Math.max(minX, vp.w - mRight);
  const minY = margins ? margins.top : (mobile ? 44 : 88);
  const maxY = Math.max(minY, vp.h - bottomClear);
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, Math.round(x)));
  const clampY = (y: number) => Math.min(maxY, Math.max(minY, Math.round(y)));
  const inBounds = (p: ScreenSpot) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;

  if (activeAvoid && hitsAvoid(raw, pad)) {
    const sideY = clampY(activeAvoid.top + (margins ? r + 16 : 56));
    const prefCands: ScreenSpot[] = [];
    if (activeAvoid.right + gap <= maxX) prefCands.push({ x: Math.min(maxX, Math.round(activeAvoid.right + gap)), y: sideY });
    if (activeAvoid.left - gap >= minX) prefCands.push({ x: Math.max(minX, Math.round(activeAvoid.left - gap)), y: sideY });
    if (activeAvoid.bottom + minClear <= maxY) {
      prefCands.push({ x: maxX, y: mobile ? maxY : Math.min(maxY, Math.round(activeAvoid.bottom + minClear)) });
    }
    if (activeAvoid.top - minClear >= minY) {
      prefCands.push({ x: clampX(activeAvoid.right - r), y: Math.round(activeAvoid.top - minClear) });
    }
    for (const c of prefCands) {
      if (inBounds(c) && !hitsToasts(c)) return c;
    }
  }

  const cands: ScreenSpot[] = [{ x: maxX, y: maxY }, { x: minX, y: maxY }, { x: maxX, y: minY }, { x: minX, y: minY }];
  if (activeAvoid) {
    const sideY = clampY(activeAvoid.top + (margins ? r + 16 : 56));
    const midY = clampY((activeAvoid.top + activeAvoid.bottom) / 2);
    const midX = clampX((activeAvoid.left + activeAvoid.right) / 2);
    const xR = Math.ceil(activeAvoid.right + strictClear), xL = Math.floor(activeAvoid.left - strictClear);
    const yB = Math.ceil(activeAvoid.bottom + strictClear), yT = Math.floor(activeAvoid.top - strictClear);
    for (const y of [sideY, maxY, midY, clampY(raw.y), minY]) cands.push({ x: xR, y }, { x: xL, y });
    const xs = [maxX, clampX(raw.x), midX, minX];
    for (const t of toasts) xs.push(Math.floor(t.left - strictClear), Math.ceil(t.right + strictClear));
    for (const x of xs) cands.push({ x, y: yB }, { x, y: maxY }, { x, y: yT }, { x, y: minY });
  }
  for (const t of toasts) {
    cands.push(
      { x: Math.floor(t.left - strictClear), y: clampY(raw.y) },
      { x: Math.ceil(t.right + strictClear), y: clampY(raw.y) },
      { x: clampX(raw.x), y: Math.floor(t.top - strictClear) },
      { x: clampX(raw.x), y: Math.ceil(t.bottom + strictClear) },
    );
  }
  const corridorBias = (p: ScreenSpot): number => {
    if (!activeAvoid) return 0;
    if (p.y >= activeAvoid.bottom + minClear) return -28;
    if (p.x >= activeAvoid.right + minClear || p.x <= activeAvoid.left - minClear) return -18;
    return 0;
  };
  let bestClear: ScreenSpot | null = null, bestScore = Number.POSITIVE_INFINITY;
  for (const c of cands) {
    if (!inBounds(c) || hitsAvoid(c, minClear) || hitsToasts(c)) continue;
    const score = Math.hypot(c.x - raw.x, c.y - raw.y) + corridorBias(c);
    if (score < bestScore) { bestScore = score; bestClear = c; }
  }
  if (bestClear) return bestClear;

  let best: ScreenSpot = { x: maxX, y: maxY }, bestPenalty = Number.POSITIVE_INFINITY;
  for (const c of cands) {
    if (!inBounds(c)) continue;
    const avoidPen = activeAvoid ? spotBoxOverlapArea(c, r, activeAvoid, 12) * 2 : 0;
    const toastPen = toasts.reduce((sum, t) => sum + spotBoxOverlapArea(c, r, t, 12), 0);
    const pen = avoidPen + toastPen + corridorBias(c) * 0.1 + Math.hypot(c.x - maxX, c.y - maxY) * 0.01;
    if (pen < bestPenalty) { bestPenalty = pen; best = c; }
  }
  return best;
}

/** Clamps a live companion spot inside safe viewport margins (prevents off-screen post-resize drift). */
export function clampSpotToViewport(spot: ScreenSpot, vp: { w: number; h: number }, m: AvoidMargins): ScreenSpot {
  const mLeft = m.left ?? m.side;
  const mRight = m.right ?? m.side;
  return {
    x: Math.min(Math.max(spot.x, mLeft), Math.max(mLeft, vp.w - mRight)),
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
