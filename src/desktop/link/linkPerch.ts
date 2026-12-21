/** Pure perch, pull-off snap, and Escape-priority rules for the avatar ↔ window link. */
import {
  computePerchMargins,
  DESKTOP_TASKBAR_H,
  type TraitOutfitExtent,
} from "@/components/companion/trait/traitBounds";
import type { WinBox } from "./linkTypes";

export const SNAP_LIFT = 70;
export const TOP_SNAP_LIFT = 28;
export const ABOVE = 130;
export const TOP_TIGHT_Y = 72;
export const TOP_BLEND_SPAN = 84;
export const DOWN_SNAP_MAXIMIZED = 110;

export const MENU_MODAL_SEL = [
  '.forma-modal-sheet:not([data-closing="true"])',
  '.sf-modal-backdrop:not([data-closing="true"])',
  ".fc-modal",
  ".outil-ctx-menu:not([data-closing])",
  ".forma-select-menu:not([data-closing='true'])",
  ".ns-pop:not([data-closing='true'])",
  ".fs-popup:not([data-closing='true'])",
  ".outil-dp:not([data-closing='true'])",
  '.lasso-surface[data-resizing="true"]',
  '.wd-menu:not([data-closing="true"])',
  '.wd-start:not([data-closing="true"])',
  ".fc-attach-menu-list:not([data-closing='true'])",
  ".av-size:not([data-closing='true'])",
].join(", ");

export const ACTIVE_DRAW_SEL = [
  "[data-drawing='true']",
  "[data-forma-notebook-drawing='true']",
  "[data-forma-outil-drawing='true']",
  ".sk-layer",
  ".sk-recover",
  ".tm-layer:not([data-closing='true'])",
  ".outil-frame[data-draw-state='pending']",
  ".outil-frame[data-draw-state='drawing']",
].join(", ");

export const RICH_STATUS_SEL = [
  ".oui-sheet:not([data-closing='true'])",
  ".outil-status-card:not([data-closing='true'])",
  ".wd-sp-surface:not([data-closing='true'])",
  ".rich-draw-card:not([data-closing='true'])",
].join(", ");

export const ESCAPE_BLOCKERS = [MENU_MODAL_SEL, ACTIVE_DRAW_SEL, RICH_STATUS_SEL].join(", ");

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface VisiblePerchSpan {
  readonly usable: boolean;
  readonly visW: number;
  readonly visH: number;
  readonly minLocalX: number;
  readonly maxLocalX: number;
}

function resolvePerchParams(zoom: number, baseSize: number) {
  const z = clamp(Number.isFinite(zoom) && zoom > 0 ? zoom : 1, 0.7, 1.45);
  const s = Number.isFinite(baseSize) && baseSize > 8 ? baseSize : 56;
  return { z, s, r: (s * z) / 2, lift: Math.round(s * 0.46 * z) };
}

