/* 120 Hz GPU corner resize hook & header badge filter for LassoResultSurface (desktop only). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { shiftRectIntoSafeBounds } from "./lassoGeometry";
import type { LassoViewport } from "./lassoTypes";
import type { LassoDragPos } from "./useLassoSurfaceDrag";

export const LASSO_MIN_W = 360, LASSO_MAX_W = 760, LASSO_MIN_H = 260, LASSO_MAX_H = 720;
const NOISY_BADGE_RE = /^(?:preview|aper[çc]u|table|tableau|1\s+blocs?|1\s+blocks?|2\s+options?|live|draft|brouillon|surface)$/i;

/** Suppresses redundant surface header badges ("Preview", "Table", "1 block", "2 options") while keeping domain counts. */
export function filterLassoHeaderBadge(raw?: string): string {
  const trimmed = raw?.trim() ?? "";
  return trimmed && !NOISY_BADGE_RE.test(trimmed) ? trimmed : "";
}

export interface LassoSizeOverride { readonly w: number; readonly h: number; }
const clampNum = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Clamps a user-resized Lasso card to `[360..760] × [260..720]` within safe viewport insets. */
export function clampLassoSize(
  size: LassoSizeOverride, viewport: LassoViewport, safeTop: number, safeBottom: number, railReserve: number,
): LassoSizeOverride {
  const maxW = Math.min(LASSO_MAX_W, Math.max(LASSO_MIN_W, viewport.vw - 24));
  const maxH = Math.min(LASSO_MAX_H, Math.max(LASSO_MIN_H, viewport.vh - safeTop - safeBottom - railReserve));
  return { w: clampNum(Math.round(size.w), LASSO_MIN_W, maxW), h: clampNum(Math.round(size.h), LASSO_MIN_H, maxH) };
}

export interface UseLassoSurfaceResizeOpts {
  readonly stackRef: RefObject<HTMLElement | null>; readonly cardRef: RefObject<HTMLElement | null>;
  readonly isMobile: boolean; readonly pos: LassoDragPos; readonly currentW: number; readonly currentH: number;
  readonly viewport: LassoViewport; readonly safeTop: number; readonly safeBottom: number; readonly railReserve: number;
  readonly onCommitSize: (next: LassoSizeOverride) => void; readonly onCommitPos: (next: LassoDragPos) => void;
}

