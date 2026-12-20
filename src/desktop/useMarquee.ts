/** Rubber-band selection on the bare desktop. Coalesces pointer moves to one rAF frame with zero layout reads during drag. */
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

interface MarqueeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Drag {
  x0: number;
  y0: number;
  rects: Array<{ id: string; r: DOMRect }>;
  last: string;
  lastBox: MarqueeBox | null;
  pending: MarqueeBox | null;
  raf: number;
  pointer: number;
}

const MARQUEE_BASE = 200;

export const STAGE_INTERACTIVE_ZONES =
  ".wd-icon, .wd-win, .ft-win, .rp-card, .rp-dock, .rp-pin, .wd-taskbar, .wd-start, .wd-start-scrim, .wd-menu, .forma-toast-anchor, .sf-modal-panel, .outil-ctx-menu, .outil-dp, .ep-add-pop, .fs-popup, .oui-sheet, [data-forma-portal]";

export function isInsideStageZone(target: EventTarget | null, selector = STAGE_INTERACTIVE_ZONES): boolean {
  return target instanceof Element && Boolean(target.closest(selector));
}

function sameBox(a: MarqueeBox | null, b: MarqueeBox): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function useMarquee(onSelect: (ids: string[]) => void) {
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const commitHit = useCallback((d: Drag, b: MarqueeBox) => {
    const hit = d.rects
      .filter(({ r }) => r.left < b.x + b.w && r.right > b.x && r.top < b.y + b.h && r.bottom > b.y)
      .map((i) => i.id);
    const key = hit.join(",");
    if (key === d.last) return;
    d.last = key;
    onSelectRef.current(hit);
  }, []);

  const flush = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    d.raf = 0;
    const b = d.pending;
    if (!b) return;
    d.pending = null;
    if (sameBox(d.lastBox, b)) return;
    d.lastBox = b;
    const box = boxRef.current;
    if (box) {
      const sx = Math.max(0.01, b.w / MARQUEE_BASE);
      const sy = Math.max(0.01, b.h / MARQUEE_BASE);
      box.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) scale(${sx}, ${sy})`;
      box.dataset.on = "true";
    }
    commitHit(d, b);
  }, [commitHit]);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || isInsideStageZone(e.target)) return;
    const prev = drag.current;
    if (prev && prev.raf) cancelAnimationFrame(prev.raf);
    const host = e.currentTarget;
    const rects = Array.from(host.querySelectorAll<HTMLElement>(".wd-icon[data-id]"), (el) => ({
      id: el.dataset.id ?? "",
      r: el.getBoundingClientRect(),
    }));
    drag.current = { x0: e.clientX, y0: e.clientY, rects, last: "", lastBox: null, pending: null, raf: 0, pointer: e.pointerId };
    host.setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || !boxRef.current || e.pointerId !== d.pointer) return;
    const x = Math.min(d.x0, e.clientX);
    const y = Math.min(d.y0, e.clientY);
    const w = Math.abs(e.clientX - d.x0);
    const h = Math.abs(e.clientY - d.y0);
    if (w + h < 5) return;
    d.pending = { x, y, w, h };
    if (!d.raf) d.raf = requestAnimationFrame(flush);
  }, [flush]);

  const finishDrag = useCallback((e: ReactPointerEvent<HTMLElement>, applyPending: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    const pending = d.pending;
    drag.current = null;
    if (applyPending && pending) commitHit(d, pending);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (boxRef.current) boxRef.current.dataset.on = "false";
  }, [commitHit]);

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true), [finishDrag]);
  const onPointerCancel = useCallback((e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false), [finishDrag]);

  useEffect(() => () => {
    const d = drag.current;
    if (d && d.raf) cancelAnimationFrame(d.raf);
    drag.current = null;
  }, []);

  return { boxRef, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } };
}
