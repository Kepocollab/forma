import { useEffect, useRef } from "react";

export interface DragDelta {
  dx: number;
  dy: number;
}

export interface DragHandlers<B> {
  axis: "x" | "y" | "xy";
  threshold?: number;
  onStart: (id: string, event: React.PointerEvent<HTMLElement>) => B;
  onMove: (id: string, delta: DragDelta, base: B, event: React.PointerEvent<HTMLElement>) => void;
  onEnd: (id: string, moved: boolean, event: React.PointerEvent<HTMLElement>, base: B) => void;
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
}

/**
 * Direct-manipulation drag with pointer capture: follows the pointer 1:1 (no inertia),
 * commits once on release and restores on Escape or pointercancel.
 */
export function usePlanDrag<B>(handlers: DragHandlers<B>) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const active = useRef<Active<B> | null>(null);

  const cancel = () => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    if (current.el.hasPointerCapture(current.pointerId)) current.el.releasePointerCapture(current.pointerId);
    latest.current.onCancel(current.id, current.base);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && active.current) {
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      active.current = null;
    };
  }, []);

  const bind = (id: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0 || active.current) return;
      const el = event.currentTarget;
      el.setPointerCapture(event.pointerId);
      active.current = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, el, base: latest.current.onStart(id, event) };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const current = active.current;
      if (!current || current.pointerId !== event.pointerId || current.id !== id) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      const travel = latest.current.axis === "x" ? Math.abs(dx) : latest.current.axis === "y" ? Math.abs(dy) : Math.hypot(dx, dy);
      if (!current.moved && travel <= (latest.current.threshold ?? 3)) return;
      current.moved = true;
      latest.current.onMove(id, { dx, dy }, current.base, event);
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const current = active.current;
      if (!current || current.pointerId !== event.pointerId || current.id !== id) return;
      active.current = null;
      latest.current.onEnd(id, current.moved, event, current.base);
    },
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => {
      if (active.current?.pointerId === event.pointerId) cancel();
    },
    onLostPointerCapture: (event: React.PointerEvent<HTMLElement>) => {
      if (active.current?.pointerId === event.pointerId) cancel();
    },
  });

  return { bind, isActive: () => active.current !== null };
}
