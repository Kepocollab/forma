import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { LiquidTime } from "../outils/temps/LiquidTime";

const NUM_RUN_RE = /(\d+(?:[\s\u00a0\u202f]\d{3})*(?:[.,]\d+)?)/g;
const PROSE_WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]{4,}/g;
const FLIP_EASING = "cubic-bezier(0.45, 0, 0.15, 1)";

/** Shared context so BudgetSlice pauses LiquidTime during BudgetStatusBar divider drags. */
export const BudgetDragContext = createContext<boolean>(false);

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True after client hydration, preserving exact plain-text markup during SSR. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);
  return hydrated;
}

/** Renders numeric runs through LiquidTime post-hydration while leaving non-numeric prose untouched. */
export function LiquidValue({
  text, active = true, numericOnly = false,
}: { text: string; active?: boolean; numericOnly?: boolean }) {
  const hydrated = useHydrated();
  if (!hydrated || !active || !/\d/.test(text) || prefersReducedMotion()) return <>{text}</>;
  if (numericOnly && (text.length > 28 || (text.match(PROSE_WORD_RE)?.length ?? 0) > 2)) {
    return <>{text}</>;
  }
  const parts = text.split(NUM_RUN_RE);
  if (parts.length <= 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 && part.length > 0
          ? <LiquidTime key={idx} text={part} running={false} done={false} />
          : part,
      )}
    </>
  );
}

/** Tracks active pointer dragging on a nested native range input without modifying FormaRange. */
export function useRangeDragActive(): {
  dragging: boolean;
  onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => void;
} {
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { cleanupRef.current?.(); cleanupRef.current = null; }, []);

  const onPointerDownCapture = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.pointerType === "touch" && !event.isPrimary)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches('input[type="range"]')) return;
    cleanupRef.current?.();
    setDragging(true);
    const stop = () => {
      cleanupRef.current = null;
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
      setDragging(false);
    };
    cleanupRef.current = stop;
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
  }, []);

  return { dragging, onPointerDownCapture };
}

/** Runs a compositor-only WAAPI translate3d FLIP pass whenever list order or membership changes. */
export function useListFlip(
  listRef: RefObject<HTMLElement | null>,
  orderKey: string,
  selector: string,
  idAttr: "rowId" | "timelineId" | "checkId" | "criterionId",
  duration = 280,
): void {
  const prevTops = useRef(new Map<string, number>());
  const anims = useRef(new Map<string, Animation>());

  useEffect(() => () => {
    anims.current.forEach((anim) => anim.cancel());
    anims.current.clear();
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduce = prefersReducedMotion();
    const nodes = list.querySelectorAll<HTMLElement>(selector);
    const nextTops = new Map<string, number>();
    const moved: { el: HTMLElement; dy: number; id: string }[] = [];
    for (const el of nodes) {
      const id = el.dataset[idAttr];
      if (!id) continue;
      const top = el.offsetTop;
      nextTops.set(id, top);
      if (reduce) continue;
      const prev = prevTops.current.get(id);
      if (prev === undefined) continue;
      const dy = prev - top;
      if (Math.abs(dy) >= 2) moved.push({ el, dy, id });
    }
    prevTops.current = nextTops;
    if (reduce) return;
    for (const { el, dy, id } of moved) {
      if (typeof el.animate !== "function") continue;
      anims.current.get(id)?.cancel();
      anims.current.set(id, el.animate(
        [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        { duration, easing: FLIP_EASING },
      ));
    }
  }, [listRef, orderKey, selector, idAttr, duration]);
}

/** Delays removal callback so GPU exit transitions can finish (instant under reduced motion). */
export function useDeferredRemove(onRemove: (() => void) | undefined, delay = 220): {
  closing: boolean;
  trigger: () => void;
} {
  const [closing, setClosing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const removeRef = useRef(onRemove);
  removeRef.current = onRemove;

  useEffect(() => () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const trigger = useCallback(() => {
    if (!removeRef.current || timerRef.current !== null) return;
    if (prefersReducedMotion()) {
      removeRef.current();
      return;
    }
    setClosing(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      removeRef.current?.();
    }, delay);
  }, [delay]);

  return { closing, trigger };
}
