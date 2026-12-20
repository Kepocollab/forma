/* Micro-animations GPU partagées des 5 outils Vivant (roll React-safe, FLIP Frigo, chute/glisse, tampons). */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { EASE, anim, prefersReduced } from "../cadre/outilKit";
import { fridgeTilt } from "./vivantLogic";

/** Triggers a vertical roll transition whenever a React-rendered readout string changes. */
export function useRollReveal(elRef: RefObject<HTMLElement | null>, value: string): void {
  const prevRef = useRef(value);
  useEffect(() => {
    if (prevRef.current === value) return;
    const before = parseFloat(prevRef.current.replace(/[^\d,.-]/g, "").replace(",", "."));
    const after = parseFloat(value.replace(/[^\d,.-]/g, "").replace(",", "."));
    prevRef.current = value;
    const up = Number.isFinite(before) && Number.isFinite(after) ? after >= before : true;
    anim(
      elRef.current,
      [{ transform: `translateY(${up ? 42 : -42}%)`, opacity: 0 }, { transform: "translateY(0)", opacity: 1 }],
      { duration: 240, easing: EASE.settle },
    );
  }, [elRef, value]);
}

/** Runs FLIP transitions & newly-added snap animations on FridgeMagnets list items. */
export function useFridgeFlip(
  ulRef: RefObject<HTMLUListElement | null>,
  layoutKey: string,
  pendingNewIdsRef: RefObject<number[]>,
): void {
  const prevRectsRef = useRef<Map<number, { left: number; top: number }>>(new Map());
  const flipAnimsRef = useRef<Map<number, Animation>>(new Map());

  useEffect(() => {
    return () => {
      flipAnimsRef.current.forEach((a) => a.cancel());
      flipAnimsRef.current.clear();
    };
  }, []);

  useLayoutEffect(() => {
    const ul = ulRef.current;
    if (!ul) return;
    flipAnimsRef.current.forEach((a) => a.cancel());
    flipAnimsRef.current.clear();
    const box = ul.getBoundingClientRect();
    const nextRects = new Map<number, { left: number; top: number }>();
    const reduce = prefersReduced();
    const pending = pendingNewIdsRef.current;
    ul.querySelectorAll<HTMLLIElement>("li[data-fridge-id]").forEach((li) => {
      const id = Number(li.dataset.fridgeId);
      if (!Number.isFinite(id)) return;
      const r = li.getBoundingClientRect();
      const cur = { left: r.left - box.left, top: r.top - box.top };
      nextRects.set(id, cur);
      if (reduce) return;
      const tilt = fridgeTilt(id);
      if (pending.includes(id)) {
        anim(li, [{ transform: "translateY(-14px) rotate(-6deg)", opacity: 0 }, { transform: `rotate(${tilt}deg)`, opacity: 1 }], {
          duration: 320,
          easing: EASE.snap,
        });
        return;
      }
      const prev = prevRectsRef.current.get(id);
      if (prev) {
        const dx = prev.left - cur.left;
        const dy = prev.top - cur.top;
        if (Math.abs(dx) + Math.abs(dy) > 0.5 && typeof li.animate === "function") {
          flipAnimsRef.current.set(
            id,
            li.animate(
              [{ transform: `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) rotate(${tilt}deg)` }, { transform: `rotate(${tilt}deg)` }],
              { duration: 260, easing: EASE.morph },
            ),
          );
        }
      }
    });
    prevRectsRef.current = nextRects;
    if (pending.length > 0) pendingNewIdsRef.current = [];
  }, [ulRef, layoutKey, pendingNewIdsRef]);
}

/** Animates eaten (slide X) or tossed (drop + rotate) fridge magnets before removal. */
export function animateFridgeRemoval(
  ul: HTMLUListElement | null,
  targets: ReadonlySet<string>,
  how: "eat" | "toss",
  onDone: () => void,
): boolean {
  const lis = Array.from(ul?.querySelectorAll<HTMLLIElement>("li[data-fridge-id]") ?? [])
    .filter((li) => li.dataset.fridgeId && targets.has(li.dataset.fridgeId));
  if (lis.length === 0 || prefersReduced() || typeof lis[0]?.animate !== "function") {
    onDone();
    return false;
  }
  const kfs = how === "eat"
    ? [{ transform: "none", opacity: 1 }, { transform: "translateX(40px)", opacity: 0 }]
    : [{ transform: "none", opacity: 1 }, { transform: "translateY(60px) rotate(10deg)", opacity: 0 }];
  const anims = lis.map((li) =>
    li.animate(kfs, { duration: how === "eat" ? 320 : 420, easing: how === "eat" ? EASE.settle : EASE.fall, fill: "forwards" }),
  );
  if (anims[0]) anims[0].onfinish = onDone;
  else onDone();
  return true;
}

/** Replays the snap signature across all fridge magnets on the door. */
export function animateFridgeSignature(ul: HTMLUListElement | null): void {
  if (prefersReduced() || !ul) return;
  ul.querySelectorAll<HTMLLIElement>("li[data-fridge-id]").forEach((li, k) => {
    const tilt = li.style.getPropertyValue("--t") || "0deg";
    anim(
      li,
      [{ transform: "translateY(-14px) rotate(-6deg)", opacity: 0 }, { transform: `rotate(${tilt})`, opacity: 1 }],
      { duration: 320, delay: k * 70, easing: EASE.snap, fill: "backwards" },
    );
  });
}
