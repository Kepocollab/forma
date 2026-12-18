/**
 * Every window the avatar can link to. Two sources, one shape:
 *  - DOM windows marked `data-link-window` (the sandbox / "Essayer ici" windows, always on top);
 *  - real macOS app windows published by the native shell (`setRealWindows`, CoreGraphics
 *    coordinates converted to overlay CSS px). Any visible app window qualifies — TextEdit,
 *    Finder, Terminal, Chrome, Electron… — without per-app code.
 * Minimised, closing or hidden windows are skipped; the highest window under a point wins.
 */
import { overSurface } from "./linkZone";
import type { Point, WinBox } from "./linkTypes";

export const LINK_ATTR = "data-link-window";

export interface RealWindowInfo {
  readonly id: string;
  readonly app: string;
  readonly title: string;
  readonly pid: number;
  readonly windowId: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface LinkWindow {
  readonly id: string;
  readonly el: HTMLElement | null;
  readonly title: string;
  readonly z: number;
  readonly radius: number;
  /** Its box on screen (viewport CSS px), as drawn now (jelly included for DOM windows). */
  readonly rect: WinBox;
  readonly kind: "dom" | "real";
  readonly app?: string;
  readonly pid?: number;
  readonly windowId?: number;
}

let real: readonly LinkWindow[] = [];
const listeners = new Set<() => void>();

const sameReal = (a: readonly LinkWindow[], b: readonly LinkWindow[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!, y = b[i]!;
    if (x.id !== y.id || x.title !== y.title || x.z !== y.z) return false;
    if (Math.abs(x.rect.x - y.rect.x) > 0.4 || Math.abs(x.rect.y - y.rect.y) > 0.4
      || Math.abs(x.rect.w - y.rect.w) > 0.4 || Math.abs(x.rect.h - y.rect.h) > 0.4) return false;
  }
  return true;
};

/** Publishes the real OS windows (front-to-back from CoreGraphics). Real windows sit below
 * Forma's own in-overlay windows; the frontmost real window gets the highest real z. */
export function setRealWindows(list: readonly RealWindowInfo[]): void {
  const next: LinkWindow[] = list.map((w, i) => ({
    id: w.id,
    el: null,
    title: (w.title || w.app || "Fenêtre").trim(),
    z: Math.max(1, 9 - i),
    radius: 10,
    rect: { x: w.x, y: w.y, w: w.w, h: w.h },
    kind: "real",
    app: w.app,
    pid: w.pid,
    windowId: w.windowId,
  }));
  if (sameReal(real, next)) return;
  real = next;
  for (const fn of listeners) fn();
}

export function subscribeWindowTargets(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function realWindowTargets(): readonly LinkWindow[] {
  return real;
}

/** Open, visible DOM windows, lowest first (stacking order: z, then document order). */
export function linkWindows(root: ParentNode | null = typeof document !== "undefined" ? document : null): LinkWindow[] {
  const els = root ? Array.from(root.querySelectorAll<HTMLElement>(`[${LINK_ATTR}]`)) : [];
  const dom: Array<{ w: LinkWindow; i: number }> = [];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (!el || !el.isConnected || el.inert || el.getAttribute("aria-hidden") === "true") continue;
    if (el.dataset.minimized === "true" || el.dataset.closing === "true") continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) < 0.5) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 80) continue;
    const z = Number.parseInt(cs.zIndex, 10);
    dom.push({
      i,
      w: {
        id: el.getAttribute(LINK_ATTR) || `window-${i}`,
        el,
        title: el.dataset.linkTitle || el.getAttribute("aria-label") || "Fenêtre",
        z: Number.isFinite(z) ? z : 0,
        radius: Number.parseFloat(cs.borderTopLeftRadius) || 0,
        rect: { x: r.left, y: r.top, w: r.width, h: r.height },
        kind: "dom",
      },
    });
  }
  const domSorted = dom.sort((a, b) => a.w.z - b.w.z || a.i - b.i).map(({ w }) => w);
  return [...real, ...domSorted].sort((a, b) => a.z - b.z);
}

const usable = (w: LinkWindow) => w.rect.w >= 40 && w.rect.h >= 40
  && (w.kind === "real" || (w.el !== null && w.el.dataset.minimized !== "true" && w.el.dataset.closing !== "true"));

export function linkWindowById(id: string | null): LinkWindow | null {
  if (!id) return null;
  const w = linkWindows().find((x) => x.id === id);
  return w && usable(w) ? w : null;
}

const inside = (p: Point, r: WinBox) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/**
 * The window whose top surface is under one of these points (avatar body, pointer), the
 * highest first. `holding` keeps the current one a little longer (no flicker between two).
 */
export function pickWindow(points: readonly Point[], holding: string | null, windows = linkWindows()): LinkWindow | null {
  const open = windows.filter(usable);
  for (let i = open.length - 1; i >= 0; i--) {
    const w = open[i];
    if (!w) continue;
    const above = open.slice(i + 1);
    const hit = points.some((p) => overSurface(p, w.rect, w.id === holding) && !above.some((o) => inside(p, o.rect)));
    if (hit) return w;
  }
  return null;
}

/** The colour of the window's top edge, so the liquid rising from it looks like the same material. */
export function surfaceColor(el: HTMLElement | null): string {
  if (!el) {
    const root = typeof document !== "undefined" ? getComputedStyle(document.documentElement).getPropertyValue("--surface").trim() : "";
    return root || "rgb(30, 28, 26)";
  }
  const probe = [el, el.firstElementChild, el.firstElementChild?.firstElementChild];
  for (const node of probe) {
    if (!(node instanceof HTMLElement)) continue;
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg)) return bg;
  }
  return "rgb(250, 248, 244)";
}
