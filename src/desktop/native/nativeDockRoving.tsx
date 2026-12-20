/** Cached-rect roving highlight for NativeDock popover groups. Item boxes are measured once
 * per open/layout change; pointer moves only write a compositor transform (no layout reads,
 * no per-item background transition). */
import {
  useCallback, useEffect, useRef, type FocusEvent, type JSX, type PointerEvent, type ReactNode, type RefObject,
} from "react";

const ITEM_SELECTOR = ".ns-item";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface CachedBox { readonly x: number; readonly y: number; }

function itemFrom(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as Element).closest !== "function") return null;
  return (target as Element).closest<HTMLElement>(ITEM_SELECTOR);
}

function focusVisibleItem(host: HTMLElement | null): HTMLElement | null {
  if (!host) return null;
  try { return host.querySelector<HTMLElement>(`${ITEM_SELECTOR}:focus-visible`); } catch { return null; }
}

export function useNativeRoving(itemsKey: string): {
  hostRef: RefObject<HTMLDivElement | null>;
  pillRef: RefObject<HTMLSpanElement | null>;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
  onFocusCapture: (event: FocusEvent<HTMLDivElement>) => void;
  onBlurCapture: (event: FocusEvent<HTMLDivElement>) => void;
} {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const cacheRef = useRef(new Map<HTMLElement, CachedBox>());
  const activeRef = useRef<HTMLElement | null>(null);
  const hoverRef = useRef<HTMLElement | null>(null);
  const shownRef = useRef(false);

  const hide = useCallback(() => {
    activeRef.current = null;
    shownRef.current = false;
    if (pillRef.current) pillRef.current.style.opacity = "0";
  }, []);

  const place = useCallback((item: HTMLElement, box: CachedBox) => {
    const pill = pillRef.current;
    if (!pill) return;
    activeRef.current = item;
    const transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
    if (!shownRef.current && !prefersReducedMotion()) {
      // First entry: snap while still transparent, commit the position, then hand over to CSS glide.
      pill.style.transition = "none";
      pill.style.transform = transform;
      pill.style.opacity = "1";
      void pill.offsetWidth;
      pill.style.transition = "";
    } else {
      pill.style.transform = transform;
      pill.style.opacity = "1";
    }
    shownRef.current = true;
  }, []);

  const measure = useCallback(() => {
    const host = hostRef.current;
    const next = new Map<HTMLElement, CachedBox>();
    if (host) {
      for (const item of host.querySelectorAll<HTMLElement>(ITEM_SELECTOR)) {
        next.set(item, { x: item.offsetLeft, y: item.offsetTop });
      }
    }
    cacheRef.current = next;
    const current = activeRef.current;
    const box = current ? next.get(current) : undefined;
    if (current && box) place(current, box);
  }, [place]);

  const boxFor = useCallback((item: HTMLElement): CachedBox | undefined => {
    const cached = cacheRef.current.get(item);
    if (cached) return cached;
    measure();
    return cacheRef.current.get(item);
  }, [measure]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    activeRef.current = null;
    hoverRef.current = null;
    shownRef.current = false;
    if (pillRef.current) {
      pillRef.current.style.opacity = "0";
      pillRef.current.style.transition = "";
    }
    measure();
    let measureRaf = 0;
    const scheduleMeasure = () => {
      if (measureRaf) return;
      measureRaf = requestAnimationFrame(() => {
        measureRaf = 0;
        measure();
      });
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(host);
    window.addEventListener("resize", scheduleMeasure);
    return () => {
      if (measureRaf) cancelAnimationFrame(measureRaf);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [itemsKey, measure]);

  const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const host = hostRef.current;
    const item = itemFrom(event.target);
    if (!host || !item || !host.contains(item)) return;
    hoverRef.current = item;
    if (item === activeRef.current) return;
    const box = boxFor(item);
    if (box) place(item, box);
  }, [boxFor, place]);

  const onPointerLeave = useCallback(() => {
    const host = hostRef.current;
    hoverRef.current = null;
    const focused = focusVisibleItem(host);
    const box = focused ? boxFor(focused) : undefined;
    if (focused && box) { place(focused, box); return; }
    hide();
  }, [boxFor, hide, place]);

  const onFocusCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const item = itemFrom(event.target);
    if (!item || item === event.currentTarget) return;
    try { if (!item.matches(":focus-visible")) return; } catch { return; }
    const box = boxFor(item);
    if (box) place(item, box);
  }, [boxFor, place]);

  const onBlurCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    const next = itemFrom(event.relatedTarget);
    const nextItem = next && host?.contains(next) ? next : focusVisibleItem(host);
    const hovered = hoverRef.current && host?.contains(hoverRef.current) ? hoverRef.current : null;
    const target = nextItem ?? hovered;
    if (target) {
      const box = boxFor(target);
      if (box) { place(target, box); return; }
    }
    hide();
  }, [boxFor, hide, place]);

  return { hostRef, pillRef, onPointerMove, onPointerLeave, onFocusCapture, onBlurCapture };
}

export interface NativeRovingGroupProps {
  className: string;
  role?: "menu";
  ariaLabel?: string;
  itemsKey?: string;
  children: ReactNode;
}

export function NativeRovingGroup({
  className, role, ariaLabel, itemsKey = "", children,
}: NativeRovingGroupProps): JSX.Element {
  const roving = useNativeRoving(itemsKey);
  return (
    <div ref={roving.hostRef} className={className} role={role} aria-label={ariaLabel}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <span ref={roving.pillRef} className="ns-roving" aria-hidden="true" />
      {children}
    </div>
  );
}
