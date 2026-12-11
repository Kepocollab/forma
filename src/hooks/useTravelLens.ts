import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
export interface TravelLensState {
  containerRef: RefObject<HTMLDivElement | null>;
  setItemRef: (key: string) => (el: HTMLButtonElement | null) => void;
  lensStyle: CSSProperties | null;
  ready: boolean;
}

interface LensRect { x: number; y: number; w: number; h: number }

export function useTravelLens(activeKey: string, depsKey = ""): TravelLensState {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const callbacksRef = useRef<Map<string, (el: HTMLButtonElement | null) => void>>(new Map());
  const measuredRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const [rect, setRect] = useState<LensRect | null>(null);
  const [ready, setReady] = useState(false);
  const setItemRef = useCallback((key: string) => {
    let setter = callbacksRef.current.get(key);
    if (!setter) {
      setter = (el: HTMLButtonElement | null) => { itemsRef.current.set(key, el); };
      callbacksRef.current.set(key, setter);
    }
    return setter;
  }, []);
  useLayoutEffect(() => {
    let cancelled = false;
    const measure = (): void => {
      const el = itemsRef.current.get(activeKey);
      if (!el) return;
      const { offsetWidth: w, offsetHeight: h } = el;
      if (!(w > 0 && h > 0)) return;
      const next: LensRect = { x: el.offsetLeft, y: el.offsetTop, w, h };
      setRect((prev) => {
        const same = prev && Math.abs(prev.x - next.x) <= 0.25 && Math.abs(prev.y - next.y) <= 0.25 &&
          Math.abs(prev.w - next.w) <= 0.25 && Math.abs(prev.h - next.h) <= 0.25;
        return same ? prev : next;
      });
      if (!measuredRef.current) {
        measuredRef.current = true;
        if (typeof requestAnimationFrame !== "undefined") {
          rafRef.current = requestAnimationFrame(() => { if (!cancelled) setReady(true); });
        } else { setReady(true); }
      } else { setReady(true); }
    };
    measure();
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => { if (!cancelled) measure(); });
    }
    const container = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(container);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("resize", measure);
    }
    return () => {
      cancelled = true;
      measuredRef.current = false;
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", measure);
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [activeKey, depsKey]);

  const lensStyle: CSSProperties | null = rect ? {
    width: rect.w, height: rect.h,
    transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
    ...(ready ? {} : { transition: "none" }),
  } : null;
  return { containerRef, setItemRef, lensStyle, ready };
}
