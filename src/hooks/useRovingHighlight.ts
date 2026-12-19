import { createElement, useCallback, useLayoutEffect, useRef } from "react";
import type { CSSProperties, FocusEvent, PointerEvent, RefObject } from "react";
import { createLiquidRovingEngine, type LiquidPoint } from "./liquidRovingEngine";

/** First entry snaps while invisible, then every move glides on the compositor. */
export const ROVING_GLIDE =
  "transform 220ms var(--ease-glide), width 220ms var(--ease-glide), height 220ms var(--ease-glide), opacity 160ms var(--ease-hover)";

export interface RovingRect { x: number; y: number; w: number; h: number }
export interface RovingState extends RovingRect { visible: boolean; glide: boolean }
export interface BoxLike { left: number; top: number; width: number; height: number }
export interface HostLike { left: number; top: number; clientLeft: number; clientTop: number; scrollLeft: number; scrollTop: number; scale?: number }
export interface RovingStep { state: RovingState; arm: boolean }
export const ROVING_REST: RovingState = { x: 0, y: 0, w: 0, h: 0, visible: false, glide: false };
/** Item box in the host's scroll-content space: border and scroll compensated. */
export function rovingRect(host: HostLike, item: BoxLike): RovingRect | null {
  if (!(item.width > 0 && item.height > 0)) return null;
  const scale = host.scale && host.scale > 0 ? host.scale : 1;
  const x = (item.left - host.left) / scale - host.clientLeft + host.scrollLeft;
  const y = (item.top - host.top) / scale - host.clientTop + host.scrollTop;
  return { x, y, w: item.width / scale, h: item.height / scale };
}
/** Hide, snap-and-arm, or glide — pure so the motion contract is testable. */
export function nextRoving(prev: RovingState, rect: RovingRect | null, armed: boolean, reduced: boolean): RovingStep {
  if (!rect) return { state: { ...prev, visible: false, glide: !reduced }, arm: false };
  if (reduced) return { state: { ...rect, visible: true, glide: false }, arm: false };
  if (!armed) return { state: { ...rect, visible: false, glide: false }, arm: true };
  return { state: { ...rect, visible: true, glide: true }, arm: false };
}

export function armRoving(state: RovingState): RovingState { return { ...state, visible: true, glide: true }; }
export function rovingStyle(state: RovingState): CSSProperties {
  return {
    width: state.w, height: state.h, opacity: state.visible ? 1 : 0,
    transform: `translate3d(${state.x}px, ${state.y}px, 0)`, transition: state.glide ? ROVING_GLIDE : "none",
  };
}

export interface RovingHighlight {
  containerRef: RefObject<HTMLDivElement | null>;
  pillStyle: CSSProperties;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: (event?: PointerEvent<HTMLElement>) => void;
  onFocusCapture: (event: FocusEvent<HTMLElement>) => void;
  onBlurCapture: (event: FocusEvent<HTMLElement>) => void;
  showAt: (element: Element | null) => void;
  clear: () => void;
}
function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function itemFocused(host: HTMLElement | null, selector: string): boolean {
  return Boolean(host?.querySelector(`${selector}:focus-visible`));
}
function layoutRectInHost(host: HTMLElement, element: Element): RovingRect | null {
  if (element instanceof HTMLElement && element.offsetWidth > 0 && element.offsetHeight > 0) {
    let x = 0, y = 0;
    let cur: HTMLElement | null = element;
    while (cur && cur !== host) {
      x += cur.offsetLeft;
      y += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
    }
    if (cur === host) return { x, y, w: element.offsetWidth, h: element.offsetHeight };
  }
  const bounds = host.getBoundingClientRect();
  return rovingRect({
    left: bounds.left, top: bounds.top, clientLeft: host.clientLeft, clientTop: host.clientTop,
    scrollLeft: host.scrollLeft, scrollTop: host.scrollTop,
    scale: host.offsetWidth > 0 ? bounds.width / host.offsetWidth : 1,
  }, element.getBoundingClientRect());
}