function resolvePerchSafeBounds(
  vw: number,
  vh: number,
  zoom: number,
  hasHost: boolean,
  outfit?: TraitOutfitExtent | null,
  baseSize = 56,
) {
  const safeVw = Number.isFinite(vw) && vw > 0 ? vw : 1280;
  const safeVh = Number.isFinite(vh) && vh > 0 ? vh : 800;
  const { z, s, r, lift } = resolvePerchParams(zoom, baseSize);
  const bottomChrome = hasHost ? DESKTOP_TASKBAR_H : 0;
  const margins = computePerchMargins(r, outfit, bottomChrome);
  const pad = 12;
  const half = Math.round(28 * z) + 8;
  const minX = Math.min(safeVw / 2, Math.max(half + pad, margins.left));
  const maxX = Math.max(safeVw / 2, safeVw - Math.max(half + pad, margins.right));
  const minY = Math.min(safeVh / 2, Math.max(Math.round((hasHost ? 72 : 58) * Math.max(0.85, z)), margins.top + lift));
  const bodyBottomClear = Math.max(pad, margins.bottom - bottomChrome - lift);
  const maxY = Math.max(minY, safeVh - bottomChrome - bodyBottomClear);
  return { safeVw, safeVh, z, s, bottomChrome, visibleBottom: Math.max(0, safeVh - bottomChrome), minX, maxX, minY, maxY };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Smooth, zoom-safe perch Y with zero discontinuity across y = 56 and full hat clearance. */
export function computePerchY(
  baseY: number,
  meniscusY: number,
  hasHost: boolean,
  explicitMaximized: boolean,
  zoom: number,
  outfit?: TraitOutfitExtent | null,
  baseSize = 56,
): number {
  const { z, r, lift } = resolvePerchParams(zoom, baseSize);
  const margins = computePerchMargins(r, outfit, 0);
  const floor = Math.max(Math.round((hasHost ? 72 : 58) * Math.max(0.85, z)), margins.top + lift);
  if (explicitMaximized) return Math.max(floor, Math.max(84, baseY + 84));
  const t = clamp((TOP_BLEND_SPAN - baseY) / TOP_BLEND_SPAN, 0, 1);
  const blendedOffset = t * TOP_BLEND_SPAN + (1 - t) * meniscusY;
  return Math.max(floor, baseY + blendedOffset);
}

/** Keeps the perched Trait silhouette strictly inside the viewport (and above the 48px Taskbar). */
export function clampPerchToViewport(
  px: number,
  py: number,
  vw: number,
  vh: number,
  zoom: number,
  hasHost: boolean,
  outfit?: TraitOutfitExtent | null,
  baseSize = 56,
): { x: number; y: number } {
  const { safeVw, minX, maxX, minY, maxY } = resolvePerchSafeBounds(vw, vh, zoom, hasHost, outfit, baseSize);
  const safeX = Number.isFinite(px) ? px : safeVw / 2;
  const safeY = Number.isFinite(py) ? py : minY;
  return { x: clamp(safeX, minX, maxX), y: clamp(safeY, minY, maxY) };
}

/** Computes the visible perchable X range of a linked window in window-local coordinates. */
export function computeVisiblePerchSpan(
  base: WinBox,
  vw: number,
  vh: number,
  zoom: number,
  hasHost: boolean,
  explicitMaximized: boolean,
  outfit?: TraitOutfitExtent | null,
  baseSize = 56,
): VisiblePerchSpan {
  const { safeVw, z, s, visibleBottom, minX, maxX } = resolvePerchSafeBounds(vw, vh, zoom, hasHost, outfit, baseSize);
  const finite = Number.isFinite(base.x) && Number.isFinite(base.y) && Number.isFinite(base.w) && Number.isFinite(base.h);
  if (!finite) return { usable: false, visW: 0, visH: 0, minLocalX: 0, maxLocalX: 0 };
  const visLeft = Math.max(0, base.x);
  const visRight = Math.min(safeVw, base.x + base.w);
  const visTop = Math.max(0, base.y);
  const visBottom = Math.min(visibleBottom, base.y + base.h);
  const visW = Math.max(0, visRight - visLeft);
  const visH = Math.max(0, visBottom - visTop);
  const usable = visW >= Math.max(96, Math.round(s * z + 16))
    && visH >= 40
    && base.y <= visibleBottom - 24
    && (explicitMaximized || base.y >= -60);
  const rawMin = Math.max(visLeft, minX) - base.x;
  const rawMax = Math.min(visRight, maxX) - base.x;
  if (rawMin > rawMax) {
    const mid = (visLeft + visRight) / 2 - base.x;
    return { usable, visW, visH, minLocalX: mid, maxLocalX: mid };
  }
  return { usable, visW, visH, minLocalX: rawMin, maxLocalX: rawMax };
}

export interface BreakCheck {
  readonly b: WinBox;
  readonly grabY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly explicitMaximized?: boolean;
}

/** Evaluates whether dragging a linked avatar stretches or breaks the neck cleanly. */
export function shouldBreakLink({ b, grabY, clientX, clientY, explicitMaximized = false }: BreakCheck): { broke: boolean; near: boolean } {
  const pulled = grabY - clientY;
  const down = clientY - grabY;
  const topTight = explicitMaximized || b.y <= TOP_TIGHT_Y;
  const hardTop = explicitMaximized || b.y <= 38;
  const topCeiling = Math.max(14, b.y + 8);
  const broke = pulled >= SNAP_LIFT
    || (topTight && clientY <= topCeiling && pulled >= TOP_SNAP_LIFT)
    || (hardTop && down >= DOWN_SNAP_MAXIMIZED);
  const vw = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : null;
  const visLeft = vw !== null ? Math.max(0, b.x) : b.x;
  const visRight = vw !== null ? Math.min(vw, b.x + b.w) : b.x + b.w;
  const near = clientX >= visLeft - 40 && clientX <= visRight + 40
    && clientY >= b.y - ABOVE && clientY <= b.y + b.h;
  return { broke, near };
}

/** Escape ladder guard: IME -> open menu/modal/picker/drawing -> already-prevented events. */
export function isEscapeBlockedByUi(
  e: Pick<KeyboardEvent, "defaultPrevented" | "isComposing" | "key">,
  hasBlocker: () => boolean = () => typeof document !== "undefined" && document.querySelector(ESCAPE_BLOCKERS) !== null,
): boolean {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return true;
  return hasBlocker();
}
