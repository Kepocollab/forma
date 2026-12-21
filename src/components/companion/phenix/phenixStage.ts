import { PhenixClock } from "./phenixClock";
import { clamp, noiseAt, W_EDGE } from "./phenixField";
import { createBurnGl, type BurnGl } from "./phenixGl";
import { PhenixParticles } from "./phenixParticles";
import { PhenixPen, toScreen, type Point } from "./phenixPen";
import { burnPoints, rasterizePanic, type BurnPoint, type TraitColors } from "./phenixRaster";

export const isDarkPage = (): boolean => document.documentElement.dataset.theme === "dark" || document.documentElement.classList.contains("dark");

function must<E extends Element>(root: Element, name: string): E {
  const el = root.querySelector<E>(`[data-phx="${name}"]`);
  if (!el) throw new Error(`Phenix layer is missing ${name}`);
  return el;
}

/** Everything the script touches: the DOM of the layer, the clock, the burn, the particles and the pen. */
export class PhenixStage {
  readonly clock = new PhenixClock();
  readonly fx: PhenixParticles;
  readonly pen: PhenixPen;
  readonly av: SVGSVGElement;
  readonly k: number;
  gl: BurnGl | null = null;
  raster: HTMLCanvasElement | null = null;
  points: BurnPoint[] = [];
  readonly burn = { active: false, prog: 0, p0: 0, p1: 1, flame: 0, haze: 0, iE: 0, iA: 0, heat: 0, rect: null as DOMRect | null };
  readonly look = { x: 0, y: 0, blink: 1, next: 1.2 };
  readonly shiro = { live: false, blink: 1, next: 1.5 };
  private raf = 0;
  private last = 0;
  private warmHeat = 0;
  private warmShown = false;
  private warmPos: Point | null = null;
  private readonly warmEl: HTMLElement;
  private readonly eyesEl: SVGGElement;
  private readonly shiroEyesEl: SVGGElement;
  private readonly shiroTongueEl: SVGElement;
  private readonly shiroEarLEl: SVGElement;
  private readonly shiroEarREl: SVGElement;
  private readonly dpr = Math.min(2, devicePixelRatio || 1);

  constructor(readonly root: HTMLElement, readonly colors: TraitColors, readonly boxSize: number) {
    this.av = this.q<SVGSVGElement>("av");
    this.warmEl = this.q<HTMLElement>("warm");
    this.eyesEl = this.q<SVGGElement>("eyes");
    this.shiroEyesEl = this.q<SVGGElement>("s-eyes");
    this.shiroTongueEl = this.q<SVGElement>("s-tongue");
    this.shiroEarLEl = this.q<SVGElement>("s-ear-l");
    this.shiroEarREl = this.q<SVGElement>("s-ear-r");
    this.k = clamp(boxSize / 400, 0.5, 1);
    this.fx = new PhenixParticles(this.q<HTMLCanvasElement>("fx"), this.dpr, this.k, 0);
    this.pen = new PhenixPen(this.q<SVGGElement>("hand"), this.clock, this.fx, clamp((boxSize / 400) * 1.5, 0.95, 1.5));
  }

  q<E extends Element>(name: string): E { return must<E>(this.root, name); }
  geo(name: string): SVGGeometryElement { return this.q<SVGGeometryElement>(name); }
  el(name: string): SVGElement { return this.q<SVGElement>(name); }
  avPt(x: number, y: number): Point { return toScreen(this.av, x, y); }
  groundY(): number { return this.avPt(50, 93).y + 20 * this.k; }

  /** Rasterizes the panic face and compiles the shader before the first visible frame. */
  async prepare(reduced: boolean): Promise<void> {
    this.fx.groundY = this.groundY();
    if (reduced) return;
    const px = Math.round(this.boxSize * this.dpr);
    this.raster = await rasterizePanic(this.colors, px);
    this.points = burnPoints(this.raster, 1.5 * this.dpr);
    this.gl = createBurnGl(this.q<HTMLCanvasElement>("gl"), px);
  }

