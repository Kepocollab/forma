/**
 * Cached on-screen bounding box of the companion's slot.
 * Uses ResizeObserver + passive scroll/resize invalidation so rAF and drag
 * loops perform ZERO synchronous layout reads or timer polling.
 */
export class SlotRect {
  private box: DOMRect | null = null;
  private dirty = true;
  private readonly ro: ResizeObserver | null = null;
  private readonly invalidate = (): void => { this.dirty = true; };

  constructor(private readonly el: Element) {
    window.addEventListener("resize", this.invalidate, { passive: true });
    window.addEventListener("scroll", this.invalidate, { passive: true, capture: true });
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(this.invalidate);
      this.ro.observe(el);
      const center = el.closest(".fm-companion-center") ?? el.parentElement;
      if (center && center !== el) this.ro.observe(center);
    }
  }

  /** Returns cached box; only reads layout if dirty or never measured. */
  get(): DOMRect {
    if (this.dirty || !this.box) {
      this.box = this.el.getBoundingClientRect();
      this.dirty = false;
    }
    return this.box;
  }

  /** Forces an immediate refresh on explicit pointer grab. */
  refresh(): DOMRect {
    this.box = this.el.getBoundingClientRect();
    this.dirty = false;
    return this.box;
  }

  destroy(): void {
    this.ro?.disconnect();
    window.removeEventListener("resize", this.invalidate);
    window.removeEventListener("scroll", this.invalidate, { capture: true });
  }
}
