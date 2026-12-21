/** Window geometry: first placement, launch origins and the minimise target. */
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";
import { computeTraitSafeMargins, isNativeOverlay } from "@/components/companion/trait/traitBounds";
import { readActiveToastRects } from "./companionOrigin";

export const TASKBAR_H = 48;
export const HANDLE_CLEAR = 74;
const nativeHandleBox = (vp: { w: number; h: number }): DesktopAvoidBox | null =>
  (isNativeOverlay() && vp.w > HANDLE_CLEAR && vp.h > HANDLE_CLEAR
    ? { left: vp.w - HANDLE_CLEAR, top: vp.h - HANDLE_CLEAR, right: vp.w, bottom: vp.h }
    : null);

/** Each desktop window owns a 4-slot z-band: z = window, z+1 = marks, z+2 = pins/card/dock, z+3 = headroom. */
let topWindowZ = 18;
export function nextWindowZ(floor = 0): number {
  topWindowZ = Math.max(topWindowZ, floor) + 4;
  return topWindowZ;
}
export function currentTopWindowZ(): number { return topWindowZ; }

export function initialWindows(fr: boolean): Record<DesktopAppId, DesktopWindowState> {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const chromeW = Math.max(460, Math.min(1000, vw - 80));
  const chromeH = Math.max(360, Math.min(660, vh - 108));
  const expW = Math.max(460, Math.min(920, vw - 96));
  const expH = Math.max(360, Math.min(590, vh - 120));
  const trashW = Math.max(280, Math.min(520, vw - 32));
  const trashH = Math.max(280, Math.min(390, vh - TASKBAR_H - 48));
  return {
    chrome: { id: "chrome", title: "Google Chrome", open: false, minimized: false, maximized: false, zIndex: 18, x: Math.max(108, Math.round((vw - chromeW) / 2) + 24), y: Math.max(24, Math.round((vh - TASKBAR_H - chromeH) / 2) - 10), width: chromeW, height: chromeH },
    explorer: { id: "explorer", title: fr ? "Explorateur de fichiers" : "File Explorer", open: false, minimized: false, maximized: false, zIndex: 14, x: Math.max(96, Math.round((vw - expW) / 2) - 20), y: Math.max(32, Math.round((vh - TASKBAR_H - expH) / 2) + 12), width: expW, height: expH },
    trash: { id: "trash", title: fr ? "Corbeille" : "Recycle Bin", open: false, minimized: false, maximized: false, zIndex: 10, x: Math.max(12, Math.round((vw - trashW) / 2)), y: Math.max(12, Math.round((vh - TASKBAR_H - trashH) / 2)), width: trashW, height: trashH },
  };
}

function centre(win: DesktopWindowState) {
  if (win.maximized) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  return { x: win.x + win.width / 2, y: win.y + win.height / 2 };
}

/** The window grows out of the icon or button that opened it. */
export function launchFrom(win: DesktopWindowState, from?: DOMRect | null): Pick<DesktopWindowState, "fromX" | "fromY" | "fromS"> {
  if (!from) return { fromX: 0, fromY: 18, fromS: 0.94 };
  const c = centre(win);
  return {
    fromX: Math.round(from.left + from.width / 2 - c.x),
    fromY: Math.round(from.top + from.height / 2 - c.y),
    fromS: 0.16,
  };
}

/** Taskbar button centre, relative to the window centre. */
export function dockTarget(win: DesktopWindowState): Pick<DesktopWindowState, "minX" | "minY"> {
  const c = centre(win);
  const targetY = window.innerHeight - TASKBAR_H / 2;
  const button = document.querySelector<HTMLElement>(`[data-tb-app="${win.id}"]`);
  if (!button) return { minX: 0, minY: Math.round(targetY - c.y) };
  const r = button.getBoundingClientRect();
  return { minX: Math.round(r.left + r.width / 2 - c.x), minY: Math.round(targetY - c.y) };
}

export interface DesktopAvoidBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function isValidBox(box: DesktopAvoidBox): boolean {
  return Number.isFinite(box.left) && Number.isFinite(box.top)
    && Number.isFinite(box.right) && Number.isFinite(box.bottom)
    && box.right > box.left && box.bottom > box.top;
}

