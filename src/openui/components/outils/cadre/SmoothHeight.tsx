/* Conteneur anti-saccade : anime en douceur toute variation de hauteur (0 saut brutal, 0 CPU au repos). */
import { useEffect, useLayoutEffect, useRef, type ReactNode, type JSX } from "react";
import { prefersReduced } from "./outilKit";

export interface SmoothHeightProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly durationMs?: number;
  /** Optional key whose change applies a subtle optical swap settle alongside height morph. */
  readonly swapKey?: string | number;
}

const readCssSize = (el: HTMLElement): { w: number; h: number } => {
  if (typeof getComputedStyle === "function") {
    const cs = getComputedStyle(el);
    const w = parseFloat(cs.width);
    const h = parseFloat(cs.height);
    if (Number.isFinite(w) && Number.isFinite(h)) return { w, h };
  }
  return { w: el.offsetWidth || 0, h: el.offsetHeight || 0 };
};

export function SmoothHeight({ children, className, durationMs = 280, swapKey }: SmoothHeightProps): JSX.Element {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const lastRef = useRef<{ w: number; h: number } | null>(null);
  const animatingRef = useRef(false);
  const targetRef = useRef(0);
  const timerRef = useRef(0);
  const prevSwapRef = useRef<string | number | undefined>(swapKey);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const release = () => {
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
      animatingRef.current = false;
      outer.style.height = "";
      outer.style.overflow = "";
      outer.style.transition = "";
      lastRef.current = readCssSize(inner);
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === outer && e.propertyName === "height") release();
    };
    outer.addEventListener("transitionend", onEnd);
    const ro = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
        if (!inner.isConnected || animatingRef.current) return;
        lastRef.current = readCssSize(inner);
      })
      : null;
    ro?.observe(inner);
    return () => {
      window.clearTimeout(timerRef.current);
      outer.removeEventListener("transitionend", onEnd);
      ro?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const next = readCssSize(inner);
    const prev = lastRef.current;
    if (prev === null || prefersReduced() || (prev.w > 0 && Math.abs(next.w - prev.w) > 2)) {
      if (animatingRef.current) {
        window.clearTimeout(timerRef.current);
        animatingRef.current = false;
        outer.style.height = "";
        outer.style.overflow = "";
        outer.style.transition = "";
      }
      lastRef.current = next;
      return;
    }
    if (animatingRef.current) {
      if (Math.abs(next.h - targetRef.current) < 1.5) return;
    } else if (Math.abs(next.h - prev.h) < 1.5) {
      lastRef.current = next;
      return;
    }
    const startH = animatingRef.current ? readCssSize(outer).h || prev.h : prev.h;
    lastRef.current = next;
    animatingRef.current = true;
    targetRef.current = next.h;
    window.clearTimeout(timerRef.current);
    outer.style.transition = "none";
    outer.style.overflow = "hidden";
    outer.style.height = `${startH.toFixed(2)}px`;
    void outer.offsetHeight;
    outer.style.transition = `height ${durationMs}ms var(--ease-settle, cubic-bezier(0.22, 1, 0.36, 1))`;
    outer.style.height = `${next.h.toFixed(2)}px`;
    timerRef.current = window.setTimeout(() => {
      animatingRef.current = false;
      timerRef.current = 0;
      outer.style.height = "";
      outer.style.overflow = "";
      outer.style.transition = "";
      lastRef.current = readCssSize(inner);
    }, durationMs + 50);
  });

  useLayoutEffect(() => {
    const changed = prevSwapRef.current !== swapKey;
    prevSwapRef.current = swapKey;
    const inner = innerRef.current;
    if (!changed || swapKey === undefined || !inner || prefersReduced() || typeof inner.animate !== "function") return;
    inner.getAnimations?.().forEach((a) => a.cancel());
    inner.animate(
      [
        { opacity: 0.48, transform: "translate3d(0, 4px, 0)" },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [swapKey]);

  return (
    <div ref={outerRef} className={className} style={{ boxSizing: "border-box", willChange: "height" }}>
      <div ref={innerRef} style={{ boxSizing: "border-box", display: "flow-root" }}>{children}</div>
    </div>
  );
}
