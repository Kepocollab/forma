let origin: { bounds: DOMRect; stamp: number } | null = null;

export function captureCreationOrigin(element: HTMLElement | null) {
  if (element && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    origin = { bounds: element.getBoundingClientRect(), stamp: performance.now() };
  } else origin = null;
}

export function unfoldCreationShell(element: HTMLElement | null): Animation | undefined {
  const previous = origin;
  origin = null;
  if (!element || !previous || performance.now() - previous.stamp > 600 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = element.getBoundingClientRect();
  const from = previous.bounds;
  if (!to.width || !to.height || Math.abs(from.width - to.width) > to.width) return;
  return element.animate([
    { transformOrigin: "top left", transform:
      "translate3d(" + (from.left - to.left) + "px," + (from.top - to.top) + "px,0) scale(" + from.width / to.width + "," + from.height / to.height + ")", opacity: .8 },
    { transformOrigin: "top left", transform: "none", opacity: 1 },
  ], { duration: 410, easing: "cubic-bezier(.45,0,.15,1)" });
}
