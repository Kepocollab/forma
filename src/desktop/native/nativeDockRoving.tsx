/** Cached-rect roving highlight for NativeDock popover groups. Item boxes are measured once
 * per open/layout change (rAF-deferred on mount so frame 0 has zero sync layout reads); pointer
 * moves only write a compositor transform (no layout reads, no per-item background transition). */
import {
  useEffect, useRef, type FocusEvent, type JSX, type PointerEvent, type ReactNode, type RefObject,
} from "react";

const ITEM_SELECTOR = ".ns-item";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface CachedBox { readonly x: number; readonly y: number; }

export interface RovingPointerEvent {
  readonly pointerType: string;
  readonly target: EventTarget | null;
}

export interface RovingFocusEvent {
  readonly target: EventTarget | null;
  readonly currentTarget: EventTarget | null;
  readonly relatedTarget?: EventTarget | null;
}

export interface NativeRovingController {
  readonly mount: () => (() => void) | undefined;
  readonly onPointerMove: (event: RovingPointerEvent) => void;
  readonly onPointerLeave: () => void;
  readonly onFocusCapture: (event: RovingFocusEvent) => void;
  readonly onBlurCapture: (event: RovingFocusEvent) => void;
}

function itemFrom(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as Element).closest !== "function") return null;
  return (target as Element).closest<HTMLElement>(ITEM_SELECTOR);
}

function focusVisibleItem(host: HTMLElement | null): HTMLElement | null {
  if (!host) return null;
  try { return host.querySelector<HTMLElement>(`${ITEM_SELECTOR}:focus-visible`); } catch { return null; }
}

export function createNativeRovingController(
  getHost: () => HTMLElement | null,
  getPill: () => HTMLElement | null,
): NativeRovingController {
  let cache = new Map<HTMLElement, CachedBox>();
  let active: HTMLElement | null = null;
  let hover: HTMLElement | null = null;
  let shown = false;
  let transitionRaf = 0;
  let measureRaf = 0;

  const cancelTransitionRaf = () => {
    if (transitionRaf) {
      cancelAnimationFrame(transitionRaf);
      transitionRaf = 0;
    }
  };

  const cancelMeasureRaf = () => {
    if (measureRaf) {
      cancelAnimationFrame(measureRaf);
      measureRaf = 0;
    }
  };

  const hide = () => {
    cancelTransitionRaf();
    active = null;
    shown = false;
    const pill = getPill();
    if (pill) {
      pill.style.opacity = "0";
      pill.style.transition = "";
    }
  };

  const place = (item: HTMLElement, box: CachedBox) => {
    const pill = getPill();
    if (!pill) return;
    active = item;
    const transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
    if (!shown && !prefersReducedMotion()) {
      // First entry: commit snapped position through frame paint with transition disabled,
      // then re-enable CSS glide on the following frame (zero sync reflow).
      cancelTransitionRaf();
      pill.style.transition = "none";
      pill.style.transform = transform;
      pill.style.opacity = "1";
      transitionRaf = requestAnimationFrame(() => {
        transitionRaf = requestAnimationFrame(() => {
          transitionRaf = 0;
          const p = getPill();
          if (p && shown) p.style.transition = "";
        });
      });
    } else {
      cancelTransitionRaf();
      pill.style.transition = "";
      pill.style.transform = transform;
      pill.style.opacity = "1";
    }
    shown = true;
  };

  const measure = () => {
    cancelMeasureRaf();
    const host = getHost();
    const prev = cache;
    const next = new Map<HTMLElement, CachedBox>();
    if (host) {
      for (const item of host.querySelectorAll<HTMLElement>(ITEM_SELECTOR)) {
        next.set(item, { x: item.offsetLeft, y: item.offsetTop });
      }
    }
    cache = next;
    const box = active ? next.get(active) : undefined;
    if (active && box) {
      const old = prev.get(active);
      if (!old || old.x !== box.x || old.y !== box.y) place(active, box);
    }
  };

  const scheduleMeasure = () => {
    if (measureRaf) return;
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0;
      measure();
    });
  };

  const boxFor = (item: HTMLElement): CachedBox | undefined => {
    const cached = cache.get(item);
    if (cached) return cached;
    measure();
    return cache.get(item);
  };

  const mount = (): (() => void) | undefined => {
    const host = getHost();
    if (!host) return undefined;
    cancelTransitionRaf();
    cancelMeasureRaf();
    active = null;
    hover = null;
    shown = false;
    const pill = getPill();
    if (pill) {
      pill.style.opacity = "0";
      pill.style.transition = "";
    }
    cache.clear();
    scheduleMeasure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(host);
    window.addEventListener("resize", scheduleMeasure);
    return () => {
      cancelTransitionRaf();
      cancelMeasureRaf();
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
    };
  };

  const onPointerMove = (event: RovingPointerEvent) => {
    if (event.pointerType === "touch") return;
    const host = getHost();
    const item = itemFrom(event.target);
    if (!host || !item || !host.contains(item)) return;
    hover = item;
    if (item === active && shown) return;
    const box = boxFor(item);
    if (box) place(item, box);
  };

  const onPointerLeave = () => {
    const host = getHost();
    hover = null;
    const focused = focusVisibleItem(host);
    if (focused) {
      if (focused === active && shown) return;
      const box = boxFor(focused);
      if (box) { place(focused, box); return; }
    }
    hide();
  };

  const onFocusCapture = (event: RovingFocusEvent) => {
    const item = itemFrom(event.target);
    if (!item || item === event.currentTarget) return;
    try { if (!item.matches(":focus-visible")) return; } catch { return; }
    if (item === active && shown) return;
    const box = boxFor(item);
    if (box) place(item, box);
  };

  const onBlurCapture = (event: RovingFocusEvent) => {
    const host = getHost();
    const next = itemFrom(event.relatedTarget ?? null);
    const nextItem = next && host?.contains(next) ? next : focusVisibleItem(host);
    const hovered = hover && host?.contains(hover) ? hover : null;
    const target = nextItem ?? hovered;
    if (target) {
      if (target === active && shown) return;
      const box = boxFor(target);
      if (box) { place(target, box); return; }
    }
    hide();
  };

  return { mount, onPointerMove, onPointerLeave, onFocusCapture, onBlurCapture };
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
  const ctrlRef = useRef<NativeRovingController | null>(null);
  if (!ctrlRef.current) {
    ctrlRef.current = createNativeRovingController(() => hostRef.current, () => pillRef.current);
  }
  const ctrl = ctrlRef.current;

  useEffect(() => ctrl.mount(), [ctrl, itemsKey]);

  return {
    hostRef,
    pillRef,
    onPointerMove: ctrl.onPointerMove,
    onPointerLeave: ctrl.onPointerLeave,
    onFocusCapture: ctrl.onFocusCapture,
    onBlurCapture: ctrl.onBlurCapture,
  };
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
      onPointerOver={roving.onPointerMove} onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <span ref={roving.pillRef} className="ns-roving" aria-hidden="true" />
      {children}
    </div>
  );
}
