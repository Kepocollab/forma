import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";

export interface TravelLensState {
  containerRef: RefObject<HTMLDivElement | null>;
  setItemRef: (key: string) => (el: HTMLButtonElement | null) => void;
  lensStyle: CSSProperties | null;
  ready: boolean;
}

interface LensRect { x: number; y: number; w: number; h: number }
type LensDir = "left" | "right" | "none";

export function useTravelLens(activeKey: string, depsKey = ""): TravelLensState {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const callbacksRef = useRef<Map<string, (el: HTMLButtonElement | null) => void>>(new Map());
  const measuredRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const prevXRef = useRef<number | null>(null);
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  const [rect, setRect] = useState<LensRect | null>(null);
  const [ready, setReady] = useState(false);
  const [dir, setDir] = useState<LensDir>("none");

  const setItemRef = useCallback((key: string) => {
    let setter = callbacksRef.current.get(key);
    if (!setter) {
      setter = (el: HTMLButtonElement | null) => { itemsRef.current.set(key, el); };
      callbacksRef.current.set(key, setter);
    }
    return setter;
  }, []);

  const measure = useCallback((): void => {
    const el = itemsRef.current.get(activeKeyRef.current);
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    if (!(w > 0 && h > 0)) return;
    const next: LensRect = { x: el.offsetLeft, y: el.offsetTop, w, h };
    const prevX = prevXRef.current;
    if (prevX !== null) {
      const dx = next.x - prevX;
      if (dx > 0.25) setDir("right");
      else if (dx < -0.25) setDir("left");
    }
    prevXRef.current = next.x;
    setRect((prev) => {
      const same = prev && Math.abs(prev.x - next.x) <= 0.25 && Math.abs(prev.y - next.y) <= 0.25 &&
        Math.abs(prev.w - next.w) <= 0.25 && Math.abs(prev.h - next.h) <= 0.25;
      return same ? prev : next;
    });
    if (!measuredRef.current) {
      measuredRef.current = true;
      if (typeof requestAnimationFrame !== "undefined") {
        rafRef.current = requestAnimationFrame(() => setReady(true));
      } else { setReady(true); }
    } else { setReady(true); }
  }, []);

  // Measure on selection/size changes only — observers themselves are
  // mounted once below, so switching tabs never recreates them.
  useLayoutEffect(() => {
    measure();
  }, [activeKey, depsKey, measure]);

  // Mount-only observers: ResizeObserver, window resize, fonts.ready.
  useLayoutEffect(() => {
    let cancelled = false;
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
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", measure);
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [measure]);

  const lensStyle: CSSProperties | null = rect ? {
    width: rect.w, height: rect.h,
    transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
    "--lens-left-dur": dir === "left" ? "160ms" : "220ms",
    "--lens-right-dur": dir === "right" ? "160ms" : "220ms",
    ...(ready ? {} : { transition: "none" }),
  } as CSSProperties : null;
  return { containerRef, setItemRef, lensStyle, ready };
}
