/**
 * Adds a class so its CSS animation plays from the start, without the usual
 * forced reflow: if the class is already there it is removed now and put back
 * on the next frame.
 */
export function addFresh(el: Element, cls: string): void {
  if (!el.classList.contains(cls)) { el.classList.add(cls); return; }
  el.classList.remove(cls);
  window.requestAnimationFrame(() => el.classList.add(cls));
}
