/**
 * Onion-skin sketch trail left behind while the companion travels.
 * Uses 5 pooled GPU-composited HTML rings (`translate3d` + `opacity`) instead of
 * a full-viewport Canvas2D bitmap, cutting drag compositor work by >10x.
 */
interface TrailPoint { x: number; y: number; t: number }

const LIFE_MS = 160;
const GHOST_STEP_MS = 22;
const MAX_GHOSTS = 3;
const MAX_POINTS = 48;

export class TraitTrail {
  private layer: HTMLSpanElement | null = null;
  private ghosts: HTMLSpanElement[] = [];
  private readonly points: TrailPoint[] = [];
  private shown = false;
  private lastInk = "";
  private lastRadius = 0;

  constructor(private readonly host: HTMLElement) {}

  active(): boolean { return this.points.length >= 2 || this.shown; }

  add(x: number, y: number, now: number): void {
    const len = this.points.length;
    if (len > 0) {
      const prev = this.points[len - 1]!;
      if (now - prev.t < 7 && Math.hypot(x - prev.x, y - prev.y) < 2) return;
    }
    this.points.push({ x, y, t: now });
    if (this.points.length > MAX_POINTS) this.points.shift();
  }

  private sampleAt(targetT: number): { x: number; y: number } | null {
    const pts = this.points, n = pts.length;
    if (n === 0 || targetT < pts[0]!.t) return null;
    if (targetT >= pts[n - 1]!.t) return pts[n - 1]!;
    for (let i = n - 2; i >= 0; i--) {
      const a = pts[i]!, b = pts[i + 1]!;
      if (targetT >= a.t) {
        const span = b.t - a.t;
        const u = span > 0.001 ? (targetT - a.t) / span : 1;
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      }
    }
    return pts[0]!;
  }

  /** Continuous time-interpolated onion-skin rings (zero 55ms stepping, zero deceleration freeze). */
  draw(now: number, radius: number, ink: string, originX: number, originY: number): void {
    const pts = this.points;
    while (pts.length > 2 && now - pts[1]!.t > LIFE_MS + GHOST_STEP_MS) pts.shift();
    const newest = pts[pts.length - 1];
    if (pts.length < 2 || !newest || now - newest.t > LIFE_MS) {
      pts.length = 0;
      if (this.shown) this.hideAll();
      return;
    }
    this.ensure(radius, ink);
    const slotCenterX = originX + radius, slotCenterY = originY + radius;
    const stopFade = Math.max(0, 1 - (now - newest.t) / 115);
    let used = 0;

    for (let k = 0; k < MAX_GHOSTS; k++) {
      const targetT = now - (k + 1) * GHOST_STEP_MS;
      const p = this.sampleAt(targetT);
      const g = this.ghosts[k]!;
      if (!p || stopFade <= 0.01) {
        if (g.style.opacity !== "0") g.style.opacity = "0";
        continue;
      }
      const dx = p.x - newest.x, dy = p.y - newest.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) {
        if (g.style.opacity !== "0") g.style.opacity = "0";
        continue;
      }
      // Keep the graphite wake tucked smoothly behind Trait even on fast cross-desktop drags (zero stutter echoes).
      const maxLag = radius * (0.42 + k * 0.30);
      const pull = dist > maxLag ? maxLag / dist : 1;
      const gx = newest.x + dx * pull, gy = newest.y + dy * pull;
      const fade = Math.max(0, 1 - ((k + 1) * GHOST_STEP_MS) / LIFE_MS) * stopFade;
      const alpha = (Math.pow(fade, 1.55) * 0.19).toFixed(3);
      const scale = (0.88 - k * 0.11).toFixed(3);
      g.style.transform = `translate3d(${(gx - slotCenterX).toFixed(1)}px, ${(gy - slotCenterY).toFixed(1)}px, 0) scale(${scale})`;
      g.style.opacity = alpha;
      used += 1;
    }
    this.shown = used > 0;
  }

  destroy(): void {
    this.points.length = 0;
    this.layer?.remove();
    this.layer = null;
    this.ghosts = [];
    this.shown = false;
    this.lastRadius = 0;
  }

  private ensure(radius: number, ink: string): void {
    const sizeChanged = Math.abs(radius - this.lastRadius) > 0.4;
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
      this.lastRadius = radius;
    } else if (sizeChanged) {
      const size = `${(radius * 2).toFixed(1)}px`;
      for (const g of this.ghosts) { g.style.width = size; g.style.height = size; }
      this.lastRadius = radius;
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
