/**
 * Onion-skin sketch trail left behind while the companion travels.
 * Uses 5 pooled GPU-composited HTML rings (`translate3d` + `opacity`) instead of
 * a full-viewport Canvas2D bitmap, cutting drag compositor work by >10x.
 */
interface TrailPoint { x: number; y: number; t: number }

const LIFE_MS = 420;
const MAX_GHOSTS = 5;

export class TraitTrail {
  private layer: HTMLSpanElement | null = null;
  private ghosts: HTMLSpanElement[] = [];
  private readonly points: TrailPoint[] = [];
  private shown = false;
  private lastInk = "";

  constructor(private readonly host: HTMLElement) {}

  active(): boolean { return this.points.length >= 2 || this.shown; }

  add(x: number, y: number, now: number): void {
    const len = this.points.length;
    if (len > 0) {
      const prev = this.points[len - 1]!;
      if (now - prev.t < 14 && Math.hypot(x - prev.x, y - prev.y) < 6) return;
    }
    this.points.push({ x, y, t: now });
  }

  /** Points are viewport coordinates; `originX/Y` is the slot's viewport top-left. */
  draw(now: number, radius: number, ink: string, originX: number, originY: number): void {
    const pts = this.points;
    while (pts.length > 0 && now - pts[0]!.t > LIFE_MS) pts.shift();
    if (pts.length < 2) {
      if (this.shown) this.hideAll();
      return;
    }
    this.ensure(radius, ink);
    const slotCenterX = originX + radius;
    const slotCenterY = originY + radius;
    let lastT = pts[pts.length - 1]!.t;
    let used = 0;

    for (let i = pts.length - 1; i >= 0 && used < MAX_GHOSTS; i--) {
      const p = pts[i]!;
      if (lastT - p.t < 55) continue;
      lastT = p.t;
      const g = this.ghosts[used]!;
      const alpha = ((1 - (now - p.t) / LIFE_MS) * 0.42).toFixed(3);
      const scale = (0.94 - used * 0.04).toFixed(2);
      g.style.transform = `translate3d(${(p.x - slotCenterX).toFixed(1)}px, ${(p.y - slotCenterY).toFixed(1)}px, 0) scale(${scale})`;
      g.style.opacity = alpha;
      used += 1;
    }
    for (let i = used; i < MAX_GHOSTS; i++) {
      const g = this.ghosts[i]!;
      if (g.style.opacity !== "0") g.style.opacity = "0";
    }
    this.shown = used > 0;
  }

  destroy(): void {
    this.points.length = 0;
    this.layer?.remove();
    this.layer = null;
    this.ghosts = [];
    this.shown = false;
  }

  private ensure(radius: number, ink: string): void {
    if (!this.layer) {
      const layer = document.createElement("span");
      layer.className = "trait-trail-layer";
      layer.setAttribute("aria-hidden", "true");
      const size = `${(radius * 2).toFixed(1)}px`;
      for (let i = 0; i < MAX_GHOSTS; i++) {
        const ring = document.createElement("span");
        ring.className = "trait-trail-ring";
        ring.style.width = size;
        ring.style.height = size;
        ring.style.opacity = "0";
        layer.appendChild(ring);
        this.ghosts.push(ring);
      }
      this.host.prepend(layer);
      this.layer = layer;
    }
    if (ink && ink !== this.lastInk) {
      this.lastInk = ink;
      this.layer.style.color = ink;
    }
  }

  private hideAll(): void {
    this.shown = false;
    for (const g of this.ghosts) g.style.opacity = "0";
  }
}
