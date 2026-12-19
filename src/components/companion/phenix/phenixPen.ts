import { ease, type PhenixClock } from "./phenixClock";
import { clamp, lerp } from "./phenixField";
import type { PhenixParticles } from "./phenixParticles";

export interface Point { x: number; y: number; }
const HAND_ROT = -58;

export function toScreen(el: SVGGraphicsElement, x: number, y: number): Point {
  const m = el.getScreenCTM();
  return m ? { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f } : { x, y };
}
export function pointAt(el: SVGGeometryElement, len: number): Point {
  const p = el.getPointAtLength(len);
  return toScreen(el, p.x, p.y);
}
/** Hides a stroke behind its own dash, ready to be drawn. Returns its length. */
export function hideStroke(el: SVGGeometryElement): number {
  const len = el.getTotalLength();
  el.style.opacity = "0";
  el.style.strokeDasharray = `${len} ${len + 10}`;
  el.style.strokeDashoffset = `${len}`;
  return len;
}
export function scaleAt(el: SVGElement, cx: number, cy: number, s: number): void {
  el.setAttribute("transform", `translate(${cx} ${cy}) scale(${s.toFixed(4)}) translate(${-cx} ${-cy})`);
}

/** The little hand holding a pencil. Its tip sits at the origin, so it follows strokes exactly. */
export class PhenixPen {
  x = 0; y = 0; rot = HAND_ROT; op = 0; lift = 0; scale: number;
  static readonly rest = HAND_ROT;

  constructor(private readonly el: SVGGElement, private readonly clock: PhenixClock, private readonly fx: PhenixParticles,
    readonly baseScale: number, private readonly dark: () => boolean) {
    this.scale = baseScale;
  }

  apply(): void {
    const l = this.lift;
    this.el.style.opacity = `${this.op}`;
    this.el.setAttribute("transform", `translate(${this.x.toFixed(2)} ${this.y.toFixed(2)}) rotate(${this.rot.toFixed(2)}) scale(${this.scale.toFixed(3)})`);
    this.el.style.filter = `drop-shadow(${(2 + l * 0.35).toFixed(1)}px ${(4 + l * 0.6).toFixed(1)}px ${(3 + l * 0.35).toFixed(1)}px rgba(40,25,10,${this.dark() ? 0.5 : 0.16}))`;
  }

  /** Travels in a lifted arc: closer to the viewer mid-flight, shadow growing. */
  async move(tx: number, ty: number, dur: number): Promise<void> {
    const sx = this.x, sy = this.y, lift = Math.min(28, 5 + Math.hypot(tx - sx, ty - sy) * 0.16), dir = Math.sign(tx - sx) || 1;
    await this.clock.tween(dur, (p) => {
      const s = Math.sin(Math.PI * p);
      this.x = lerp(sx, tx, p); this.y = lerp(sy, ty, p) - s * lift; this.lift = s * lift;
      this.scale = this.baseScale * (1 + s * 0.05); this.rot = HAND_ROT + s * 6 * dir;
    });
    this.lift = 0;
  }

  async goTo(el: SVGGeometryElement, dur: number): Promise<void> {
    const p = pointAt(el, 0);
    await this.move(p.x, p.y, dur);
  }

  /** Draws `el` from its start, the tip glued to the growing line, shedding graphite. */
  async stroke(el: SVGGeometryElement, dur: number, easing = ease.inOut, opacity = 1): Promise<void> {
    const len = hideStroke(el);
    el.style.opacity = `${opacity}`;
    let lx = this.x, ly = this.y;
    await this.clock.tween(dur, (p) => {
      el.style.strokeDashoffset = `${len * (1 - p)}`;
      const s = pointAt(el, len * p), v = Math.hypot(s.x - lx, s.y - ly);
      lx = s.x; ly = s.y; this.x = s.x; this.y = s.y;
      this.rot = HAND_ROT + Math.sin(this.clock.t * 11) * 1.4 + clamp(v * 0.25, 0, 5);
      if (Math.random() < v * 0.06) this.fx.grain(s.x, s.y);
    }, easing);
    el.style.strokeDasharray = "none";
  }

  /** A quick dab: the dot pops in under the tip with a spring. */
  async tap(el: SVGGraphicsElement, cx: number, cy: number): Promise<void> {
    const s = toScreen(el, cx, cy), b = this.baseScale;
    await this.move(s.x, s.y - 3, 0.24);
    await this.clock.tween(0.07, (p) => { this.y = s.y - 3 + p * 4; this.scale = b * (1 - p * 0.04); }, ease.in);
    scaleAt(el, cx, cy, 0); el.style.opacity = "1";
    for (let i = 0; i < 4; i++) this.fx.grain(s.x, s.y);
    void this.clock.tween(0.42, (p) => scaleAt(el, cx, cy, ease.back(p)), ease.linear);
    await this.clock.tween(0.14, (p) => { this.y = s.y + 1 - p * 8; this.scale = b * (0.96 + p * 0.04); }, ease.out);
  }
}
