import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/**
 * Glides an element's width when `watchKey` flips (e.g. a pill gaining a
 * check icon) instead of jumping. Measures the new width once per key
 * change, then replays `prev -> next` via WAAPI so layout settles smoothly.
 * Reduced-motion and jsdom/SSR safe: never touches `el.animate` blindly.
 */
export function useWidthMorph(
  ref: RefObject<HTMLElement | null>,
  watchKey: string | boolean | number,
): void {
  const prevWidthRef = useRef<number | null>(null);
  const animRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    animRef.current?.cancel();
    const nextWidth = el.getBoundingClientRect().width;
    const prevWidth = prevWidthRef.current;
    prevWidthRef.current = nextWidth;
    if (prevWidth === null || Math.abs(nextWidth - prevWidth) < 1) return;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof el.animate !== "function") return;
    el.style.overflow = "clip";
    const anim = el.animate(
      [{ width: `${prevWidth}px` }, { width: `${nextWidth}px` }],
      { duration: 280, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
    );
    animRef.current = anim;
    const restore = (): void => {
      if (animRef.current === anim) {
        el.style.overflow = "";
        animRef.current = null;
      }
    };
    anim.finished.then(restore, restore);
  }, [ref, watchKey]);

  useLayoutEffect(
    () => () => {
      animRef.current?.cancel();
      animRef.current = null;
    },
    [],
  );
}
