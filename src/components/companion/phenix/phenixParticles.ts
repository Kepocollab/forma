import { clamp, lerp, noiseAt, rng } from "./phenixField";

interface Base { x: number; y: number; life: number; max: number; }
interface StreakBase extends Base { px: number; py: number; vx: number; vy: number; s: number; }
interface Ember extends StreakBase { k: "ember"; }
interface Spark extends StreakBase { k: "spark"; }
interface Smoke extends Base { k: "smoke"; vx: number; vy: number; r: number; grow: number; rot: number; vr: number; peak: number; }
interface Grain extends Base { k: "grain"; vx: number; vy: number; s: number; }
interface Ash extends Base {
  k: "ash"; vx: number; vy: number; s: number; shape: number[]; rot: number; vr: number; ph: number; fr: number;
  heat: number; coal: number; tone: number; settled: boolean; fade: number | null;
}
type Particle = Ember | Spark | Smoke | Grain | Ash;
export interface Glow { x: number; y: number; a: number; }

const EMBER = Array.from({ length: 40 }, (_, i) => {
  const t = i / 39;
  const stops: ReadonlyArray<readonly [number, readonly [number, number, number]]> = [
    [0, [90, 18, 6]], [0.3, [200, 60, 12]], [0.6, [255, 140, 40]], [0.85, [255, 205, 120]], [1, [255, 246, 214]],
  ];
  let k = 0;
  while (k < stops.length - 2 && t > (stops[k + 1]?.[0] ?? 1)) k++;
  const [t0, c0] = stops[k] ?? stops[0]!, [t1, c1] = stops[k + 1] ?? stops[1]!;
  const f = clamp((t - t0) / (t1 - t0), 0, 1);
  return `rgb(${c0.map((c, j) => Math.round(lerp(c, c1[j] ?? c, f))).join(",")})`;
});
const ember = (t: number): string => EMBER[Math.round(clamp(t, 0, 1) * 39)] ?? "rgb(255,140,40)";

