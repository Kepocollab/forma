export const MORPH = "cubic-bezier(.45,0,.15,1)";
export const TACTILE = "cubic-bezier(.22,.61,.36,1)";

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** WAAPI helper mirroring the reference: transform/opacity only, backwards fill, skipped under reduced motion. */
export function motion(el: Element | null | undefined, frames: Keyframe[], ms: number, delay = 0, easing = MORPH): Animation | null {
  if (!el || reducedMotion() || !el.isConnected || typeof (el as HTMLElement).animate !== "function") return null;
  if (el.getBoundingClientRect().width <= 0) return null;
  return (el as HTMLElement).animate(frames, { duration: ms, easing, delay, fill: "backwards" });
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Visual rect of an element relative to a container, including any running animation. */
export function visualRect(el: Element, container: Element): Rect {
  const a = el.getBoundingClientRect();
  const b = container.getBoundingClientRect();
  return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
}

/** FLIP one absolutely positioned element (transform-origin 0 0) from a painted rect to its committed one. */
export function flipTo(el: HTMLElement, from: Rect, to: Rect, ms: number, delay = 0): void {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const sx = to.w > 0 ? from.w / to.w : 1;
  const sy = to.h > 0 ? from.h / to.h : 1;
  el.getAnimations().forEach((animation) => {
    if ("transitionProperty" in animation || "animationName" in animation) return;
    animation.cancel();
  });
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(from.w - to.w) + Math.abs(from.h - to.h) < 0.1) return;
  const final = el.style.transform;
  motion(el, [{ transform: `${final} translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: final }], ms, delay);
}
