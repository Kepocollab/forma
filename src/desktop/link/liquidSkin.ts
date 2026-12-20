/**
 * The liquid outline of a window. Its surface is a corner-weighted SVG path around
 * the rounded rectangle (tangent-anchored arcs or sharp-corner miters, dense top edge);
 * each point moves along its normal by:
 *  - a gaussian bump (A = height, B = position on the top edge, sig = width): the
 *    meniscus that rises to meet the avatar and holds it once it is perched;
 *  - ripples that travel around the perimeter (470 px/s, fading in ~2.3 s).
 * On top, DOM windows wobble like jelly from their bottom edge (jy = squash) through
 * CSS `scale`. Real OS windows (hostless) add a thin warm rim instead of jelly.
 * The rAF loop runs only while something moves and clears the idle path at rest.
 */
import { REAL_RIM_HOVER, REAL_RIM_LINKED, REAL_RIM_SPRING, clampRoundedBox, realDisplacement, realRim, sampleRoundedPerimeter, windowClipPath } from "./liquidReal";

interface Spring { v: number; t: number; vel: number; k: number; c: number }
const spring = (v: number, k: number, c: number): Spring => ({ v, t: v, vel: 0, k, c });
const tune = (s: Spring, k: number, c: number) => { s.k = k; s.c = c; };
const stepSpring = (s: Spring, h: number) => { s.vel += (s.k * (s.t - s.v) - s.c * s.vel) * h; s.v += s.vel * h; };
const snapSpring = (s: Spring, t = s.t) => { s.v = t; s.t = t; s.vel = 0; };
const settled = (s: Spring, eps: number) => Math.abs(s.v - s.t) < eps && Math.abs(s.vel) < eps * 10;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const WAVE_SPEED = 470, WAVE_K = 0.068, WAVE_DECAY = 2.3, WAVE_LIFE = 2300, JY_LIMIT = 0.25;
interface Ripple { s: number; t0: number; amp: number }

export class LiquidSkin {
  private w = 0; private h = 0; private r = 12; private P = 0; private N = 0;
  private S: Float32Array = new Float32Array(0); private PX: Float32Array = new Float32Array(0); private PY: Float32Array = new Float32Array(0);
  private NX: Float32Array = new Float32Array(0); private NY: Float32Array = new Float32Array(0);
  private X = new Float32Array(0); private Y = new Float32Array(0); private parts: string[] = [];
  /** Bump height, its position on the top edge, its width; jelly squash. */
  readonly A = spring(0, 240, 13); readonly B = spring(100, 420, 36); readonly sig = spring(24, 220, 26);
  readonly jy = spring(0, 300, 11);
  /** Outward rim of real windows (stays 0 for DOM windows, which rise instead). */
  readonly rim = spring(0, REAL_RIM_SPRING.k, REAL_RIM_SPRING.c);
  /** The scale and origin applied right now, to read the window's true box back. */
  private applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
  private readonly prevHostStyle: { scale: string; origin: string };
  private ripples: Ripple[] = [];
  private raf = 0; private last = 0; private d = ""; private tf = ""; private dirty = true; private paused = false; private destroyed = false;
  private readonly mql = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  private reduced = this.mql?.matches ?? false;
  private readonly onVisibility = (): void => {
    if (!this.destroyed && typeof document !== "undefined" && !document.hidden && this.paused) { this.paused = false; this.wake(); }
  };
  private readonly onMotion = (e: MediaQueryListEvent): void => {
    this.reduced = e.matches;
    if (this.reduced && !this.destroyed) this.settleImmediate();
  };
  private drop = { on: false, x: 0, y: 0, vy: 0 }; private preferredB: number | null = null;

  constructor(private readonly host: HTMLElement | null, private readonly path: SVGPathElement, private readonly svg: SVGSVGElement,
    private readonly bead: SVGCircleElement | null = null, private readonly clip: SVGPathElement | null = null) {
    this.prevHostStyle = { scale: host?.style.scale ?? "", origin: host?.style.transformOrigin ?? "" };
    if (this.host) delete this.svg.dataset.real; else this.svg.dataset.real = "true";
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
    this.mql?.addEventListener?.("change", this.onMotion);
  }

