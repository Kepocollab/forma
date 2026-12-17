import { useEffect, useRef } from "react";

export interface DragDelta {
  dx: number;
  dy: number;
}

export interface DragHandlers<B> {
  axis: "x" | "y" | "xy";
  threshold?: number;
  onStart: (id: string, event: React.PointerEvent<HTMLElement>) => B;
  onMove: (id: string, delta: DragDelta, base: B, event: { clientX: number; clientY: number }) => void;
  onEnd: (id: string, moved: boolean, event: { clientX: number; clientY: number }, base: B) => void;
  onCancel: (id: string, base: B) => void;
}

interface Active<B> {
  id: string;
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
  base: B;
  el: HTMLElement;
  cleanup: () => void;
}

/**
 * Direct-manipulation drag with pointer capture + window fallback:
 * dragging far outside the block or viewport keeps tracking and commits on pointerup;
 * lostpointercapture NEVER cancels/reverts. Only Escape or pointercancel reverts.
 */
export function usePlanDrag<B>(handlers: DragHandlers<B>) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const active = useRef<Active<B> | null>(null);
  const seen = useRef(new WeakSet<Event>());

  const teardown = (current: Active<B>) => {
    current.cleanup();
    try {
      if (current.el.hasPointerCapture?.(current.pointerId)) {
        current.el.releasePointerCapture(current.pointerId);
      }
    } catch {
      /* Ignore synthetic pointer capture environments */
    }
  };

  const cancel = () => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    teardown(current);
    latest.current.onCancel(current.id, current.base);
  };

  const handleMove = (clientX: number, clientY: number) => {
    const current = active.current;
    if (!current) return;
    const dx = clientX - current.x;
    const dy = clientY - current.y;
    const travel = latest.current.axis === "x" ? Math.abs(dx) : latest.current.axis === "y" ? Math.abs(dy) : Math.hypot(dx, dy);
    if (!current.moved && travel <= (latest.current.threshold ?? 3)) return;
    current.moved = true;
    latest.current.onMove(current.id, { dx, dy }, current.base, { clientX, clientY });
  };

  const handleEnd = (clientX: number, clientY: number) => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    teardown(current);
    latest.current.onEnd(current.id, current.moved, { clientX, clientY }, current.base);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && active.current) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (active.current) {
        active.current.cleanup();
        active.current = null;
      }
    };
  }, []);

  const bind = (id: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0 || active.current) return;
      const target = event.target as Element | null;
      if (target?.closest?.('[data-plan-no-drag="true"], [role="checkbox"]')) return;
      const el = event.currentTarget;
      try {
        el.setPointerCapture?.(event.pointerId);
      } catch {
        /* Fallback window listeners still track the drag seamlessly */
      }
      const pointerId = event.pointerId;
      const onWinMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId || seen.current.has(ev)) return;
        seen.current.add(ev);
        handleMove(ev.clientX, ev.clientY);
      };
      const onWinUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId || seen.current.has(ev)) return;
        seen.current.add(ev);
        handleEnd(ev.clientX, ev.clientY);
      };
      const onWinCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId || seen.current.has(ev)) return;
        seen.current.add(ev);
        cancel();
      };
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinUp);
      window.addEventListener("pointercancel", onWinCancel);
      const cleanup = () => {
        window.removeEventListener("pointermove", onWinMove);
        window.removeEventListener("pointerup", onWinUp);
        window.removeEventListener("pointercancel", onWinCancel);
      };
      active.current = {
        id,
        pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        base: latest.current.onStart(id, event),
        el,
        cleanup,
      };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const current = active.current;
      if (!current || current.pointerId !== event.pointerId || current.id !== id) return;
      seen.current.add(event.nativeEvent);
      handleMove(event.clientX, event.clientY);
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const current = active.current;
      if (!current || current.pointerId !== event.pointerId || current.id !== id) return;
      seen.current.add(event.nativeEvent);
      handleEnd(event.clientX, event.clientY);
    },
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => {
      if (active.current?.pointerId === event.pointerId) {
        seen.current.add(event.nativeEvent);
        cancel();
      }
    },
  });

  return { bind, isActive: () => active.current !== null };
}
