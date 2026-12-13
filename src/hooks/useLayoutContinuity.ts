import { useEffect, type RefObject } from "react";

const ACTIVE_DRAG = '[data-dragging="true"],[data-gesture="true"],[data-grab="true"],[data-turning]';
const TEXT_MUTATION_CONTROL = 'input, textarea, select, [contenteditable], [role="radio"], [role="checkbox"], [role="switch"], [role="tab"]';

function isInteractiveTextMutation(root: HTMLElement): boolean {
  const active = document.activeElement;
  if (!(active instanceof Element) || !root.contains(active)) return false;
  if (active.matches(TEXT_MUTATION_CONTROL)) return true;
  return Boolean(active.closest('[data-testid="review-deck"], .rd-deck'));
}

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

function isBuildingTree(root: HTMLElement): boolean {
  return root.dataset.building === "true" || Boolean(root.closest('[data-building="true"]'));
}

/**
 * Eliminates harsh vertical layout jumps whenever structural blocks mount,
 * reorder, or explicitly expand inside a container. Pauses completely while
 * `data-building="true"` streams in to keep progressive generation stutter-free.
 */
export function useLayoutContinuity(ref: RefObject<HTMLElement | null>, resetKey?: string): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined") return;

    const prevTops = new WeakMap<HTMLElement, number>();
    const flights = new WeakMap<HTMLElement, Animation>();
    const observed = new Set<HTMLElement>();
    let prevKids: HTMLElement[] = [];
    let expansionUntil = 0;
    let primed = false;
    let pendingRaf = 0;
    let pendingChildMutation = false;

    const getKids = (): HTMLElement[] =>
      Array.from(root.children).filter((n): n is HTMLElement => n instanceof HTMLElement && n.offsetParent !== null);

    const record = (kids: HTMLElement[]) => {
      for (const el of kids) prevTops.set(el, layoutTop(el, root));
      prevKids = kids;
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

    const reconcile = (fromChildMutation = false) => {
      if (isBuildingTree(root)) {
        primed = false;
        return;
      }
      const kids = getKids();
      const structureChanged = fromChildMutation || kids.length !== prevKids.length || kids.some((el, i) => el !== prevKids[i]);
      const explicitExpansion = performance.now() <= expansionUntil;
      if (!primed || reducedMotion() || root.querySelector(ACTIVE_DRAG) || isInteractiveTextMutation(root) || (!structureChanged && !explicitExpansion)) {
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
        if (Math.abs(dy) >= 12 && Math.abs(dy) <= 720) moves.push({ el, dy });
      }
      prevKids = kids;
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

    const scheduleReconcile = (fromChildMutation: boolean) => {
      if (fromChildMutation) pendingChildMutation = true;
      if (pendingRaf) return;
      pendingRaf = window.requestAnimationFrame(() => {
        pendingRaf = 0;
        const childChange = pendingChildMutation;
        pendingChildMutation = false;
        reconcile(childChange);
      });
    };

    const ro = new ResizeObserver(() => scheduleReconcile(false));
    const mo = new MutationObserver((records) => {
      if (isBuildingTree(root)) {
        primed = false;
        return;
      }
      const hasChildList = records.some((r) => r.type === "childList");
      if (records.some((r) => r.type === "attributes" && r.attributeName !== "data-building") && !isInteractiveTextMutation(root)) {
        expansionUntil = performance.now() + 140;
      }
      if (hasChildList) {
        const kids = getKids();
        syncObserved(ro, kids);
      }
      scheduleReconcile(hasChildList);
    });

    if (!isBuildingTree(root)) {
      const initial = getKids();
      record(initial);
      syncObserved(ro, initial);
    }
    ro.observe(root);
    mo.observe(root, { childList: true, attributes: true, attributeFilter: ["open", "aria-expanded", "data-building"], subtree: true });
    const raf = window.requestAnimationFrame(() => {
      if (!isBuildingTree(root)) {
        record(getKids());
        primed = true;
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      if (pendingRaf) window.cancelAnimationFrame(pendingRaf);
      ro.disconnect();
      mo.disconnect();
      for (const el of observed) flights.get(el)?.cancel();
      observed.clear();
    };
  }, [ref, resetKey]);
}