  /** Rebuilds the perimeter for a new size (the svg overflows by 60 px around, 110 px above). */
  resize(rawW: number, rawH: number, rawR = 12): void {
    if (this.destroyed) return;
    const { w, h, r } = clampRoundedBox(rawW, rawH, rawR);
    if (w === this.w && h === this.h && r === this.r) return;
    this.w = w; this.h = h; this.r = r;
    if (w === 0 || h === 0) {
      this.P = 0; this.N = 0; this.clearPath(); this.clip?.setAttribute("d", ""); return;
    }
    this.svg.setAttribute("viewBox", `-60 -110 ${w + 120} ${h + 170}`);
    this.clip?.setAttribute("d", windowClipPath(w, h, r));
    const sampled = sampleRoundedPerimeter(w, h, r);
    this.P = sampled.P; this.N = sampled.N;
    this.S = sampled.S; this.PX = sampled.PX; this.PY = sampled.PY; this.NX = sampled.NX; this.NY = sampled.NY;
    this.X = new Float32Array(this.N); this.Y = new Float32Array(this.N); this.parts = new Array<string>(this.N + 1);
    const nextBv = this.clampX(this.B.v, 56), nextBt = this.clampX(this.B.t, 56);
    if (nextBv !== this.B.v) { this.B.v = nextBv; this.B.vel = 0; }
    if (nextBt !== this.B.t) this.B.t = nextBt;
    if (this.host && this.tf) {
      this.applied = { ...this.applied, ox: this.B.v, oy: this.h };
      this.host.style.transformOrigin = `${this.B.v.toFixed(1)}px ${this.h}px`;
      this.svg.style.transformOrigin = `${(this.B.v + 60).toFixed(1)}px ${this.h + 110}px`;
      this.tf = `${this.applied.sx.toFixed(5)} ${this.applied.sy.toFixed(5)}|${this.B.v.toFixed(1)}|${this.h}`;
    }
    this.dirty = true;
    if (this.reduced) { this.renderShape(this.last); this.renderJelly(); } else this.wake();
  }

  /** A wave starting from x on the top edge. */
  ripple(lx: number, amp: number, at?: number): void {
    if (this.destroyed || this.reduced || amp <= 0 || this.N === 0) return;
    const t0 = at ?? (this.raf ? this.last : nowMs());
    this.ripples.push({ s: clamp(lx, this.r, Math.max(this.r, this.w - this.r)) - this.r, t0, amp });
    if (this.ripples.length > 4) this.ripples.shift();
    this.wake();
  }

  /** Anticipation while the avatar hovers above: a small swell follows it (null = flat). */
  hover(lx: number | null): void {
    if (this.destroyed) return;
    if (lx === null) {
      tune(this.A, 240, 16); this.A.t = 0;
      if (!this.host) this.rim.t = 0;
      if (this.reduced) this.settleImmediate(); else this.wake();
      return;
    }
    const x = this.clampX(lx, 56);
    if (Math.abs(this.A.v) < 1) this.B.v = x;
    tune(this.B, 420, 36); this.B.t = x; this.preferredB = x; tune(this.A, 240, 13); this.A.t = 9; this.sig.t = 30;
    if (!this.host) this.rim.t = REAL_RIM_HOVER;
    if (this.reduced) this.settleImmediate(); else this.wake();
  }

  /** The avatar lands at x with a downward speed: the surface catches it and holds a meniscus. */
  land(lx: number, impact = 1): void {
    if (this.destroyed) return;
    const x = this.clampX(lx, 64), m = this.reduced ? 0 : 1, imp = clamp(impact, 0.35, 1.1) * m;
    this.B.t = x; this.preferredB = x; if (Math.abs(this.A.v) < 1) this.B.v = x;
    tune(this.A, 240, 13); this.A.vel -= 120 * imp; this.A.t = 5; this.sig.t = 21;
    this.jy.vel -= 0.3 * imp;
    if (!this.host) { this.rim.t = REAL_RIM_LINKED; this.rim.vel += 18 * imp; }
    if (this.reduced) { this.settleImmediate(); return; }
    this.ripple(x, 5.5 * imp); this.wake();
  }

  /** Being pulled up from x by `lift` px: the meniscus stretches thinner and higher. */
  stretch(lx: number, lift: number): void {
    if (this.destroyed) return;
    tune(this.A, 520, 22); tune(this.sig, 420, 30);
    const x = this.clampX(lx, 56); this.preferredB = x; this.B.t = x; this.A.t = clamp(lift, 5, 46); this.sig.t = clamp(22 - lift * 0.22, 11, 22);
    if (this.reduced) this.settleImmediate(); else this.wake();
  }

  /** Let go: the neck snaps, the surface drops back with a wave and a little shiver. */
  snap(): void {
    if (this.destroyed) return;
    const lift = this.A.v + realRim(!this.host, this.rim.v);
    if (this.bead && this.A.v > 14 && !this.reduced) this.drop = { on: true, x: this.B.v, y: -lift + 4, vy: -40 };
    tune(this.A, 240, 16); tune(this.sig, 220, 26);
    this.A.t = 0; this.sig.t = 24;
    if (!this.host) this.rim.t = 0;
    if (this.reduced) { this.settleImmediate(); return; }
    this.ripple(this.B.v, 4); this.jy.vel += 0.16; this.wake();
  }

