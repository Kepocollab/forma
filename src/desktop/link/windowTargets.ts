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
  readonly rawX?: number;
  readonly rawY?: number;
  readonly rawW?: number;
  readonly rawH?: number;
  readonly onScreen?: boolean;
}

export interface LinkWindow {
  readonly id: string;
  readonly el: HTMLElement | null;
  readonly title: string;
  readonly z: number;
  readonly radius: number;
  /** Its box on screen (viewport CSS px), as drawn now (jelly included for DOM windows). */
  readonly rect: WinBox;
  /** Unclipped OS window bounds (viewport CSS px) when reported by the native shell. */
  readonly rawRect?: WinBox;
  readonly kind: "dom" | "real";
  readonly app?: string;
  readonly pid?: number;
  readonly windowId?: number;
}

let real: readonly LinkWindow[] = [];
const listeners = new Set<() => void>();

const sameBox = (a?: WinBox, b?: WinBox): boolean => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) <= 0.4 && Math.abs(a.y - b.y) <= 0.4
    && Math.abs(a.w - b.w) <= 0.4 && Math.abs(a.h - b.h) <= 0.4;
};

const sameReal = (a: readonly LinkWindow[], b: readonly LinkWindow[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!, y = b[i]!;
    if (x.id !== y.id || x.title !== y.title || x.z !== y.z) return false;
    if (x.app !== y.app || x.pid !== y.pid || x.windowId !== y.windowId) return false;
    if (!sameBox(x.rect, y.rect) || !sameBox(x.rawRect, y.rawRect)) return false;
  }
  return true;
};

const validRawBox = (w: RealWindowInfo): WinBox | undefined => {
  if (typeof w.rawX !== "number" || typeof w.rawY !== "number" || typeof w.rawW !== "number" || typeof w.rawH !== "number") return undefined;
  if (!Number.isFinite(w.rawX) || !Number.isFinite(w.rawY) || !Number.isFinite(w.rawW) || !Number.isFinite(w.rawH)) return undefined;
  if (w.rawW < 40 || w.rawH < 40) return undefined;
  return { x: w.rawX, y: w.rawY, w: w.rawW, h: w.rawH };
};

const fallbackTitle = (): string => (
  typeof document !== "undefined" && document.documentElement.lang?.toLowerCase().startsWith("en") ? "Window" : "Fenêtre"
);

/** Publishes the real OS windows (front-to-back from CoreGraphics). Real windows sit strictly
 * below Forma's own in-overlay windows; descending `z` keeps exact front-to-back order even
 * past 10 windows (never collapsing at `z = 1` and reversing `pickWindow`). */
export function setRealWindows(list: readonly RealWindowInfo[]): void {
  const seen = new Set<string>();
  const next: LinkWindow[] = [];
  for (const w of list) {
    if (w.onScreen === false) continue;
    const id = w.id.trim();
    if (!id || seen.has(id)) continue;
    if (!Number.isInteger(w.pid) || w.pid <= 0 || !Number.isInteger(w.windowId) || w.windowId <= 0) continue;
    if (!Number.isFinite(w.x) || !Number.isFinite(w.y) || !Number.isFinite(w.w) || !Number.isFinite(w.h)) continue;
    if (w.w < 40 || w.h < 40) continue;
    seen.add(id);
    const app = w.app.trim();
    const title = w.title.trim() || app || fallbackTitle();
    const rawRect = validRawBox(w);
    next.push({
      id,
      el: null,
      title,
      z: 1000 - next.length,
      radius: 10,
      rect: { x: w.x, y: w.y, w: w.w, h: w.h },
      ...(rawRect ? { rawRect } : {}),
      kind: "real",
      app: app || undefined,
      pid: w.pid,
      windowId: w.windowId,
    });
  }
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

/** Hot-path single-window rect patch (60 Hz native push); preserves z order and sibling refs. */
export function patchRealWindowRect(windowId: number, rect: WinBox, rawRect?: WinBox): boolean {
  if (!Number.isInteger(windowId) || windowId <= 0) return false;
  if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y) || !Number.isFinite(rect.w) || !Number.isFinite(rect.h)) return false;
  if (rect.w < 40 || rect.h < 40) return false;
  const targetId = `real-${windowId}`;
  const idx = real.findIndex((w) => w.id === targetId);
  if (idx < 0) return false;
  const cur = real[idx]!;
  const cleanRaw = rawRect && Number.isFinite(rawRect.x) && Number.isFinite(rawRect.y)
    && Number.isFinite(rawRect.w) && Number.isFinite(rawRect.h) && rawRect.w >= 40 && rawRect.h >= 40
    ? { x: rawRect.x, y: rawRect.y, w: rawRect.w, h: rawRect.h }
    : cur.rawRect;
  const rectUnchanged = Math.abs(cur.rect.x - rect.x) <= 0.15 && Math.abs(cur.rect.y - rect.y) <= 0.15
    && Math.abs(cur.rect.w - rect.w) <= 0.15 && Math.abs(cur.rect.h - rect.h) <= 0.15;
  const rawUnchanged = !rawRect || sameBox(cur.rawRect, cleanRaw);
  if (rectUnchanged && rawUnchanged) return false;
  const next = real.slice();
  next[idx] = { ...cur, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, ...(cleanRaw ? { rawRect: cleanRaw } : {}) };
  real = next;
  for (const fn of listeners) fn();
  return true;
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
  return [...real, ...domSorted].sort((a, b) => (a.kind === "real" ? 0 : 1) - (b.kind === "real" ? 0 : 1) || a.z - b.z);
}

const usable = (w: LinkWindow) => w.rect.w >= 40 && w.rect.h >= 40
  && (w.kind === "real" || (w.el !== null && w.el.dataset.minimized !== "true" && w.el.dataset.closing !== "true"));

export function linkWindowById(id: string | null): LinkWindow | null {
  if (!id) return null;
  if (id.startsWith("real-")) {
    const rw = real.find((x) => x.id === id);
    return rw && usable(rw) ? rw : null;
  }
  const w = linkWindows().find((x) => x.id === id);
  return w && usable(w) ? w : null;
}

const inside = (p: Point, r: WinBox) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
function coveredAbove(p: Point, open: readonly LinkWindow[], from: number): boolean {
  for (let j = from; j < open.length; j += 1) {
    const o = open[j];
    if (o && inside(p, o.rect)) return true;
  }
  return false;
}
function surfaceBlockedAbove(p: Point, w: LinkWindow, open: readonly LinkWindow[], from: number): boolean {
  if (coveredAbove(p, open, from)) return true;
  const edgeX = Math.min(w.rect.x + w.rect.w - 1, Math.max(w.rect.x + 1, p.x));
  return coveredAbove({ x: edgeX, y: w.rect.y + 2 }, open, from);
}

/**
 * The window whose visible top surface is under one of these points (avatar body, pointer),
 * highest first. A background window behind a foreground window can never steal a link.
 */
export function pickWindow(points: readonly Point[], holding: string | null, windows = linkWindows()): LinkWindow | null {
  const open = windows.filter(usable);
  const body = points[0];
  for (let i = open.length - 1; i >= 0; i--) {
    const w = open[i];
    if (!w) continue;
    if (body && coveredAbove(body, open, i + 1)) continue;
    const hit = points.some((p) => overSurface(p, w.rect, w.id === holding) && !surfaceBlockedAbove(p, w, open, i + 1));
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