/** Collects visible open desktop window bounds in ascending z-order, plus valid extra boxes. */
export function computeOpenWindowRects(
  windows: Record<DesktopAppId, DesktopWindowState>,
  vw: number,
  vh: number,
  extra?: readonly DesktopAvoidBox[],
): DesktopAvoidBox[] {
  const rects: DesktopAvoidBox[] = Object.values(windows)
    .filter((w) => w.open && !w.minimized && !w.closing)
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((w) => (
      w.maximized
        ? { left: 0, top: 0, right: vw, bottom: Math.max(0, vh - TASKBAR_H) }
        : { left: w.x, top: w.y, right: w.x + w.width, bottom: w.y + w.height }
    ));
  if (extra) {
    for (const box of extra) {
      if (isValidBox(box)) rects.push(box);
    }
  }
  return rects;
}

/** Picks a resting perch for Trait that avoids open desktop windows, overlays, and active toasts (>= 12 px). */
export function resolveDockedCompanionSpot(
  vp: { w: number; h: number },
  openWindows: readonly DesktopAvoidBox[],
  overlayRect: DesktopAvoidBox | null,
  radius?: number,
): { x: number; y: number } {
  const r = radius ?? (vp.w <= 639 ? 26 : 30);
  const native = isNativeOverlay(), bottomChrome = native ? 0 : TASKBAR_H;
  const safe = computeTraitSafeMargins(r, undefined, bottomChrome);
  const minX = Math.max(r + 8, safe.left - (r <= 30 ? 8 : 0)), maxX = Math.max(minX, vp.w - Math.max(r + 8, safe.right));
  const minY = Math.max(r + 8, safe.top), maxY = Math.max(minY, vp.h - (r > 30 ? safe.bottom : bottomChrome + r + 8));
  const handle = nativeHandleBox(vp);
  const brRaw = vp.w <= 639
    ? { x: Math.min(maxX, Math.max(36, vp.w - 38)), y: Math.min(maxY, Math.max(48, vp.h - bottomChrome - 34)) }
    : { x: Math.min(maxX, Math.max(48, vp.w - 56)), y: Math.min(maxY, Math.max(48, vp.h - bottomChrome - 42)) };
  const hitsHandle = (p: { x: number; y: number }) => Boolean(handle && p.x + r > handle.left && p.y + r > handle.top);
  const br = hitsHandle(brRaw) ? { x: brRaw.x, y: Math.max(minY, Math.min(maxY, Math.floor(handle!.top - r - 4))) } : brRaw;
  const winPad = r + 4, clearPad = Math.ceil(r) + 12, toastPad = clearPad;
  const toasts = readActiveToastRects();
  const hitsBox = (p: { x: number; y: number }, b: DesktopAvoidBox, pad: number) =>
    p.x >= b.left - pad && p.x <= b.right + pad && p.y >= b.top - pad && p.y <= b.bottom + pad;
  const hitsWin = (p: { x: number; y: number }) => openWindows.some((b) => hitsBox(p, b, winPad));
  const hitsOverlay = (p: { x: number; y: number }) => Boolean(overlayRect && hitsBox(p, overlayRect, clearPad));
  const hitsToast = (p: { x: number; y: number }) => toasts.some((b) => hitsBox(p, b, toastPad));
  const inBounds = (p: { x: number; y: number }) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
  const topWin = [...openWindows].reverse().find((b) => b.bottom >= br.y - winPad && b.top <= br.y + winPad)
    ?? openWindows[openWindows.length - 1];
  const candidates: Array<{ x: number; y: number }> = [br];
  if (topWin) {
    const rightX = Math.round(topWin.right + r + 14);
    if (rightX >= minX && rightX <= maxX) candidates.push({ x: Math.min(maxX, rightX), y: br.y });
  }
  candidates.push({ x: br.x, y: Math.max(48, minY, r + 18) }, { x: Math.max(48, minX, r + 18), y: br.y });
  if (topWin) {
    const leftX = Math.round(topWin.left - r - 14);
    if (leftX >= minX && leftX <= maxX) candidates.push({ x: Math.max(minX, leftX), y: br.y });
  }
  for (const box of overlayRect ? [overlayRect, ...toasts] : toasts) {
    const s = clearPad + 1;
    candidates.push(
      { x: Math.ceil(box.right + s), y: br.y },
      { x: Math.floor(box.left - s), y: br.y },
      { x: br.x, y: Math.ceil(box.bottom + s) },
      { x: br.x, y: Math.floor(box.top - s) },
      { x: Math.max(minX, Math.min(maxX, Math.round((box.left + box.right) / 2))), y: Math.ceil(box.bottom + s) },
    );
  }
  for (const c of candidates) if (inBounds(c) && !hitsWin(c) && !hitsOverlay(c) && !hitsToast(c) && !hitsHandle(c)) return c;
  for (const c of candidates) if (inBounds(c) && !hitsOverlay(c) && !hitsToast(c) && !hitsHandle(c)) return c;
  for (const c of candidates) if (inBounds(c) && !hitsToast(c) && !hitsHandle(c)) return c;
  return br;
}