function sprite(size: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (g) paint(g);
  return c;
}
const glowSprite = (): HTMLCanvasElement => sprite(64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,170,80,1)"); gr.addColorStop(0.35, "rgba(255,110,30,.35)"); gr.addColorStop(1, "rgba(255,80,10,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
const smokeSprite = (rgb: string): HTMLCanvasElement => sprite(128, (g) => {
  const r = rng(5);
  for (let i = 0; i < 7; i++) {
    const x = 64 + (r() - 0.5) * 34, y = 64 + (r() - 0.5) * 34, rad = 26 + r() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${rgb},.2)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
});

/** Embers, sparks, smoke, graphite grains and an ash pile that stacks column by column. */
export class PhenixParticles {
  readonly list: Particle[] = [];
  glows: Glow[] = [];
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly glow = glowSprite();
  private readonly smoke = { light: smokeSprite("74,62,52"), dark: smokeSprite("196,186,174") };
  private readonly pile = { x0: 0, cols: new Float32Array(180), w: 2 };
  private w = 0; private h = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly dpr: number, private readonly k: number, public groundY: number) {
    this.ctx = canvas.getContext("2d");
    this.resize();
  }

  resize(): void { this.w = innerWidth; this.h = innerHeight; this.canvas.width = this.w * this.dpr; this.canvas.height = this.h * this.dpr; }
  resetPile(centerX: number): void { this.pile.x0 = centerX - (this.pile.cols.length * this.pile.w) / 2; this.pile.cols.fill(0); }
  airborneAsh(): boolean { return this.list.some((p) => p.k === "ash" && !p.settled); }
  clear(): void { this.list.length = 0; this.glows = []; }

  ember(x: number, y: number): void {
    const life = 0.6 + Math.random() * 1.3;
    this.list.push({ k: "ember", x, y, px: x, py: y, vx: (Math.random() - 0.5) * 50 * this.k, vy: (-40 - Math.random() * 90) * this.k, life, max: life, s: 0.7 + Math.random() * 1.5 });
  }
  spark(x: number, y: number, speed: number): void {
    const a = Math.random() * Math.PI * 2, v = speed * this.k * (0.4 + Math.random()), life = 0.22 + Math.random() * 0.35;
    this.list.push({ k: "spark", x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40 * this.k, life, max: life, s: 0.6 + Math.random() * 1.1 });
  }
  smokePuff(x: number, y: number, peak = 1): void {
    const life = 1.6 + Math.random() * 1.3, k = this.k;
    this.list.push({ k: "smoke", x, y, vx: (Math.random() - 0.5) * 12 * k, vy: (-26 - Math.random() * 30) * k, r: (10 + Math.random() * 10) * k,
      grow: (32 + Math.random() * 22) * k, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.8, life, max: life, peak: (0.4 + Math.random() * 0.4) * peak });
  }
  grain(x: number, y: number): void {
    const life = 0.25 + Math.random() * 0.3;
    this.list.push({ k: "grain", x, y, vx: (Math.random() - 0.5) * 30, vy: 10 + Math.random() * 30, life, max: life, s: 0.5 + Math.random() * 0.7 });
  }
  ash(x: number, y: number): void {
    const n = 4 + ((Math.random() * 2) | 0), s = 1 + Math.random() * 1.9, shape: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      shape.push(Math.cos(a) * s * (0.55 + Math.random() * 0.45), Math.sin(a) * s * (0.55 + Math.random() * 0.45));
    }
    this.list.push({ k: "ash", x, y, vx: (Math.random() - 0.5) * 46 * this.k, vy: (-18 - Math.random() * 50) * this.k, s, shape, rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 9, ph: Math.random() * 6, fr: 3 + Math.random() * 4, heat: 1, coal: Math.random() < 0.22 ? 1 : 0,
      tone: Math.random(), settled: false, fade: null, life: Infinity, max: Infinity });
  }

  /** Ashes still on the ground, highest first: they vanish in that order while the line comes back. */
  settledAsh(): Ash[] { return this.list.filter((p): p is Ash => p.k === "ash").sort((a, b) => a.y - b.y); }

  private settle(p: Ash): void {
    const cols = this.pile.cols;
    let c = Math.floor((p.x - this.pile.x0) / this.pile.w);
    p.settled = true; p.vx = p.vy = 0;
    if (c < 1 || c >= cols.length - 1) { p.y = this.groundY - Math.random(); return; }
    const at = (i: number): number => cols[i] ?? 0;
    for (let i = 0; i < 5; i++) {
      if (at(c - 1) < at(c) - 2.2) c--; else if (at(c + 1) < at(c) - 2.2) c++; else break;
      c = clamp(c, 1, cols.length - 2);
    }
    const add = p.s * 0.5;
    cols[c] = at(c) + add; cols[c - 1] = at(c - 1) + add * 0.5; cols[c + 1] = at(c + 1) + add * 0.5;
    p.x = this.pile.x0 + (c + Math.random()) * this.pile.w;
    p.y = this.groundY - at(c) + add * 0.5;
  }

  update(dt: number, t: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) { this.list.splice(i, 1); continue; }
      if (p.k === "ember") {
        p.px = p.x; p.py = p.y; p.vy -= 40 * this.k * dt;
        p.vx += (noiseAt(p.x * 0.004, p.y * 0.004 - t * 0.15) - 0.5) * 520 * this.k * dt;
        p.vx *= 1 - 0.9 * dt; p.vy *= 1 - 0.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.k === "spark") {
        p.px = p.x; p.py = p.y; p.vy += 420 * dt; p.vx *= 1 - 1.6 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.k === "grain") {
        p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.k === "smoke") {
        p.vx += (noiseAt(p.x * 0.003 + 3, p.y * 0.003 - t * 0.1) - 0.5) * 60 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.grow * dt; p.rot += p.vr * dt;
      } else if (p.fade !== null) {
        p.fade -= dt * 2.2;
        if (p.fade <= 0) this.list.splice(i, 1);
      } else if (p.settled) {
        p.heat = Math.max(0, p.heat - dt * 2); p.coal = Math.max(0, p.coal - dt * 0.5);
      } else {
        p.heat = Math.max(0, p.heat - dt * 1.6);
        p.vy += 150 * this.k * dt; p.vx *= 1 - 1.3 * dt; p.vy *= 1 - 1.4 * dt; p.ph += p.fr * dt;
        p.x += (p.vx + Math.sin(p.ph) * 26 * this.k) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const c = Math.floor((p.x - this.pile.x0) / this.pile.w);
        if (p.y >= this.groundY - (this.pile.cols[c] ?? 0)) this.settle(p);
      }
    }
    for (const g of this.glows) g.a -= dt * 5;
    this.glows = this.glows.filter((g) => g.a > 0);
  }

  draw(dark: boolean, t: number): void {
    const c = this.ctx, d = this.dpr;
    if (!c) return;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, this.w, this.h);
    const smoke = dark ? this.smoke.dark : this.smoke.light;
    for (const p of this.list) {
      if (p.k !== "smoke") continue;
      const f = 1 - p.life / p.max;
      c.globalAlpha = Math.pow(Math.sin(Math.PI * Math.min(1, f * 1.15)), 1.3) * p.peak * (dark ? 0.5 : 0.42);
      c.setTransform(d, 0, 0, d, p.x * d, p.y * d); c.rotate(p.rot); c.drawImage(smoke, -p.r, -p.r, p.r * 2, p.r * 2);
    }
    c.setTransform(d, 0, 0, d, 0, 0);
    c.globalCompositeOperation = dark ? "lighter" : "source-over";
    const gs = 30 * this.k;
    for (const g of this.glows) { c.globalAlpha = g.a * (dark ? 0.16 : 0.07); c.drawImage(this.glow, g.x - gs, g.y - gs, gs * 2, gs * 2); }
    c.globalCompositeOperation = "source-over";
    for (const p of this.list) {
      if (p.k !== "ash") continue;
      const flip = p.settled ? 1 : Math.cos(p.ph * 1.3), fa = p.fade === null ? 1 : Math.max(0, p.fade);
      c.setTransform(d, 0, 0, d, p.x * d, p.y * d); c.rotate(p.rot); c.scale(1, 0.35 + 0.65 * Math.abs(flip));
      c.beginPath(); c.moveTo(p.shape[0] ?? 0, p.shape[1] ?? 0);
      for (let j = 2; j < p.shape.length; j += 2) c.lineTo(p.shape[j] ?? 0, p.shape[j + 1] ?? 0);
      c.closePath();
      const g = p.settled ? (dark ? 92 + p.tone * 40 : 120 + p.tone * 50) : (dark ? 70 + p.tone * 30 : 30 + p.tone * 40);
      c.globalAlpha = fa; c.fillStyle = `rgb(${g | 0},${(g * 0.95) | 0},${(g * 0.9) | 0})`; c.fill();
      const h = Math.max(p.heat, p.coal * (0.55 + 0.45 * Math.sin(t * 9 + p.ph)));
      if (h > 0.02) { c.globalAlpha = Math.min(1, h * 1.1) * fa; c.fillStyle = ember(0.3 + h * 0.6); c.fill(); }
    }
    c.setTransform(d, 0, 0, d, 0, 0);
    c.globalCompositeOperation = dark ? "lighter" : "source-over"; c.lineCap = "round";
    for (const p of this.list) {
      if (p.k !== "ember" && p.k !== "spark") continue;
      const f = p.life / p.max, flick = p.k === "ember" ? 0.7 + 0.3 * Math.sin(t * 30 + p.x) : 1;
      c.globalAlpha = Math.min(1, f * 2.2); c.strokeStyle = ember(f * (p.k === "spark" ? 1 : 0.95) * flick); c.lineWidth = p.s;
      c.beginPath(); c.moveTo(p.px, p.py); c.lineTo(p.x + 0.01, p.y); c.stroke();
      if (f > 0.35) { const r = p.s * 6; c.globalAlpha = f * (dark ? 0.5 : 0.22); c.drawImage(this.glow, p.x - r, p.y - r, r * 2, r * 2); }
    }
    c.globalCompositeOperation = "source-over"; c.fillStyle = dark ? "#cfc6b8" : "#2a2622";
    for (const p of this.list) if (p.k === "grain") { c.globalAlpha = p.life / p.max; c.fillRect(p.x, p.y, p.s, p.s); }
    c.globalAlpha = 1;
  }
}