export function computeResizePreviewTransform(
  baseX: number, baseY: number, startW: number, startH: number,
  nextPos: LassoDragPos, nextSize: LassoSizeOverride,
): string {
  const dx = nextPos.x - baseX;
  const dy = nextPos.y - baseY;
  const sx = startW > 0 ? nextSize.w / startW : 1;
  const sy = startH > 0 ? nextSize.h / startH : 1;
  return `translate3d(${dx}px, ${dy}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
}

export function useLassoSurfaceResize(opts: UseLassoSurfaceResizeOpts) {
  const { stackRef, cardRef, isMobile, pos, currentW, currentH, viewport, safeTop, safeBottom, railReserve, onCommitSize, onCommitPos } = opts;
  const [resizing, setResizing] = useState(false);
  const cleanupRef = useRef<((unmounting?: boolean) => void) | null>(null);
  const commitRef = useRef({ onCommitSize, onCommitPos });
  commitRef.current = { onCommitSize, onCommitPos };
  useEffect(() => () => { cleanupRef.current?.(true); }, []);

  const onResizePointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (isMobile || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    cleanupRef.current?.(false);
    const target = e.currentTarget, cardEl = cardRef.current, stackEl = stackRef.current;
    const startW = Math.max(1, cardEl?.offsetWidth || currentW);
    const startH = Math.max(1, cardEl?.offsetHeight || currentH);
    const startX = e.clientX, startY = e.clientY, baseX = pos.x, baseY = pos.y, pointerId = e.pointerId;
    const bounds = { top: safeTop, bottom: safeBottom + railReserve, left: 12, right: 12 };
    let rafId = 0, disposed = false;
    let pending: { size: LassoSizeOverride; pos: LassoDragPos } | null = null;
    let latest: { size: LassoSizeOverride; pos: LassoDragPos } | null = null;

    // GPU-only preview frame (transform only) avoids 60/120 Hz layout & container-query thrashing.
    const ghost = stackEl && typeof document !== "undefined" ? document.createElement("div") : null;
    if (ghost && stackEl) {
      ghost.className = "lasso-resize-ghost";
      ghost.setAttribute("aria-hidden", "true");
      ghost.style.width = `${startW}px`;
      ghost.style.height = `${startH}px`;
      ghost.style.transform = "translate3d(0px, 0px, 0) scale(1, 1)";
      stackEl.appendChild(ghost);
    }

    setResizing(true);
    try { target.setPointerCapture(pointerId); } catch { /* ignore */ }

    const applyFrame = () => {
      rafId = 0;
      if (disposed || !pending) return;
      if (ghost) ghost.style.transform = computeResizePreviewTransform(baseX, baseY, startW, startH, pending.pos, pending.size);
      pending = null;
    };

    const onMove = (ev: PointerEvent) => {
      if (disposed) return;
      const size = clampLassoSize({ w: startW + ev.clientX - startX, h: startH + ev.clientY - startY }, viewport, safeTop, safeBottom, railReserve);
      latest = { size, pos: shiftRectIntoSafeBounds({ x: baseX, y: baseY, w: size.w, h: size.h }, viewport, bounds) };
      pending = latest;
      if (!rafId) rafId = window.requestAnimationFrame(applyFrame);
    };

    const finish = (commit: boolean, unmounting = false) => {
      if (disposed) return;
      disposed = true;
      if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
      pending = null;
      ghost?.remove();
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onCommit);
      target.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("keydown", onKeyDown, true);
      try { if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId); } catch { /* ignore */ }
      cleanupRef.current = null;
      if (unmounting) return;
      if (commit && latest) {
        const committed = latest;
        flushSync(() => {
          setResizing(false);
          commitRef.current.onCommitSize(committed.size);
          if (committed.pos.x !== baseX || committed.pos.y !== baseY) commitRef.current.onCommitPos(committed.pos);
        });
      } else {
        latest = null;
        setResizing(false);
      }
    };
    const onCommit = () => finish(true);
    const onCancel = () => finish(false);
    const onKeyDown = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); finish(false); } };
    cleanupRef.current = (unmounting = false) => finish(false, unmounting);
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onCommit);
    target.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
    window.addEventListener("keydown", onKeyDown, true);
  }, [stackRef, cardRef, isMobile, pos.x, pos.y, currentW, currentH, viewport, safeTop, safeBottom, railReserve]);

  return { resizing, onResizePointerDown };
}

/** Plays a calm GPU `translate3d` FLIP transition when `wide` / `sizeOverride` shifts the surface anchor. */
export function useLassoAnchorFlip(
  cardRef: RefObject<HTMLElement | null>,
  deps: readonly [boolean, LassoSizeOverride | null],
): () => void {
  const prevRef = useRef<{ x: number; y: number } | null>(null);
  const capture = useCallback(() => {
    if (!cardRef.current || prefersReduced()) return;
    const r = cardRef.current.getBoundingClientRect();
    prevRef.current = { x: r.left, y: r.top };
  }, [cardRef]);

  useLayoutEffect(() => {
    const prev = prevRef.current, el = cardRef.current;
    if (!prev || !el) return;
    prevRef.current = null;
    if (prefersReduced()) return;
    const next = el.getBoundingClientRect();
    const dx = Math.round(prev.x - next.left), dy = Math.round(prev.y - next.top);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.style.transition = "none";
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    void el.offsetWidth;
    const raf = requestAnimationFrame(() => {
      el.style.transition = "transform 200ms var(--ease-morph)";
      el.style.transform = "translate3d(0, 0, 0)";
    });
    const tidy = window.setTimeout(() => { el.style.transition = ""; el.style.transform = ""; }, 230);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(tidy); el.style.transition = ""; el.style.transform = ""; };
  }, [cardRef, deps[0], deps[1]]);

  return capture;
}
