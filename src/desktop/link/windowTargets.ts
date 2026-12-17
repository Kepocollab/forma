/**
 * Every window the avatar can link to, found in the page itself: any element marked
 * `data-link-window` (the desktop's window frame sets it, so every app window — today's and
 * future ones — is linkable without registering anything). Minimised, closing or hidden
 * windows are skipped; a window covered by a higher one at that point is not offered.
 */
import { overSurface } from "./linkZone";
import type { Point, WinBox } from "./linkTypes";

export const LINK_ATTR = "data-link-window";

export interface LinkWindow {
  readonly id: string;
  readonly el: HTMLElement;
  readonly title: string;
  readonly z: number;
  readonly radius: number;
  /** Its box on screen, as drawn now (jelly included). */
  readonly rect: WinBox;
}

/** Open, visible windows, lowest first (stacking order: z, then document order). */
export function linkWindows(root: ParentNode = document): LinkWindow[] {
  const els = Array.from(root.querySelectorAll<HTMLElement>(`[${LINK_ATTR}]`));
  const out: Array<{ w: LinkWindow; i: number }> = [];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (!el || !el.isConnected || el.inert || el.getAttribute("aria-hidden") === "true") continue;
    if (el.dataset.minimized === "true" || el.dataset.closing === "true") continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) < 0.5) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 80) continue;
    const z = Number.parseInt(cs.zIndex, 10);
    out.push({
      i,
      w: {
        id: el.getAttribute(LINK_ATTR) || `window-${i}`,
        el,
        title: el.dataset.linkTitle || el.getAttribute("aria-label") || "Fenêtre",
        z: Number.isFinite(z) ? z : 0,
        radius: Number.parseFloat(cs.borderTopLeftRadius) || 0,
        rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      },
    });
  }
  return out.sort((a, b) => a.w.z - b.w.z || a.i - b.i).map(({ w }) => w);
}

const usable = (w: LinkWindow) => w.el.dataset.minimized !== "true" && w.el.dataset.closing !== "true" && w.rect.w >= 40 && w.rect.h >= 40;

export function linkWindowById(id: string | null): LinkWindow | null {
  if (!id) return null;
  const w = linkWindows().find((x) => x.id === id);
  return w && usable(w) ? w : null;
}

const inside = (p: Point, r: WinBox) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/**
 * The window whose top surface is under one of these points (avatar body, pointer), the
 * highest first. `holding` keeps the current one a little longer (no flicker between two).
 * Minimised, closing or collapsed windows are never picked.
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
export function surfaceColor(el: HTMLElement): string {
  const probe = [el, el.firstElementChild, el.firstElementChild?.firstElementChild];
  for (const node of probe) {
    if (!(node instanceof HTMLElement)) continue;
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg)) return bg;
  }
  return "rgb(250, 248, 244)";
}
