/**
 * Cached on-screen bounding box of the companion's slot.
 * Uses ResizeObserver + passive scroll/resize + glide-wrapper transition tracking so rAF and drag
 * loops perform ZERO synchronous layout reads at rest while tracking 560ms wrapper glides live.
 */
const GLIDE_WINDOW_MS = 620;

export class SlotRect {
  private box: DOMRect | null = null;
  private dirty = true;
  private liveUntil = 0;
  private readonly ro: ResizeObserver | null = null;
  private readonly glide: HTMLElement | null = null;
  private readonly glideMo: MutationObserver | null = null;
  private readonly invalidate = (): void => { this.dirty = true; };
  private readonly onGlideStart = (e: Event): void => {
    if (e.target !== this.glide || (e as TransitionEvent).propertyName !== "transform") return;
    this.dirty = true;
    this.liveUntil = performance.now() + GLIDE_WINDOW_MS;
  };
  private readonly onGlideEnd = (e: Event): void => {
    if (e.target !== this.glide || (e as TransitionEvent).propertyName !== "transform") return;
    this.dirty = true;
    this.liveUntil = 0;
  };

  constructor(private readonly el: Element) {
    window.addEventListener("resize", this.invalidate, { passive: true });
    window.addEventListener("scroll", this.invalidate, { passive: true, capture: true });
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(this.invalidate);
      this.ro.observe(el);
      const center = el.closest(".fm-companion-center") ?? el.parentElement;
      if (center && center !== el) this.ro.observe(center);
    }
    this.glide = el.closest<HTMLElement>("[data-companion-glide]");
    if (this.glide) {
      this.glide.addEventListener("transitionstart", this.onGlideStart);
      this.glide.addEventListener("transitionend", this.onGlideEnd);
      if (typeof MutationObserver !== "undefined") {
        this.glideMo = new MutationObserver(() => {
          this.dirty = true;
          this.liveUntil = performance.now() + GLIDE_WINDOW_MS;
        });
        this.glideMo.observe(this.glide, { attributes: true, attributeFilter: ["style"] });
      }
    }
  }

  /** Returns cached box; reads live during active wrapper transitions or when dirty. */
  get(): DOMRect {
    const now = this.liveUntil > 0 ? performance.now() : 0;
    const gliding = this.liveUntil > 0 && now < this.liveUntil;
    if (this.liveUntil > 0 && !gliding) { this.liveUntil = 0; this.dirty = true; }
    if (this.dirty || !this.box || gliding) {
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
    this.glideMo?.disconnect();
    this.glide?.removeEventListener("transitionstart", this.onGlideStart);
    this.glide?.removeEventListener("transitionend", this.onGlideEnd);
    window.removeEventListener("resize", this.invalidate);
    window.removeEventListener("scroll", this.invalidate, { capture: true });
  }
}
