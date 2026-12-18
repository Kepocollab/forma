/**
 * The liquid outline of a window. Its surface is an SVG path sampled every 4 px
 * around the rounded rectangle; each point moves along its normal by
 *  - a gaussian bump (A = height, B = position on the top edge, sig = width): the
 *    meniscus that rises to meet the avatar and holds it once it is perched;
 *  - ripples that travel around the perimeter (470 px/s, they fade in ~2 s).
 * On top, the whole window wobbles like jelly from its bottom edge (jy = squash), through
 * the CSS `scale` property so it composes with whatever transform the window already uses.
 * The skin is drawn over any window from the outside: a clip keeps only what rises beyond
 * its edges, so the window's own content is never covered. Real OS windows (hostless) add
 * a thin warm rim around the whole frame instead of jelly. The rAF loop runs only while
 * something moves.
 */
import { REAL_RIM_HOVER, REAL_RIM_LINKED, REAL_RIM_SPRING, realDisplacement, realRim, windowClipPath } from "./liquidReal";

interface Spring { v: number; t: number; vel: number; k: number; c: number }
const spring = (v: number, k: number, c: number): Spring => ({ v, t: v, vel: 0, k, c });
const tune = (s: Spring, k: number, c: number) => { s.k = k; s.c = c; };
const stepSpring = (s: Spring, h: number) => { s.vel += (s.k * (s.t - s.v) - s.c * s.vel) * h; s.v += s.vel * h; };
const settled = (s: Spring, eps: number) => Math.abs(s.v - s.t) < eps && Math.abs(s.vel) < eps * 10;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const WAVE_SPEED = 470, WAVE_K = 0.068, WAVE_DECAY = 2.3, WAVE_LIFE = 2300;
interface Ripple { s: number; t0: number; amp: number }

export class LiquidSkin {
  private w = 0; private h = 0; private r = 12;
  private P = 0; private N = 0;
  private S = new Float32Array(0); private PX = new Float32Array(0); private PY = new Float32Array(0);
  private NX = new Float32Array(0); private NY = new Float32Array(0);
  /** Bump height, its position on the top edge, its width; jelly squash. */
  readonly A = spring(0, 240, 13); readonly B = spring(100, 420, 36); readonly sig = spring(24, 220, 26);
  readonly jy = spring(0, 300, 11);
  /** Outward rim of real windows (stays 0 for DOM windows, which rise instead). */
  readonly rim = spring(0, REAL_RIM_SPRING.k, REAL_RIM_SPRING.c);
  /** The scale and origin applied right now, to read the window's true box back. */
  private applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
  private ripples: Ripple[] = [];
  private raf = 0; private last = 0; private d = ""; private tf = ""; private dirty = true;
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** A droplet that tears off when the meniscus snaps, falls back and rings the surface. */
  private drop = { on: false, x: 0, y: 0, vy: 0 };

  constructor(private readonly host: HTMLElement | null, private readonly path: SVGPathElement, private readonly svg: SVGSVGElement,
    private readonly bead: SVGCircleElement | null = null, private readonly clip: SVGPathElement | null = null) {
    if (this.host) delete this.svg.dataset.real; else this.svg.dataset.real = "true";
  }

  /** Rebuilds the perimeter for a new size (the svg overflows by 60 px around, 110 px above). */
  resize(w: number, h: number, r = 12): void {
    if (w === this.w && h === this.h && r === this.r) return;
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    this.w = w; this.h = h; this.r = r;
    this.svg.setAttribute("viewBox", `-60 -110 ${w + 120} ${h + 170}`);
    // Everything outside the window's own rounded box: the liquid shows only where it rises.
    this.clip?.setAttribute("d", windowClipPath(w, h, r));
    const L = w - 2 * r, Mh = h - 2 * r, Q = (Math.PI * r) / 2;
    const arc = (cx: number, cy: number, a0: number, u: number): [number, number, number, number] => {
      const a = ((a0 + 90 * u) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      return [cx + r * c, cy + r * s, c, s];
    };
    const segs: Array<[number, (t: number) => [number, number, number, number]]> = [
      [L, (t) => [r + t, 0, 0, -1]], [Q, (t) => arc(w - r, r, -90, t / Q)],
      [Mh, (t) => [w, r + t, 1, 0]], [Q, (t) => arc(w - r, h - r, 0, t / Q)],
      [L, (t) => [w - r - t, h, 0, 1]], [Q, (t) => arc(r, h - r, 90, t / Q)],
      [Mh, (t) => [0, h - r - t, -1, 0]], [Q, (t) => arc(r, r, 180, t / Q)],
    ];
    const P = segs.reduce((a, s) => a + s[0], 0), N = Math.max(90, Math.round(P / 4));
    this.P = P; this.N = N;
    this.S = new Float32Array(N); this.PX = new Float32Array(N); this.PY = new Float32Array(N);
    this.NX = new Float32Array(N); this.NY = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let s = (i * P) / N, k = 0;
      while (k < segs.length - 1 && s > (segs[k]?.[0] ?? 0)) { s -= segs[k]?.[0] ?? 0; k++; }
      const seg = segs[k];
      if (!seg) continue;
      const [x, y, nx, ny] = seg[1](Math.min(s, seg[0]));
      this.S[i] = (i * P) / N; this.PX[i] = x; this.PY[i] = y; this.NX[i] = nx; this.NY[i] = ny;
    }
    this.B.v = this.B.t = clamp(this.B.v, 56, w - 56);
    this.dirty = true; this.wake();
  }

