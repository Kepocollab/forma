/** Window geometry: first placement, launch origins and the minimise target. */
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";

export const TASKBAR_H = 48;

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
    chrome: {
      id: "chrome",
      title: "Google Chrome",
      open: false,
      minimized: false,
      maximized: false,
      zIndex: 18,
      x: Math.max(108, Math.round((vw - chromeW) / 2) + 24),
      y: Math.max(24, Math.round((vh - TASKBAR_H - chromeH) / 2) - 10),
      width: chromeW,
      height: chromeH,
    },
    explorer: {
      id: "explorer",
      title: fr ? "Explorateur de fichiers" : "File Explorer",
      open: false,
      minimized: false,
      maximized: false,
      zIndex: 14,
      x: Math.max(96, Math.round((vw - expW) / 2) - 20),
      y: Math.max(32, Math.round((vh - TASKBAR_H - expH) / 2) + 12),
      width: expW,
      height: expH,
    },
    trash: {
      id: "trash",
      title: fr ? "Corbeille" : "Recycle Bin",
      open: false,
      minimized: false,
      maximized: false,
      zIndex: 10,
      x: Math.max(12, Math.round((vw - trashW) / 2)),
      y: Math.max(12, Math.round((vh - TASKBAR_H - trashH) / 2)),
      width: trashW,
      height: trashH,
    },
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

/** Picks a resting perch for Trait that avoids open desktop windows and overlays. */
export function resolveDockedCompanionSpot(
  vp: { w: number; h: number },
  openWindows: readonly DesktopAvoidBox[],
  overlayRect: DesktopAvoidBox | null,
  radius?: number,
): { x: number; y: number } {
  const r = radius ?? (vp.w <= 639 ? 26 : 30);
  const br = vp.w <= 639
    ? { x: Math.max(36, vp.w - 38), y: Math.max(48, vp.h - TASKBAR_H - 34) }
    : { x: Math.max(48, vp.w - 56), y: Math.max(48, vp.h - TASKBAR_H - 42) };
  const pad = r + 4;
  const obstacles = overlayRect ? [...openWindows, overlayRect] : openWindows;
  const hits = (p: { x: number; y: number }) => obstacles.some(
    (b) => p.x >= b.left - pad && p.x <= b.right + pad && p.y >= b.top - pad && p.y <= b.bottom + pad,
  );
  const minX = r + 8, maxX = Math.max(minX, vp.w - r - 8);
  const minY = r + 8, maxY = Math.max(minY, vp.h - TASKBAR_H - r - 8);
  const inBounds = (p: { x: number; y: number }) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
  const topWin = [...openWindows].reverse().find((b) => b.bottom >= br.y - pad && b.top <= br.y + pad)
    ?? openWindows[openWindows.length - 1];
  const candidates: Array<{ x: number; y: number }> = [br];
  if (topWin) {
    const rightX = Math.round(topWin.right + r + 14);
    if (rightX >= minX && rightX <= maxX) candidates.push({ x: Math.min(maxX, rightX), y: br.y });
  }
  candidates.push({ x: br.x, y: Math.max(48, r + 18) });
  candidates.push({ x: Math.max(48, r + 18), y: br.y });
  if (topWin) {
    const leftX = Math.round(topWin.left - r - 14);
    if (leftX >= minX && leftX <= maxX) candidates.push({ x: Math.max(minX, leftX), y: br.y });
  }
  for (const c of candidates) {
    if (inBounds(c) && !hits(c)) return c;
  }
  return br;
}

/** Positions the Ask bar or reply bubble relative to Trait without overlapping the orb or taskbar. */
export function computeCompanionSlotPos(
  anchor: { x: number; y: number },
  vp: { w: number; h: number },
  maxWidth: number,
  slotH: number,
  gap: number,
  docked: boolean,
): { x: number; y: number; width: number; above: boolean; side: "above" | "below" | "left" } {
  if (!docked) {
    const width = Math.min(maxWidth, Math.max(0, vp.w - 24));
    const half = width / 2;
    const minX = half + 12, maxX = Math.max(minX, vp.w - half - 12);
    const x = Math.min(Math.max(anchor.x, minX), maxX);
    const above = anchor.y > vp.h / 2;
    return { x, y: above ? anchor.y - gap : anchor.y + gap, width, above, side: above ? "above" : "below" };
  }
  const orbR = vp.w <= 639 ? 26 : 30;
  const clearGap = 12;
  const availLeft = Math.max(0, anchor.x - orbR - clearGap - 12);
  if (availLeft >= 240) {
    const width = Math.min(maxWidth, Math.floor(availLeft));
    const rightEdge = anchor.x - orbR - clearGap;
    const x = Math.round(rightEdge - width / 2);
    const y = anchor.y > vp.h / 2
      ? Math.max(12, vp.h - TASKBAR_H - 6 - slotH)
      : Math.max(12, Math.round(anchor.y - slotH / 2));
    return { x, y, width, above: false, side: "left" };
  }
  const availRight = Math.max(0, vp.w - 12 - (anchor.x + orbR + clearGap));
  const width = Math.min(maxWidth, Math.max(220, Math.floor(availRight)));
  const x = Math.min(vp.w - 12 - width / 2, Math.round(anchor.x + orbR + clearGap + width / 2));
  const y = Math.max(12, vp.h - TASKBAR_H - 6 - slotH);
  return { x, y, width, above: false, side: "left" };
}
