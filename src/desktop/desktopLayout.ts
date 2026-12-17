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