  /** Clamps meniscus B to the visible slice while gliding back to preferredB on return. */
  syncVisibleX(minLocalX: number, maxLocalX: number): void {
    if (this.destroyed || this.w <= 0) return;
    const m = Math.min(this.w / 2, Math.max(24, this.r));
    const lo = clamp(Number.isFinite(minLocalX) ? minLocalX : m, m, this.w - m);
    const hi = clamp(Number.isFinite(maxLocalX) ? maxLocalX : this.w - m, lo, this.w - m);
    const goal = clamp(this.preferredB ?? this.B.t, lo, hi);
    const tMoved = Math.abs(this.B.t - goal) > 0.25, vOut = this.B.v < lo || this.B.v > hi;
    if (tMoved) this.B.t = goal; if (vOut) { this.B.v = clamp(this.B.v, lo, hi); this.B.vel = 0; }
    if (tMoved || vOut) { this.dirty = true; if (this.reduced) this.settleImmediate(); else this.wake(); }
  }

  /** Window-local point (x, y) after the jelly, relative to the window's top-left. */
  toHost(lx: number, ly: number): { x: number; y: number } {
    const { sx, sy, ox, oy } = this.applied;
    return { x: ox + sx * (lx - ox), y: oy + sy * (ly - oy) };
  }

  /** Top of the meniscus, where the avatar sits, relative to the window's top-left. */
  perch(): { x: number; y: number } {
    const lift = this.host ? this.A.v : realDisplacement(true, this.rim.v, this.A.v);
    return this.toHost(this.B.v, -lift);
  }

  /** The window's true box from what the screen shows (the jelly taken out). */
  unscale(r: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
    const { sx, sy, ox, oy } = this.applied;
    const dx = sx || 1, dy = sy || 1;
    return { x: r.x - ox * (1 - dx), y: r.y - oy * (1 - dy), w: r.w / dx, h: r.h / dy };
  }