  /** A wave starting from x on the top edge. */
  ripple(lx: number, amp: number): void {
    if (this.reduced || amp <= 0) return;
    this.ripples.push({ s: clamp(lx, this.r, this.w - this.r) - this.r, t0: performance.now(), amp });
    if (this.ripples.length > 4) this.ripples.shift();
    this.wake();
  }

  /** Anticipation while the avatar hovers above: a small swell follows it (null = flat). */
  hover(lx: number | null): void {
    if (lx === null) {
      tune(this.A, 240, 16); this.A.t = 0;
      if (!this.host) this.rim.t = 0;
      this.wake(); return;
    }
    const x = clamp(lx, 56, this.w - 56);
    if (Math.abs(this.A.v) < 1) this.B.v = x;
    tune(this.B, 420, 36); this.B.t = x; tune(this.A, 240, 13); this.A.t = 9; this.sig.t = 30;
    if (!this.host) this.rim.t = REAL_RIM_HOVER;
    this.wake();
  }

  /** The avatar lands at x with a downward speed: the surface catches it and holds a meniscus. */
  land(lx: number, impact = 1): void {
    const x = clamp(lx, 64, this.w - 64), m = this.reduced ? 0 : 1, imp = clamp(impact, 0.35, 1.1) * m;
    this.B.t = x; if (Math.abs(this.A.v) < 1) this.B.v = x;
    tune(this.A, 240, 13); this.A.vel -= 120 * imp; this.A.t = 5; this.sig.t = 21;
    this.jy.vel -= 0.3 * imp;
    if (!this.host) { this.rim.t = REAL_RIM_LINKED; this.rim.vel += 18 * imp; }
    this.ripple(x, 5.5 * imp); this.wake();
  }

  /** Being pulled up from x by `lift` px: the meniscus stretches thinner and higher. */
  stretch(lx: number, lift: number): void {
    tune(this.A, 520, 22); tune(this.sig, 420, 30);
    this.B.t = clamp(lx, 56, this.w - 56); this.A.t = clamp(lift, 5, 46); this.sig.t = clamp(22 - lift * 0.22, 11, 22);
    this.wake();
  }

  /** Let go: the neck snaps, the surface drops back with a wave and a little shiver. */
  snap(): void {
    const lift = this.A.v + realRim(!this.host, this.rim.v);
    if (this.A.v > 14 && !this.reduced) this.drop = { on: true, x: this.B.v, y: -lift + 4, vy: -40 };
    tune(this.A, 240, 16); tune(this.sig, 220, 26);
    this.A.t = 0; this.sig.t = 24;
    if (!this.host) this.rim.t = 0;
    this.ripple(this.B.v, 4); this.jy.vel += this.reduced ? 0 : 0.16; this.wake();
  }

  /** Window-local point (x, y) after the jelly, relative to the window's top-left. */
  toHost(lx: number, ly: number): { x: number; y: number } {
    const { sx, sy, ox, oy } = this.applied;
    return { x: ox + sx * (lx - ox), y: oy + sy * (ly - oy) };
  }

  /** Top of the meniscus, where the avatar sits, relative to the window's top-left. */
  perch(): { x: number; y: number } {
    return this.toHost(this.B.v, -(this.A.v + realRim(!this.host, this.rim.v)));
  }

  /** The window's true box from what the screen shows (the jelly taken out). */
  unscale(r: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
    const { sx, sy, ox, oy } = this.applied;
    return { x: r.x - ox * (1 - sx), y: r.y - oy * (1 - sy), w: r.w / sx, h: r.h / sy };
  }

  /** Stops, and gives the window back exactly as it was. */
  destroy(): void {
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (this.host) { this.host.style.scale = ""; this.host.style.transformOrigin = ""; }
    this.tf = "";
    this.svg.style.scale = ""; this.svg.style.transformOrigin = "";
    this.path.setAttribute("d", ""); this.d = ""; this.bead?.setAttribute("r", "0");
    delete this.svg.dataset.real;
    this.rim.v = this.rim.t = this.rim.vel = 0;
    this.applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
  }

