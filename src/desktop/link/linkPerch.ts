/** Pure perch, pull-off snap, and Escape-priority rules for the avatar ↔ window link. */
import type { WinBox } from "./linkTypes";

export const SNAP_LIFT = 70;
export const ABOVE = 130;
export const TOP_TIGHT_Y = 72;
export const TOP_BLEND_SPAN = 84;
export const DOWN_SNAP_MAXIMIZED = 110;

const ESCAPE_BLOCKERS = [
  ".sf-modal-backdrop",
  ".fc-modal",
  ".outil-ctx-menu",
  ".outil-dp",
  ".ns-pop",
  ".oui-sheet",
  ".wd-menu",
  ".wd-start",
  '[data-forma-notebook-drawing="true"]',
  '[data-forma-outil-drawing="true"]',
].join(", ");

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Smooth, zoom-safe perch Y with zero discontinuity across y = 56 and no top clipping. */
export function computePerchY(
  baseY: number,
  meniscusY: number,
  hasHost: boolean,
  explicitMaximized: boolean,
  zoom: number,
): number {
  const z = clamp(Number.isFinite(zoom) && zoom > 0 ? zoom : 1, 0.7, 1.45);
  const floor = Math.round((hasHost ? 72 : 58) * Math.max(0.85, z));
  if (explicitMaximized) return Math.max(floor, Math.max(84, baseY + 84));
  const t = clamp((TOP_BLEND_SPAN - baseY) / TOP_BLEND_SPAN, 0, 1);
  const blendedOffset = t * TOP_BLEND_SPAN + (1 - t) * meniscusY;
  return Math.max(floor, baseY + blendedOffset);
}

/** Keeps the perched Trait hitbox strictly inside the viewport across resizes and zooms. */
export function clampPerchToViewport(
  px: number,
  py: number,
  vw: number,
  vh: number,
  zoom: number,
  hasHost: boolean,
): { x: number; y: number } {
  const safeVw = Number.isFinite(vw) && vw > 0 ? vw : 1280;
  const safeVh = Number.isFinite(vh) && vh > 0 ? vh : 800;
  const z = clamp(Number.isFinite(zoom) && zoom > 0 ? zoom : 1, 0.7, 1.45);
  const pad = 12;
  const half = Math.round(28 * z) + 8;
  const minX = Math.min(safeVw / 2, half + pad);
  const maxX = Math.max(safeVw / 2, safeVw - half - pad);
  const minY = Math.min(safeVh / 2, Math.round((hasHost ? 72 : 58) * Math.max(0.85, z)));
  const maxY = Math.max(minY, safeVh - pad);
  const safeX = Number.isFinite(px) ? px : safeVw / 2;
  const safeY = Number.isFinite(py) ? py : minY;
  return { x: clamp(safeX, minX, maxX), y: clamp(safeY, minY, maxY) };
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
    || (topTight && clientY <= topCeiling && pulled >= 18)
    || (hardTop && down >= DOWN_SNAP_MAXIMIZED);
  const near = clientX >= b.x - 40 && clientX <= b.x + b.w + 40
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