  /** Stops, and gives the window back exactly as it was. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf); this.raf = 0; this.paused = false; this.dirty = false;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    this.mql?.removeEventListener?.("change", this.onMotion);
    if (this.host) { this.host.style.scale = this.prevHostStyle.scale; this.host.style.transformOrigin = this.prevHostStyle.origin; }
    this.tf = ""; this.ripples = []; this.preferredB = null; this.drop = { on: false, x: 0, y: 0, vy: 0 };
    this.resetSprings(true);
    this.svg.style.scale = ""; this.svg.style.transformOrigin = ""; this.svg.removeAttribute("viewBox");
    this.clearPath(); this.clip?.setAttribute("d", "");
    this.bead?.setAttribute("r", "0"); this.bead?.setAttribute("cx", "0"); this.bead?.setAttribute("cy", "0");
    delete this.svg.dataset.real;
    this.applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
  }

  private resetSprings(zero: boolean): void {
    if (zero) { snapSpring(this.A, 0); snapSpring(this.B, 0); snapSpring(this.sig, 24); snapSpring(this.rim, 0); }
    else { snapSpring(this.A); snapSpring(this.B); snapSpring(this.sig); snapSpring(this.rim); }
    snapSpring(this.jy, 0);
  }
  private clampX(lx: number, pad: number): number {
    if (!Number.isFinite(lx)) return this.w / 2;
    const m = Math.min(this.w / 2, Math.max(pad, this.r));
    return clamp(lx, m, this.w - m);
  }
  private clearPath(): void { if (this.d !== "" || this.path.getAttribute("d")) { this.path.setAttribute("d", ""); this.d = ""; } }
  private settleImmediate(): void {
    cancelAnimationFrame(this.raf); this.raf = 0; this.ripples = []; this.drop = { on: false, x: 0, y: 0, vy: 0 };
    this.bead?.setAttribute("r", "0"); this.resetSprings(false); this.dirty = false;
    this.renderShape(this.last); this.renderJelly();
  }

  private wake(): void {
    if (this.destroyed || this.raf) return;
    if (typeof document !== "undefined" && document.hidden) { this.paused = true; return; }
    this.last = nowMs();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (this.destroyed) return;
    if (typeof document !== "undefined" && document.hidden) { this.paused = true; return; }
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      for (const s of [this.A, this.B, this.sig, this.jy, this.rim]) stepSpring(s, h);
      if (this.jy.v > JY_LIMIT || this.jy.v < -JY_LIMIT) { this.jy.v = clamp(this.jy.v, -JY_LIMIT, JY_LIMIT); this.jy.vel = 0; }
    }
    this.ripples = this.ripples.filter((rp) => now - rp.t0 < WAVE_LIFE);
    this.stepDrop(dt, now);
    const moving = this.drop.on || this.ripples.length > 0 || !settled(this.A, 0.03) || !settled(this.B, 0.2) || !settled(this.sig, 0.05) || !settled(this.jy, 2e-4) || !settled(this.rim, 0.02);
    if (!moving) this.resetSprings(false);
    this.renderShape(now);
    this.renderJelly();
    if (moving || this.dirty) this.wake();
  };

  private stepDrop(dt: number, now: number): void {
    const d = this.drop, bead = this.bead;
    if (!d.on) return;
    if (!bead) { d.on = false; return; }
    d.vy += 2300 * dt; d.y += d.vy * dt;
    if (d.y >= 0) { d.on = false; bead.setAttribute("r", "0"); this.ripple(d.x, 2.6, now); this.A.vel -= 30; return; }
    const stretch = Math.min(1.6, 1 + Math.abs(d.vy) / 900);
    bead.setAttribute("cx", d.x.toFixed(1)); bead.setAttribute("cy", d.y.toFixed(1)); bead.setAttribute("r", (4.2 / Math.sqrt(stretch)).toFixed(2));
  }

  private renderShape(now: number): void {
    this.dirty = false;
    const { N, P, X, Y, parts } = this;
    const hostless = !this.host;
    const idle = N === 0 || (this.ripples.length === 0 && !this.drop.on && Math.abs(this.A.v) < 0.03 && this.A.t === 0 && (!hostless || (Math.abs(this.rim.v) < 0.02 && this.rim.t === 0)));
    if (idle) { this.clearPath(); return; }
    const sb = this.B.v - this.r, a = this.A.v, sg = Math.max(1, this.sig.v), inv = 1 / (2 * sg * sg);
    for (let i = 0; i < N; i++) {
      const si = this.S[i] ?? 0;
      let dd = Math.abs(si - sb); dd = Math.min(dd, P - dd);
      let rise = a * Math.exp(-dd * dd * inv);
      for (const rp of this.ripples) {
        const age = Math.max(0, (now - rp.t0) / 1000);
        let d2 = Math.abs(si - rp.s); d2 = Math.min(d2, P - d2);
        const front = WAVE_SPEED * age - d2;
        if (front <= 0) continue;
        rise += rp.amp * Math.exp(-age * WAVE_DECAY) * Math.exp(-d2 / 280) * Math.sin(WAVE_K * (d2 - WAVE_SPEED * age)) * Math.min(1, front / 60);
      }
      const disp = realDisplacement(hostless, this.rim.v, rise);
      X[i] = (this.PX[i] ?? 0) + (this.NX[i] ?? 0) * disp; Y[i] = (this.PY[i] ?? 0) + (this.NY[i] ?? 0) * disp;
    }
    const f = (v: number) => v.toFixed(1), x0 = X[N - 1] ?? 0, y0 = Y[N - 1] ?? 0;
    parts[0] = `M${f((x0 + (X[0] ?? 0)) / 2)},${f((y0 + (Y[0] ?? 0)) / 2)}`;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, xi = X[i] ?? 0, yi = Y[i] ?? 0;
      parts[i + 1] = `Q${f(xi)},${f(yi)} ${f((xi + (X[j] ?? 0)) / 2)},${f((yi + (Y[j] ?? 0)) / 2)}`;
    }
    const d = `${parts.join("")}Z`;
    if (d !== this.d) { this.path.setAttribute("d", d); this.d = d; }
  }

  private renderJelly(): void {
    // Real OS windows cannot be scaled: their rim stays glued to the real frame.
    if (!this.host) {
      if (this.tf) { this.svg.style.scale = ""; this.svg.style.transformOrigin = ""; this.tf = ""; }
      this.applied = { sx: 1, sy: 1, ox: 0, oy: 0 };
      return;
    }
    const sy = 1 + clamp(this.jy.v, -JY_LIMIT, JY_LIMIT), sx = 1 - (sy - 1) * 0.45;
    const still = settled(this.jy, 2e-4) && Math.abs(this.jy.v) < 2e-4;
    const ox = this.B.v, oy = this.h;
    const tf = still ? "" : `${sx.toFixed(5)} ${sy.toFixed(5)}|${ox.toFixed(1)}|${oy}`;
    if (tf === this.tf) return;
    this.tf = tf;
    this.applied = still ? { sx: 1, sy: 1, ox: 0, oy: 0 } : { sx, sy, ox, oy };
    this.host.style.transformOrigin = still ? this.prevHostStyle.origin : `${ox.toFixed(1)}px ${oy}px`;
    this.host.style.scale = still ? this.prevHostStyle.scale : `${sx.toFixed(5)} ${sy.toFixed(5)}`;
    // The outline drawn around the window wobbles with it (its box starts 60 px left, 110 px up).
    this.svg.style.transformOrigin = still ? "" : `${(ox + 60).toFixed(1)}px ${oy + 110}px`;
    this.svg.style.scale = still ? "" : `${sx.toFixed(5)} ${sy.toFixed(5)}`;
  }
}
