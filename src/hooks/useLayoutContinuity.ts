import { useEffect, type RefObject } from "react";

const ACTIVE_DRAG = '[data-dragging="true"],[data-gesture="true"],[data-grab="true"],[data-turning]';

function offsetFromDocument(el: HTMLElement): number {
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur) {
    top += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return top;
}

function layoutTop(el: HTMLElement, ancestor: HTMLElement): number {
  return offsetFromDocument(el) - offsetFromDocument(ancestor);
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Eliminates harsh vertical layout jumps whenever content grows, shrinks,
 * streams in, or expands inside a container. Tracks each child's pure layout
 * offset (immune to scroll and GPU transforms) and glides shifted siblings
 * smoothly into their new positions on the compositor thread.
 */
export function useLayoutContinuity(ref: RefObject<HTMLElement | null>, resetKey?: string): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined") return;

    const prevTops = new WeakMap<HTMLElement, number>();
    const flights = new WeakMap<HTMLElement, Animation>();
    const observed = new Set<HTMLElement>();
    let primed = false;

    const getKids = (): HTMLElement[] =>
      Array.from(root.children).filter((n): n is HTMLElement => n instanceof HTMLElement && n.offsetParent !== null);

    const record = (kids: HTMLElement[]) => {
      for (const el of kids) prevTops.set(el, layoutTop(el, root));
    };

    const syncObserved = (ro: ResizeObserver, kids: HTMLElement[]) => {
      const nextSet = new Set(kids);
      for (const el of observed) {
        if (!nextSet.has(el)) { ro.unobserve(el); observed.delete(el); }
      }
      for (const el of kids) {
        if (!observed.has(el)) { ro.observe(el); observed.add(el); }
      }
    };

    const reconcile = () => {
      const kids = getKids();
      if (!primed || reducedMotion() || root.querySelector(ACTIVE_DRAG)) {
        record(kids);
        primed = true;
        return;
      }
      const moves: Array<{ el: HTMLElement; dy: number }> = [];
      for (const el of kids) {
        const nextTop = layoutTop(el, root);
        const oldTop = prevTops.get(el);
        prevTops.set(el, nextTop);
        if (oldTop === undefined) continue;
        const dy = oldTop - nextTop;
        if (Math.abs(dy) >= 2 && Math.abs(dy) <= 720) moves.push({ el, dy });
      }
      for (const { el, dy } of moves) {
        if (typeof el.animate !== "function") continue;
        flights.get(el)?.cancel();
        const duration = Math.min(360, Math.max(220, Math.round(210 + Math.abs(dy) * 0.42)));
        try {
          const anim = el.animate(
            [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            { duration, easing: "cubic-bezier(0.45, 0, 0.15, 1)", composite: "add" },
          );
          flights.set(el, anim);
          anim.onfinish = () => { if (flights.get(el) === anim) flights.delete(el); };
        } catch {
          /* Ignore unsupported composite modes in test DOMs. */
        }
      }
    };

    const ro = new ResizeObserver(reconcile);
    const mo = new MutationObserver(() => {
      const kids = getKids();
      syncObserved(ro, kids);
      reconcile();
    });

    const initial = getKids();
    record(initial);
    syncObserved(ro, initial);
    ro.observe(root);
    mo.observe(root, { childList: true });
    const raf = window.requestAnimationFrame(() => { record(getKids()); primed = true; });

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      for (const el of observed) flights.get(el)?.cancel();
      observed.clear();
    };
  }, [ref, resetKey]);
}
