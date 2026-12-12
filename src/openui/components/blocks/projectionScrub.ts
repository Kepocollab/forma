import type { KeyboardEvent, PointerEvent } from "react";
import { clamp } from "../../format";
import { PLOT_L, PLOT_R } from "./projectionDomain";

export function readingForKey(key: string, index: number | null, last: number) {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown": return Math.max(0, Math.ceil(index ?? last) - 1);
    case "ArrowRight":
    case "ArrowUp": return Math.min(last, Math.floor(index ?? last) + 1);
    case "Home": return 0;
    case "End": return last;
    case "Escape": return null;
    default: return undefined;
  }
}

/** Touch keeps the last value after lifting; blur, Escape or cancellation dismiss it. */
export function projectionScrub(index: number | null, last: number, drag: { current: boolean }, read: (n: number | null) => void) {
  type Event = PointerEvent<SVGSVGElement>;
  function scrub(event: Event) {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix?.a || !event.isPrimary || (event.pointerType === "touch" && !drag.current)) return;
    const native = event.nativeEvent;
    const latest = native.getCoalescedEvents?.().at(-1) ?? native;
    const localX = (latest.clientX - matrix.e) / matrix.a;
    read(clamp((localX - PLOT_L) / (PLOT_R - PLOT_L), 0, 1) * last);
  }
  return {
    onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
      const next = readingForKey(event.key, index, last);
      if (next === undefined) return;
      event.preventDefault();
      read(next);
    },
    onBlur() { if (!drag.current) read(null); },
    onPointerDown(event: Event) {
      if (!event.isPrimary || event.button !== 0) return;
      drag.current = true;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      scrub(event);
    },
    onPointerMove: scrub,
    onPointerUp(event: Event) {
      if (!event.isPrimary) return;
      drag.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel() { drag.current = false; read(null); },
    onLostPointerCapture() { drag.current = false; },
    onPointerLeave(event: Event) { if (!drag.current && event.pointerType !== "touch") read(null); },
  };
}