  private wake(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
    for (let i = 0; i < steps; i++) for (const s of [this.A, this.B, this.sig, this.jy, this.rim]) stepSpring(s, h);
    this.ripples = this.ripples.filter((rp) => now - rp.t0 < WAVE_LIFE);
    this.stepDrop(dt);
    this.renderShape(now);
    this.renderJelly();
    const moving = this.drop.on || this.ripples.length > 0 || !settled(this.A, 0.03) || !settled(this.B, 0.2) || !settled(this.sig, 0.05) || !settled(this.jy, 2e-4) || !settled(this.rim, 0.02);
    if (moving || this.dirty) this.wake();
  };

  private stepDrop(dt: number): void {
    const d = this.drop, bead = this.bead;
    if (!d.on || !bead) return;
    d.vy += 2300 * dt; d.y += d.vy * dt;
    if (d.y >= 0) {
      d.on = false; bead.setAttribute("r", "0");
      this.ripple(d.x, 2.6); this.A.vel -= 30;
      return;
    }
    const stretch = Math.min(1.6, 1 + Math.abs(d.vy) / 900);
    bead.setAttribute("cx", d.x.toFixed(1)); bead.setAttribute("cy", d.y.toFixed(1)); bead.setAttribute("r", (4.2 / Math.sqrt(stretch)).toFixed(2));
  }

  private renderShape(now: number): void {
    this.dirty = false;
    const { N, P } = this, sb = this.B.v - this.r, a = this.A.v, sg = this.sig.v, inv = 1 / (2 * sg * sg);
    const X = new Float32Array(N), Y = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const si = this.S[i] ?? 0;
      let dd = Math.abs(si - sb); dd = Math.min(dd, P - dd);
      let rise = a * Math.exp(-dd * dd * inv);
      for (const rp of this.ripples) {
        const age = (now - rp.t0) / 1000;
        let d2 = Math.abs(si - rp.s); d2 = Math.min(d2, P - d2);
        const front = WAVE_SPEED * age - d2;
        if (front <= 0) continue;
        rise += rp.amp * Math.exp(-age * WAVE_DECAY) * Math.exp(-d2 / 280) * Math.sin(WAVE_K * (d2 - WAVE_SPEED * age)) * Math.min(1, front / 60);
      }
      const disp = realDisplacement(!this.host, this.rim.v, rise);
      X[i] = (this.PX[i] ?? 0) + (this.NX[i] ?? 0) * disp; Y[i] = (this.PY[i] ?? 0) + (this.NY[i] ?? 0) * disp;
    }
    const f = (v: number) => v.toFixed(1), x0 = X[N - 1] ?? 0, y0 = Y[N - 1] ?? 0;
    let d = `M${f((x0 + (X[0] ?? 0)) / 2)},${f((y0 + (Y[0] ?? 0)) / 2)}`;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, xi = X[i] ?? 0, yi = Y[i] ?? 0;
      d += `Q${f(xi)},${f(yi)} ${f((xi + (X[j] ?? 0)) / 2)},${f((yi + (Y[j] ?? 0)) / 2)}`;
    }
    if (d !== this.d) { this.path.setAttribute("d", d); this.d = d; }
  }

  private renderJelly(): void {
    // Real OS windows cannot be scaled: their rim stays glued to the real frame, only the
    // surface wave moves (setPhase links them through a null host).
    if (!this.host) {
      if (this.tf) { this.svg.style.scale = ""; this.svg.style.transformOrigin = ""; this.tf = ""; }
      this.applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
      return;
    }
    const sy = 1 + this.jy.v, sx = 1 - this.jy.v * 0.45;
    const still = settled(this.jy, 2e-4) && Math.abs(this.jy.v) < 2e-4;
    const ox = this.B.v, oy = this.h;
    const tf = still ? "" : `${sx.toFixed(5)} ${sy.toFixed(5)}`;
    if (tf === this.tf) return;
    this.tf = tf;
    this.applied = still ? { sx: 1, sy: 1, ox: 0, oy: 0 } : { sx, sy, ox, oy };
    this.host.style.transformOrigin = still ? "" : `${ox.toFixed(1)}px ${oy}px`;
    this.host.style.scale = tf;
    // The outline drawn around the window wobbles with it (its box starts 60 px left, 110 px up).
    this.svg.style.transformOrigin = still ? "" : `${(ox + 60).toFixed(1)}px ${oy + 110}px`;
    this.svg.style.scale = tf;
  }
}
