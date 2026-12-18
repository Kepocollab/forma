/**
 * Helpers for the smooth "Masquer" return: the overlay keeps the retained app snapshot over the
 * main window rect, then fades it onto the live main window once Rust confirms main has painted.
 */

/** Resolves when the CSS opacity fade ends or after `timeoutMs`; immediate when motion is reduced. */
export function fadeOutReturnCover(element: HTMLElement | null, timeoutMs = 180): Promise<void> {
  if (!element || typeof window === "undefined" || prefersReturnReducedMotion()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      element.removeEventListener("transitionend", onEnd);
      resolve();
    };
    const onEnd = (event: Event) => {
      if (event.target !== element) return;
      if ((event as TransitionEvent).propertyName !== "opacity") return;
      finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    element.addEventListener("transitionend", onEnd);
  });
}

export function prefersReturnReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