  face(kind: "idle" | "panic" | "wink"): void {
    const wide = kind === "panic", set = (name: string, on: boolean): void => { this.q<SVGElement>(name).style.opacity = on ? "1" : "0"; };
    set("eye-l", !wide); set("eye-r", !wide && kind !== "wink"); set("eye-wink", kind === "wink");
    set("eye-lw", wide); set("eye-rw", wide); set("mouth-o", wide); set("sweat", wide);
  }

  start(): void {
    this.last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.frame(dt);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private emitBurn(dt: number): void {
    const r = this.burn.rect, b = this.burn, pts = this.points;
    if (!r) return;
    const at = (p: BurnPoint): Point => ({ x: r.left + p.u * r.width, y: r.top + p.v * r.height });
    let n = 0;
    for (let p = pts[b.iE]; p && p.b < b.prog; p = pts[++b.iE]) {
      const s = at(p); n++;
      if (p.r < 0.2) this.fx.ember(s.x, s.y);
      if (p.r > 0.984) this.fx.smokePuff(s.x, s.y - 4);
      if (p.r > 0.5 && p.r < 0.53) this.fx.glows.push({ x: s.x, y: s.y, a: 1 });
    }
    for (let p = pts[b.iA]; p && p.b < b.prog - W_EDGE * 0.7; p = pts[++b.iA]) {
      if (p.r > 0.2 && p.r < 0.33) { const s = at(p); this.fx.ash(s.x, s.y); }
    }
    b.heat += (Math.min(1, n / (dt * 60 * 28 * this.k * this.k + 1)) - b.heat) * 0.12;
  }

  private frame(dt: number): void {
    const t = this.clock.t, dark = isDarkPage();
    this.clock.step(dt);
    if (this.burn.active && this.gl) {
      this.gl.render({ prog: this.burn.prog, time: t, flame: this.burn.flame, haze: this.burn.haze, dark: false });
      this.emitBurn(dt);
    }
    this.warmHeat = this.burn.active ? this.burn.heat : Math.max(0, this.warmHeat - dt * 1.5);
    if (this.warmHeat > 0.002) {
      if (!this.warmPos) {
        const c = this.avPt(50, 40);
        this.warmPos = c;
        this.warmEl.style.translate = `${c.x.toFixed(1)}px ${c.y.toFixed(1)}px`;
      }
      this.warmShown = true;
      this.warmEl.style.opacity = (this.warmHeat * (0.8 + 0.2 * noiseAt(t * 0.9, 0.3))).toFixed(3);
    } else if (this.warmShown) {
      this.warmShown = false;
      this.warmEl.style.opacity = "0";
    }
    this.fx.update(dt, t);
    this.fx.draw(dark, t);
    this.pen.apply();
    this.life(dt);
  }

  /** Blinks and small idle motion for the redrawn Trait and for Shiro. */
  private life(dt: number): void {
    const t = this.clock.t, l = this.look, s = this.shiro;
    if (t > l.next) { l.blink = 0; l.next = t + 2.6 + Math.random() * 2.4; }
    l.blink = Math.min(1, l.blink + dt * 9);
    const lid = l.blink < 1 ? Math.max(0.1, Math.abs(l.blink * 2 - 1)) : 1;
    this.eyesEl.setAttribute("transform", `translate(${l.x} ${l.y}) translate(0 45) scale(1 ${lid.toFixed(3)}) translate(0 -45)`);
    if (!s.live) return;
    if (t > s.next) { s.blink = 0; s.next = t + 2 + Math.random() * 3; }
    s.blink = Math.min(1, s.blink + dt * 8);
    const b = s.blink < 1 ? Math.max(0.1, Math.abs(s.blink * 2 - 1)) : 1;
    this.shiroEyesEl.setAttribute("transform", `translate(0 -3) scale(1 ${b.toFixed(3)}) translate(0 3)`);
    this.shiroTongueEl.setAttribute("transform", `rotate(${(Math.sin(t * 9) * 9).toFixed(2)} 0 16.6)`);
    this.shiroEarLEl.setAttribute("transform", `rotate(${(Math.sin(t * 2.2) * 3).toFixed(2)} -23 -15)`);
    this.shiroEarREl.setAttribute("transform", `rotate(${(-Math.sin(t * 2.2 + 0.6) * 3).toFixed(2)} 23 -15)`);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.clock.abort();
    this.gl?.dispose();
    this.gl = null;
    this.fx.clear();
  }
}
