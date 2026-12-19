/**
 * The home gallery during the intro: hidden under the wall of chat, then each
 * visible tile appears, in place and in order, the moment the snap's wave
 * reaches it. Web Animations on opacity and transform only: the compositor
 * runs them, the main thread stays free for the Trait.
 */
const SETTLE = "cubic-bezier(.16, 1, .3, 1)";

export class IntroField {
  private anims: Animation[] = [];

  constructor(private readonly field: HTMLElement | null) {}

  /** Before the first paint: the tiles wait under the wall, the marquee holds still. */
  hide(): void {
    if (this.field) this.field.dataset.intro = "wall";
  }

  /** Wave from (x, y) in viewport px; `arrival(d)` is when it reaches distance d, in ms. */
  reveal(x: number, y: number, arrival: (dist: number) => number): void {
    const field = this.field;
    if (!field) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      field.dataset.intro = "reveal";
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const seen = [...field.querySelectorAll<HTMLElement>(".fm-bg-tile")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw && r.width > 0 && r.height > 0);
    for (const { el, r } of seen) {
      // Touched at its nearest edge; nudged in from the snap's side, as if carried by the wave.
      const near = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      const cx = (r.left + r.right) / 2 - x, cy = (r.top + r.bottom) / 2 - y;
      const n = Math.max(1, Math.hypot(cx, cy));
      const from = `translate3d(${(-cx / n * 18).toFixed(1)}px, ${(-cy / n * 18).toFixed(1)}px, 0) scale(.93)`;
      this.anims.push(el.animate(
        [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }],
        { duration: 640, delay: arrival(near) - 40, easing: SETTLE, fill: "backwards" },
      ));
    }
    // Written only after every read above; the animations' backward fill keeps the tiles hidden.
    // The marquee stays still until the intro ends: restarting it now would stall the wave.
    field.dataset.intro = "reveal";
  }

  /** Interrupted: everything lands at once. */
  release(): void {
    for (const anim of this.anims) if (anim.playState !== "finished") anim.finish();
    this.anims = [];
    if (this.field?.dataset.intro) delete this.field.dataset.intro;
  }
}