function pointerInHost(host: HTMLElement, clientX: number, clientY: number): LiquidPoint {
  const b = host.getBoundingClientRect();
  const scale = host.offsetWidth > 0 ? b.width / host.offsetWidth : 1;
  return {
    x: (clientX - b.left) / (scale || 1) - host.clientLeft + host.scrollLeft,
    y: (clientY - b.top) / (scale || 1) - host.clientTop + host.scrollTop,
  };
}

const INITIAL_PILL_STYLE: CSSProperties = rovingStyle(ROVING_REST);

/** Tracks hover and focus through event delegation with 120 Hz liquid entry, glide, and exit physics. */
export function useRovingHighlight(selector = "[data-roving-item]"): RovingHighlight {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<Element | null>(null);
  const pillRef = useRef<HTMLElement | null>(null);
  const engineRef = useRef(createLiquidRovingEngine());

  const findPill = (host: HTMLElement | null): HTMLElement | null => {
    if (!host) return null;
    try { return host.querySelector<HTMLElement>(":scope > .forma-roving-pill") ?? host.querySelector<HTMLElement>(".forma-roving-pill"); }
    catch { return host.querySelector<HTMLElement>(".forma-roving-pill"); }
  };

  const movePillTo = useCallback((element: Element | null, point?: LiquidPoint | null) => {
    const host = containerRef.current;
    const pill = findPill(host);
    const reduced = reducedMotion();
    if (!host || !pill || !element || !host.contains(element)) {
      activeRef.current = null;
      if (pill && engineRef.current.isInside()) engineRef.current.leave(pill, point, reduced);
      return;
    }
    const rect = layoutRectInHost(host, element);
    if (!rect) return;
    activeRef.current = element;
    const freshPill = pillRef.current !== pill;
    pillRef.current = pill;
    if (!engineRef.current.isInside() || freshPill) engineRef.current.enter(pill, rect, point, reduced);
    else engineRef.current.move(pill, rect, reduced);
  }, []);

  const showAt = useCallback((element: Element | null) => { movePillTo(element, null); }, [movePillTo]);
  const clear = useCallback(() => { movePillTo(null, null); }, [movePillTo]);

  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const host = containerRef.current;
    const item = (event.target as Element | null)?.closest(selector) ?? null;
    if (!host || !item) return;
    const entering = !engineRef.current.isInside() || pillRef.current !== findPill(host);
    if (entering || item !== activeRef.current) {
      movePillTo(item, entering ? pointerInHost(host, event.clientX, event.clientY) : null);
    }
  }, [selector, movePillTo]);

  const onPointerLeave = useCallback((event?: PointerEvent<HTMLElement>) => {
    const host = containerRef.current;
    if (itemFocused(host, selector)) return;
    const pt = host && event ? pointerInHost(host, event.clientX, event.clientY) : null;
    movePillTo(null, pt);
  }, [selector, movePillTo]);

  const onFocusCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    if (!target || target === event.currentTarget) return;
    const item = target.closest?.(selector) ?? null;
    if (!item) return;
    try { if (!item.matches(":focus-visible")) return; } catch { /* jsdom fallback */ }
    movePillTo(item, null);
  }, [selector, movePillTo]);

  const onBlurCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const host = containerRef.current;
    const next = (event.relatedTarget as Element | null)?.closest?.(selector) ?? null;
    if (next && host?.contains(next)) movePillTo(next, null);
    else if (!itemFocused(host, selector)) movePillTo(null, null);
  }, [selector, movePillTo]);

  useLayoutEffect(() => () => engineRef.current.cancel(), []);

  return {
    containerRef, pillStyle: INITIAL_PILL_STYLE,
    onPointerMove, onPointerLeave, onFocusCapture, onBlurCapture, showAt, clear,
  };
}

export function RovingPill({ style, className = "" }: { style: CSSProperties; className?: string }) {
  return createElement("span", { "aria-hidden": true, className: `forma-roving-pill ${className}`.trim(), style });
}
