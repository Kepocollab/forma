import { createElement, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, PointerEvent, RefObject } from "react";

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
  onPointerLeave: () => void;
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
/** Tracks hover and focus through event delegation: no per-item refs required. */
export function useRovingHighlight(selector = "[data-roving-item]"): RovingHighlight {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const armedRef = useRef(false);
  const activeRef = useRef<Element | null>(null);
  const frameRef = useRef<number | null>(null);
  const [state, setState] = useState<RovingState>(ROVING_REST);
  const cancel = useCallback(() => {
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  }, []);

  const showAt = useCallback((element: Element | null) => {
    const host = containerRef.current;
    cancel();
    if (!host || !element || !host.contains(element)) {
      activeRef.current = null;
      setState((prev) => (prev.visible ? nextRoving(prev, null, armedRef.current, reducedMotion()).state : prev));
      return;
    }
    const bounds = host.getBoundingClientRect();
    const rect = rovingRect({
      left: bounds.left, top: bounds.top, clientLeft: host.clientLeft, clientTop: host.clientTop,
      scrollLeft: host.scrollLeft, scrollTop: host.scrollTop,
      scale: host.offsetWidth > 0 ? bounds.width / host.offsetWidth : 1,
    }, element.getBoundingClientRect());
    if (!rect) return;
    activeRef.current = element;
    const step = nextRoving(ROVING_REST, rect, armedRef.current, reducedMotion());
    setState(step.state);
    if (!step.arm) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      armedRef.current = true;
      setState((prev) => armRoving(prev));
    });
  }, [cancel]);

  const clear = useCallback(() => { showAt(null); }, [showAt]);
  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const item = (event.target as Element | null)?.closest(selector) ?? null;
    if (item && item !== activeRef.current) showAt(item);
  }, [selector, showAt]);
  const onPointerLeave = useCallback(() => {
    if (!itemFocused(containerRef.current, selector)) showAt(null);
  }, [selector, showAt]);
  const onFocusCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    if (!target || target === event.currentTarget) return;
    const item = target.closest?.(selector) ?? null;
    if (item) showAt(item);
  }, [selector, showAt]);
  const onBlurCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const host = containerRef.current;
    const next = (event.relatedTarget as Element | null)?.closest?.(selector) ?? null;
    if (next && host?.contains(next)) showAt(next);
    else if (!itemFocused(host, selector)) showAt(null);
  }, [selector, showAt]);

  useLayoutEffect(() => cancel, [cancel]);

  return {
    containerRef, pillStyle: rovingStyle(state),
    onPointerMove, onPointerLeave, onFocusCapture, onBlurCapture, showAt, clear,
  };
}

export function RovingPill({ style, className = "" }: { style: CSSProperties; className?: string }) {
  return createElement("span", { "aria-hidden": true, className: `forma-roving-pill ${className}`.trim(), style });
}
