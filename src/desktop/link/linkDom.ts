/** DOM geometry & root-attribute helpers for the avatar-to-window link layer (zero per-frame layout churn). */
import type { LinkPhase, Point, WinBox } from "./linkTypes";
import type { LinkWindow } from "./windowTargets";
import type { LiquidSkin } from "./liquidSkin";

export interface LinkDomRefs {
  layer: HTMLDivElement | null;
  svg: SVGSVGElement | null;
  path: SVGPathElement | null;
  clip: SVGPathElement | null;
  bead: SVGCircleElement | null;
  hint: HTMLSpanElement | null;
  ring: HTMLDivElement | null;
}

export interface SkinEntry {
  id: string;
  el: HTMLElement | null;
  s: LiquidSkin;
  base: WinBox;
  sizeKey: string;
  posKey: string;
}

export function setLinkRootActive(on: boolean): void {
  const root = document.documentElement;
  if (on) root.setAttribute("data-link-active", "true");
  else root.removeAttribute("data-link-active");
}

export function clearLinkStates(): void {
  document.querySelectorAll<HTMLElement>("[data-link-state]").forEach((el) => {
    delete el.dataset.linkState;
  });
}

export function markLinkTarget(w: LinkWindow | null, state: LinkPhase): void {
  const root = document.documentElement;
  if (!w) {
    delete root.dataset.linkTarget;
    delete root.dataset.linkKind;
    delete root.dataset.linkApp;
    return;
  }
  root.dataset.linkTarget = w.id;
  root.dataset.linkKind = w.kind;
  if (w.app) root.dataset.linkApp = w.app;
  else delete root.dataset.linkApp;
  if (w.el) {
    if (state === "idle") delete w.el.dataset.linkState;
    else w.el.dataset.linkState = state;
  }
}

export function clearOtherLinkStates(keepEl: HTMLElement | null): void {
  document.querySelectorAll<HTMLElement>("[data-link-state]").forEach((el) => {
    if (el !== keepEl) delete el.dataset.linkState;
  });
}

export function clearLinkHint(hint: HTMLSpanElement | null): void {
  if (hint) delete hint.dataset.show;
}

export function syncSkinGeometry(cur: SkinEntry, refs: LinkDomRefs, layer: Point, w: LinkWindow): void {
  const base = cur.base;
  const dx = base.x - layer.x, dy = base.y - layer.y;
  const sizeKey = `${base.w.toFixed(1)},${base.h.toFixed(1)},${w.z},${w.radius},${w.el ? 1 : 0}`;
  const posKey = `${dx.toFixed(1)},${dy.toFixed(1)}`;
  const sizeChanged = cur.sizeKey !== sizeKey;
  const posChanged = cur.posKey !== posKey;
  if (!sizeChanged && !posChanged) return;
  if (posChanged) {
    cur.posKey = posKey;
    if (refs.svg) refs.svg.style.translate = `${(dx - 60).toFixed(1)}px ${(dy - 110).toFixed(1)}px`;
    if (refs.ring && !w.el) refs.ring.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
  }
  if (!sizeChanged) return;
  cur.sizeKey = sizeKey;
  if (refs.svg) {
    Object.assign(refs.svg.style, {
      width: `${base.w + 120}px`,
      height: `${base.h + 170}px`,
      zIndex: String(w.z),
    });
  }
  if (refs.ring) {
    if (!w.el) {
      Object.assign(refs.ring.style, {
        ...(posChanged ? {} : { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px` }),
        width: `${base.w}px`,
        height: `${base.h}px`,
        borderRadius: `${w.radius}px`,
        zIndex: String(w.z),
      });
    } else {
      Object.assign(refs.ring.style, { translate: "", width: "", height: "", borderRadius: "", zIndex: "" });
      refs.ring.dataset.phase = "";
    }
  }
  cur.s.resize(base.w, base.h, w.radius);
}

export function placeLinkHint(hint: HTMLSpanElement | null, layer: Point | null, base: WinBox, lx: number, z: number): void {
  if (!hint || !layer) return;
  const vw = typeof window === "undefined" ? 1440 : window.innerWidth;
  const vh = typeof window === "undefined" ? 900 : window.innerHeight;
  const visMin = Math.max(0, -base.x);
  const visMax = Math.min(base.w, vw - base.x);
  const clampedLx = visMin <= visMax ? Math.min(visMax, Math.max(visMin, lx)) : (visMin + visMax) / 2;
  const right = clampedLx < base.w - 220;
  const screenX = base.x + (right ? clampedLx + 46 : clampedLx - 46);
  const screenY = base.y + 52;
  const clampedX = right ? Math.max(12, Math.min(vw - 168, screenX)) : Math.max(168, Math.min(vw - 12, screenX));
  const clampedY = Math.max(12, Math.min(vh - 46, screenY));
  const hx = clampedX - layer.x;
  const hy = clampedY - layer.y;
  hint.style.translate = `${hx.toFixed(1)}px ${hy.toFixed(1)}px`;
  hint.dataset.side = right ? "right" : "left";
  hint.style.zIndex = String(z + 1);
}