export interface CompanionSlotPos { x: number; y: number; width: number; above: boolean; side: "above" | "below" | "left"; }

const boxesOverlap = (a: DesktopAvoidBox, b: DesktopAvoidBox, pad = 0): boolean =>
  a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
const overlapArea = (a: DesktopAvoidBox, b: DesktopAvoidBox): number => {
  const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left), oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return ow > 0 && oh > 0 ? ow * oh : 0;
};
const clampRange = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

function baseCompanionSlotPos(
  anchor: { x: number; y: number }, vp: { w: number; h: number }, maxWidth: number, visH: number, gap: number,
  docked: boolean, orbR: number, sc: number, bottomChrome: number,
): CompanionSlotPos {
  if (!docked) {
    const width = Math.min(maxWidth, Math.floor(Math.max(0, vp.w - 24) / sc)), halfVis = (width * sc) / 2;
    const x = clampRange(anchor.x, halfVis + 12, vp.w - halfVis - 12), above = anchor.y > vp.h / 2;
    const maxBottom = Math.max(12 + visH, vp.h - bottomChrome - (bottomChrome > 0 ? 6 : 12));
    const y = above
      ? clampRange(anchor.y - gap, 12 + visH, maxBottom)
      : clampRange(anchor.y + gap, 12, Math.max(12, maxBottom - visH));
    return { x, y, width, above, side: above ? "above" : "below" };
  }
  const clearGap = 12, availLeft = Math.max(0, anchor.x - orbR - clearGap - 12), edgePad = bottomChrome > 0 ? 6 : 12;
  if (availLeft >= 240) {
    const width = Math.min(maxWidth, Math.floor(availLeft / sc)), visW = width * sc, rightEdge = anchor.x - orbR - clearGap;
    const y = anchor.y > vp.h / 2 ? Math.max(12, vp.h - bottomChrome - edgePad - visH) : Math.max(12, Math.round(anchor.y - visH / 2));
    return { x: Math.round(rightEdge - visW / 2), y, width, above: false, side: "left" };
  }
  const availRight = Math.max(0, vp.w - 12 - (anchor.x + orbR + clearGap));
  const width = Math.min(maxWidth, Math.max(220, Math.floor(availRight / sc))), visW = width * sc;
  return { x: Math.min(vp.w - 12 - visW / 2, Math.round(anchor.x + orbR + clearGap + visW / 2)), y: Math.max(12, vp.h - bottomChrome - edgePad - visH), width, above: false, side: "left" };
}

