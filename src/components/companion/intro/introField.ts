/**
 * The home gallery during the intro: the visible tiles drift tilted in disorder,
 * then snap straight column by column from the snap point outwards, and the
 * marquee resumes. Everything runs as Web Animations on transforms, so the
 * compositor moves the cards and the main thread stays free for the Trait.
 */
interface Pose { dx: number; dy: number; r: number }
/** Positions are read once at the start, so the snap itself never touches layout. */
interface Tile { el: HTMLElement; a: Pose; b: Pose; col: number; y: number; anim: Animation | null; straight: boolean; done: boolean }

const OVERSHOOT = "cubic-bezier(.34, 1.56, .64, 1)";
const rand = (span: number): number => (Math.random() - 0.5) * span;

function css({ dx, dy, r }: Pose): string {
  return `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${r.toFixed(2)}deg)`;
}

/** Where the sway is right now, from the animation's own clock: no style flush. */
function current(tile: Tile): Pose | null {
  const p = tile.anim?.effect?.getComputedTiming().progress;
  if (p === null || p === undefined) return null;
  const { a, b } = tile;
  return { dx: a.dx + (b.dx - a.dx) * p, dy: a.dy + (b.dy - a.dy) * p, r: a.r + (b.r - a.r) * p };
}

export class IntroField {
  private tiles: Tile[] = [];
  private colX: number[] = [];
  private settled = false;

  constructor(private readonly field: HTMLElement | null) {}

  chaos(): void {
    const field = this.field;
    if (!field) return;
    this.settled = false;
    const cols = [...field.querySelectorAll<HTMLElement>(".fm-bg-col")];
    this.colX = cols.map((col) => { const r = col.getBoundingClientRect(); return r.left + r.width / 2; });
    const vh = window.innerHeight;
    const seen = [...field.querySelectorAll<HTMLElement>(".fm-bg-tile")]
      .map((el) => ({ el, rect: el.getBoundingClientRect(), col: cols.findIndex((c) => c.contains(el)) }))
      .filter(({ rect }) => rect.bottom > -40 && rect.top < vh + 40);
    this.tiles = seen.map(({ el, rect, col }) => {
      const dx = rand(30), dy = rand(22), r = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8);
      const a = { dx: dx - 5, dy: dy + 4, r: r - 2.5 }, b = { dx: dx + 5, dy: dy - 4, r: r + 2.5 };
      const duration = 1600 + Math.random() * 1400;
      // A slow, endless sway between two nearby tilted poses.
      const anim = el.animate([{ transform: css(a) }, { transform: css(b) }],
        { duration, iterations: Infinity, direction: "alternate", easing: "ease-in-out", delay: -Math.random() * duration });
      return { el, a, b, col, y: rect.top, anim, straight: false, done: false };
    });
    // Written only after every read above.
    field.dataset.intro = "chaos";
  }

  /** Domino from the snap point: the nearest column straightens first. */
  order(originX: number, originY: number): void {
    const rank = this.colX.map((x, i) => ({ i, d: Math.abs(x - originX) })).sort((a, b) => a.d - b.d);
    for (const tile of this.tiles) {
      const order = Math.max(0, rank.findIndex((r) => r.i === tile.col));
      this.straighten(tile, 560, order * 38 + Math.min(200, Math.abs(tile.y - originY) * 0.12), OVERSHOOT);
    }
  }

  /** True once every tile is straight again. */
  frame(): boolean {
    if (this.settled || this.tiles.length === 0 || !this.tiles.every((t) => t.done)) return this.settled;
    this.settled = true;
    if (this.field?.dataset.intro) delete this.field.dataset.intro;
    return true;
  }

  /** Interrupted: the tiles glide straight from wherever they are. */
  release(): void {
    // Tiles already straightening just finish their move.
    for (const tile of this.tiles) if (!tile.straight) this.straighten(tile, 320, 0, "ease-out");
    if (this.field) delete this.field.dataset.intro;
    this.tiles = [];
  }

  private straighten(tile: Tile, duration: number, delay: number, easing: string): void {
    const at = current(tile);
    tile.straight = true;
    tile.anim?.cancel();
    const anim = tile.el.animate([{ transform: at ? css(at) : "none" }, { transform: "none" }],
      { duration, delay, easing, fill: "backwards" });
    tile.anim = anim;
    void anim.finished.then(() => { tile.done = true; }, () => {});
  }
}
