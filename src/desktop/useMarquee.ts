/** Rubber-band selection on the bare desktop. Pointer moves write the box straight to the DOM. */
import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";

interface Drag {
  x0: number;
  y0: number;
  rects: Array<{ id: string; r: DOMRect }>;
  last: string;
  pointer: number;
}

export const STAGE_INTERACTIVE_ZONES =
  ".wd-icon, .wd-win, .ft-win, .rp-card, .rp-dock, .rp-pin, .wd-taskbar, .wd-start, .wd-start-scrim, .wd-menu, .forma-toast-anchor, .sf-modal-panel, .outil-ctx-menu, .outil-dp, .ep-add-pop, .fs-popup, .oui-sheet, [data-forma-portal]";

export function isInsideStageZone(target: EventTarget | null, selector = STAGE_INTERACTIVE_ZONES): boolean {
  return target instanceof Element && Boolean(target.closest(selector));
}

export function useMarquee(onSelect: (ids: string[]) => void) {
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || isInsideStageZone(e.target)) return;
    const host = e.currentTarget;
    const rects = Array.from(host.querySelectorAll<HTMLElement>(".wd-icon[data-id]"), (el) => ({
      id: el.dataset.id ?? "",
      r: el.getBoundingClientRect(),
    }));
    drag.current = { x0: e.clientX, y0: e.clientY, rects, last: "", pointer: e.pointerId };
    host.setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const box = boxRef.current;
    if (!d || !box || e.pointerId !== d.pointer) return;
    const x = Math.min(d.x0, e.clientX);
    const y = Math.min(d.y0, e.clientY);
    const w = Math.abs(e.clientX - d.x0);
    const h = Math.abs(e.clientY - d.y0);
    if (w + h < 5) return;
    box.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
    box.dataset.on = "true";
    const hit = d.rects.filter(({ r }) => r.left < x + w && r.right > x && r.top < y + h && r.bottom > y).map((i) => i.id);
    const key = hit.join(",");
    if (key === d.last) return;
    d.last = key;
    onSelect(hit);
  }, [onSelect]);

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (boxRef.current) boxRef.current.dataset.on = "false";
  }, []);

  return { boxRef, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}