/** Positions the Ask bar or reply bubble relative to Trait without overlapping the orb, taskbar, `avoidRect`, or active toasts. */
export function computeCompanionSlotPos(
  anchor: { x: number; y: number }, vp: { w: number; h: number }, maxWidth: number, slotH: number, gap: number, docked: boolean,
  avoidRect?: DesktopAvoidBox | null, orbRadius?: number, bubbleScale = 1,
): CompanionSlotPos {
  const orbR = orbRadius ?? (vp.w <= 639 ? 26 : 30);
  const bottomChrome = isNativeOverlay() ? 0 : TASKBAR_H;
  const sc = vp.w <= 639 ? 1 : clampRange(Number.isFinite(bubbleScale) ? bubbleScale : 1, 0.75, 1.25);
  const visH = slotH * sc;
  const base = baseCompanionSlotPos(anchor, vp, maxWidth, visH, gap, docked, orbR, sc, bottomChrome);
  const primary = avoidRect && isValidBox(avoidRect) ? avoidRect : null;
  const toasts = readActiveToastRects();
  const handle = nativeHandleBox(vp);
  if (!primary && toasts.length === 0 && !handle) return base;
  const obstacles: DesktopAvoidBox[] = primary ? [primary, ...toasts] : toasts;
  const EDGE = 12, orbClear = orbR + 12;
  const orbBox: DesktopAvoidBox = { left: anchor.x - orbR - 10, top: anchor.y - orbR - 10, right: anchor.x + orbR + 10, bottom: anchor.y + orbR + 10 };
  const fullW = Math.min(maxWidth, Math.floor(Math.max(0, vp.w - EDGE * 2) / sc));
  const fullVisW = fullW * sc, minVisW = Math.min(180, fullVisW), narrowVisW = Math.min(140, fullVisW);
  const toBox = (p: CompanionSlotPos): DesktopAvoidBox => {
    const visW = p.width * sc, top = p.above ? p.y - visH : p.y;
    return { left: p.x - visW / 2, top, right: p.x + visW / 2, bottom: top + visH };
  };
  const makePos = (visLeft: number, visTop: number, visW: number, above: boolean, side: CompanionSlotPos["side"]): CompanionSlotPos => {
    const rw = Math.floor(visW / sc), actualVisW = rw * sc;
    return { x: Math.round(visLeft + actualVisW / 2), y: above ? Math.round(visTop + visH) : Math.round(visTop), width: rw, above, side };
  };
  const hitsAny = (b: DesktopAvoidBox, pad: number) => Boolean(handle && boxesOverlap(b, handle)) || obstacles.some((o) => boxesOverlap(b, o, pad));
  const corridorBias = (b: DesktopAvoidBox, pad: number) => {
    if (!primary) return 0;
    if (b.top >= primary.bottom + pad - 0.5) return -28;
    return b.left >= primary.right + pad - 0.5 || b.right <= primary.left - pad + 0.5 ? -18 : 0;
  };
  const evaluatePass = (avoidPad: number, maxBottom: number, reqVisW: number): CompanionSlotPos | null => {
    const baseBox = toBox(base);
    if (baseBox.left >= EDGE && baseBox.right <= vp.w - EDGE && baseBox.top >= EDGE && baseBox.bottom <= maxBottom
      && !boxesOverlap(baseBox, orbBox) && !hitsAny(baseBox, avoidPad)) return base;
    const ys = new Set<number>([clampRange(Math.round(anchor.y - visH / 2), EDGE, maxBottom - visH), Math.max(EDGE, maxBottom - visH), Math.round(anchor.y + gap), Math.round(anchor.y - gap - visH), EDGE]);
    const spans: Array<[number, number]> = [[EDGE, vp.w - EDGE], [EDGE, anchor.x - orbClear], [anchor.x + orbClear, vp.w - EDGE]];
    if (handle) { ys.add(Math.floor(handle.top - visH)); spans.push([EDGE, Math.floor(handle.left)], [anchor.x + orbClear, Math.floor(handle.left)]); }
    for (const o of obstacles) {
      const rMin = Math.ceil(o.right + avoidPad), lMax = Math.floor(o.left - avoidPad);
      const yB = Math.ceil(o.bottom + avoidPad), yA = Math.floor(o.top - avoidPad - visH);
      for (const y of [yB, Math.max(yB, Math.round(anchor.y + gap)), yA, Math.min(yA, Math.round(anchor.y - gap - visH)), Math.round(o.top), Math.round(o.bottom - visH)]) ys.add(y);
      spans.push([rMin, vp.w - EDGE], [EDGE, lMax], [rMin, anchor.x - orbClear], [anchor.x + orbClear, lMax]);
    }
    const cands: CompanionSlotPos[] = [];
    const pushSpan = (minL: number, maxR: number, top: number, prefCx: number, above: boolean, side: CompanionSlotPos["side"]) => {
      const avail = Math.floor(maxR - minL);
      if (avail < reqVisW) return;
      const vwSpan = Math.min(fullVisW, avail);
      cands.push(makePos(clampRange(prefCx - vwSpan / 2, minL, maxR - vwSpan), top, vwSpan, above, side));
    };
    const prefX = primary ? (primary.left + primary.right) / 2 : anchor.x;
    for (const y of ys) {
      if (y < EDGE || y + visH > maxBottom) continue;
      const above = anchor.y > y + visH / 2, side: CompanionSlotPos["side"] = above ? "above" : "below";
      for (const [minL, maxR] of spans) {
        pushSpan(minL, maxR, y, anchor.x, above, side);
        pushSpan(minL, maxR, y, prefX, above, side);
        if (maxR <= anchor.x - orbClear) pushSpan(minL, maxR, y, maxR - fullVisW / 2, false, "left");
        else if (minL >= anchor.x + orbClear) pushSpan(minL, maxR, y, minL + fullVisW / 2, false, "left");
      }
    }
    let best: CompanionSlotPos | null = null, bestScore = Number.POSITIVE_INFINITY;
    for (const cand of cands) {
      const box = toBox(cand);
      if (cand.width * sc < reqVisW - 1 || box.left < EDGE - 0.5 || box.right > vp.w - EDGE + 0.5 || box.top < EDGE - 0.5 || box.bottom > maxBottom + 0.5) continue;
      if (boxesOverlap(box, orbBox) || hitsAny(box, avoidPad)) continue;
      const score = Math.hypot((box.left + box.right) / 2 - anchor.x, (box.top + box.bottom) / 2 - anchor.y)
        + Math.max(0, fullVisW - cand.width * sc) * 1.6 + (docked && cand.side === "left" ? -40 : 0) + corridorBias(box, avoidPad);
      if (score < bestScore) { bestScore = score; best = cand; }
    }
    return best;
  };
  const padMax = bottomChrome > 0 ? 6 : 12, padTight = bottomChrome > 0 ? 2 : 12;
  const maxB = Math.max(EDGE + visH, vp.h - bottomChrome - padMax), tightB = Math.max(EDGE + visH, vp.h - bottomChrome - padTight), hardB = vp.h - bottomChrome;
  const picked = evaluatePass(12, maxB, minVisW) ?? evaluatePass(12, tightB, minVisW)
    ?? evaluatePass(10, tightB, minVisW) ?? evaluatePass(0, hardB, minVisW)
    ?? evaluatePass(12, tightB, narrowVisW) ?? evaluatePass(0, hardB, narrowVisW);
  if (picked) return picked;
  const stripY = Math.max(EDGE, maxB - visH);
  const sideW = Math.min(fullVisW, Math.max(narrowVisW, Math.floor(anchor.x - orbClear - EDGE)));
  const rightW = Math.min(fullVisW, Math.max(narrowVisW, Math.floor(vp.w - EDGE - (anchor.x + orbClear))));
  const fallbackTop = clampRange(base.above ? base.y - visH : base.y, EDGE, maxB - visH);
  const fallbackCands: CompanionSlotPos[] = [
    makePos(EDGE, stripY, sideW, false, "left"),
    makePos(vp.w - EDGE - rightW, stripY, rightW, false, "left"),
    makePos(clampRange(anchor.x - fullVisW / 2, EDGE, vp.w - EDGE - fullVisW), stripY, fullVisW, false, "below"),
    makePos(vp.w - EDGE - Math.min(fullVisW, narrowVisW), fallbackTop, Math.min(fullVisW, narrowVisW), base.above, "left"),
    makePos(EDGE, fallbackTop, Math.min(fullVisW, narrowVisW), base.above, "left"),
    makePos(clampRange(anchor.x - fullVisW / 2, EDGE, vp.w - EDGE - fullVisW), fallbackTop, fullVisW, base.above, base.side),
  ];
  let best = fallbackCands[0]!, bestArea = Number.POSITIVE_INFINITY;
  for (const cand of fallbackCands) {
    const box = toBox(cand);
    const avoidA = primary ? overlapArea(box, primary) * 2 : 0;
    const toastA = toasts.reduce((s, t) => s + overlapArea(box, t), 0) + (handle ? overlapArea(box, handle) * 4 : 0);
    const area = avoidA + toastA + (boxesOverlap(box, orbBox) ? 1e9 : 0) + corridorBias(box, 0) * 10;
    if (area < bestArea) { bestArea = area; best = cand; }
  }
  return best;
}
