/* 120 Hz GPU-composited drag hook for LassoResultSurface (rAF-coalesced translate3d on stack, flushSync commit on pointerup/cancel). */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { shiftRectIntoSafeBounds } from "./lassoGeometry";
import type { LassoViewport } from "./lassoTypes";

export interface LassoDragPos {
  readonly x: number;
  readonly y: number;
}

export interface UseLassoSurfaceDragOpts {
  readonly stackRef: RefObject<HTMLElement | null>;
  readonly cardRef: RefObject<HTMLElement | null>;
  readonly isMobile: boolean;
  readonly disabled?: boolean;
  readonly pos: LassoDragPos;
  readonly fallbackW: number;
  readonly fallbackH: number;
  readonly viewport: LassoViewport;
  readonly safeTop: number;
  readonly safeBottom: number;
  readonly railReserve: number;
  readonly onCommit: (next: LassoDragPos) => void;
}

export function useLassoSurfaceDrag(opts: UseLassoSurfaceDragOpts) {
  const { stackRef, cardRef, isMobile, disabled = false, pos, fallbackW, fallbackH, viewport, safeTop, safeBottom, railReserve, onCommit } = opts;
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<((unmounting?: boolean) => void) | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => () => { cleanupRef.current?.(true); }, []);

  const onHeadPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (isMobile || disabled || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest("button, input, textarea, a, [data-resize-handle]")) return;
    cleanupRef.current?.(false);
    const target = e.currentTarget;
    const cardEl = cardRef.current;
    const dragEl = stackRef.current ?? cardEl;
    const cardW = cardEl?.offsetWidth || fallbackW;
    const cardH = cardEl?.offsetHeight || fallbackH;
    const startX = e.clientX, startY = e.clientY, baseX = pos.x, baseY = pos.y, pointerId = e.pointerId;
    const bounds = { top: safeTop, bottom: safeBottom + railReserve, left: 12, right: 12 };
    let rafId = 0;
    let pending: LassoDragPos | null = null;
    let latest: LassoDragPos | null = null;
    let disposed = false;

    setDragging(true);
    try { target.setPointerCapture(pointerId); } catch { /* ignore */ }

    const applyTransform = () => {
      rafId = 0;
      if (disposed || !pending || !dragEl) return;
      dragEl.style.transform = `translate3d(${pending.x - baseX}px, ${pending.y - baseY}px, 0)`;
      pending = null;
    };

    const onMove = (ev: PointerEvent) => {
      if (disposed) return;
      const clamped = shiftRectIntoSafeBounds(
        { x: Math.round(baseX + ev.clientX - startX), y: Math.round(baseY + ev.clientY - startY), w: cardW, h: cardH },
        viewport, bounds,
      );
      latest = clamped;
      pending = clamped;
      if (!rafId) rafId = window.requestAnimationFrame(applyTransform);
    };

    const finish = (commit: boolean, unmounting = false) => {
      if (disposed) return;
      disposed = true;
      if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
      pending = null;
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onEnd);
      target.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", onEnd);
      try { if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId); } catch { /* ignore */ }
      cleanupRef.current = null;
      if (unmounting) {
        if (dragEl) dragEl.style.transform = "";
        return;
      }
      if (commit && latest && (latest.x !== baseX || latest.y !== baseY)) {
        const committed = latest;
        flushSync(() => {
          setDragging(false);
          onCommitRef.current(committed);
        });
      } else {
        setDragging(false);
      }
      if (dragEl) dragEl.style.transform = "";
    };
    const onEnd = () => finish(true);
    cleanupRef.current = (unmounting = false) => finish(false, unmounting);

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onEnd);
    target.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", onEnd);
  }, [stackRef, cardRef, isMobile, disabled, pos.x, pos.y, fallbackW, fallbackH, viewport, safeTop, safeBottom, railReserve]);

  return { dragging, onHeadPointerDown };
}
