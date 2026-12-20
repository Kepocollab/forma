import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FLIP_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const FLIP_MS = 220;

interface FlipRect {
  readonly left: number;
  readonly top: number;
}

function isReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Retains the last active value so exiting GPU transitions never empty their DOM on frame 0. */
export function useRetainedValue<T>(active: boolean, value: T): T {
  const ref = useRef<T>(value);
  if (active) ref.current = value;
  return active ? value : ref.current;
}

/** Pure GPU translate3d FLIP for `.fc-chip-strip` add/remove/overflow changes. */
export function useChipStripFlip(signature: string): RefObject<HTMLDivElement | null> {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prevRectsRef = useRef<Map<string, FlipRect>>(new Map());
  const animsRef = useRef<Map<string, Animation>>(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      prevRectsRef.current.clear();
      return;
    }

    const items = Array.from(container.querySelectorAll<HTMLElement>("[data-flip-id]"));
    const visualRects = new Map<string, FlipRect>();
    const wasAnimating = new Set<string>();

    for (const el of items) {
      const id = el.dataset.flipId;
      if (!id) continue;
      if (animsRef.current.has(id)) {
        wasAnimating.add(id);
        const rect = el.getBoundingClientRect();
        visualRects.set(id, { left: rect.left, top: rect.top });
      }
    }

    for (const anim of animsRef.current.values()) anim.cancel();
    animsRef.current.clear();

    const reduced = isReducedMotion();
    const nextRects = new Map<string, FlipRect>();
    for (const el of items) {
      const id = el.dataset.flipId;
      if (!id) continue;
      const box = el.getBoundingClientRect();
      const next: FlipRect = { left: box.left, top: box.top };
      nextRects.set(id, next);

      if (reduced || typeof el.animate !== "function") continue;
      const from = wasAnimating.has(id) ? visualRects.get(id) : prevRectsRef.current.get(id);
      if (!from) continue;

      const dx = from.left - next.left;
      const dy = from.top - next.top;
      if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5) continue;

      const anim = el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: "translate3d(0, 0, 0)" },
        ],
        { duration: FLIP_MS, easing: FLIP_EASE },
      );
      animsRef.current.set(id, anim);
      anim.addEventListener("finish", () => {
        if (animsRef.current.get(id) === anim) animsRef.current.delete(id);
      }, { once: true });
      anim.addEventListener("cancel", () => {
        if (animsRef.current.get(id) === anim) animsRef.current.delete(id);
      }, { once: true });
    }

    prevRectsRef.current = nextRects;
  }, [signature]);

  useEffect(() => () => {
    for (const anim of animsRef.current.values()) anim.cancel();
    animsRef.current.clear();
  }, []);

  return containerRef;
}
