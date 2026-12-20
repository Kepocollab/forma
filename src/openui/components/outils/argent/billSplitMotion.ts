/* GPU exit-before-FLIP helpers for BillSplit dish & participant mutations. */
import { EASE, flip, prefersReduced } from "../cadre/outilKit";

export function exitBillElThenFlip(
  getEls: () => HTMLElement[],
  el: HTMLElement | null,
  keyframes: Keyframe[],
  mutate: () => void,
  track: (a: Animation) => void,
  untrack: (a: Animation) => void,
): void {
  if (!el || prefersReduced() || typeof el.animate !== "function") {
    flip(getEls, mutate);
    return;
  }
  const a = el.animate(keyframes, { duration: 170, easing: EASE.tactile, fill: "forwards" });
  track(a);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    untrack(a);
    flip(getEls, mutate);
  };
  a.onfinish = finish;
  a.oncancel = () => { untrack(a); };
}
