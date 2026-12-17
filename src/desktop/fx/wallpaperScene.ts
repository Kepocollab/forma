/**
 * Drives the wallpaper shader: 30 fps while idle, full rate while something
 * moves (look change, light following the pointer). Stops entirely when
 * paused or still, leaving the last frame on screen.
 */
import type { GlQuad } from "./glQuad";
import { mixGrade, type WallGrade } from "./palettes";

const MAX_PIXELS = 320_000;

export class WallpaperScene {
  private raf = 0;
  private last = 0;
  private time = 8;
  private paused = false;
  private readonly light: [number, number] = [0.3, 0.74];
  private target: [number, number] = [0.3, 0.74];
  private grade: WallGrade;
  private fromGrade: WallGrade;
  private toGrade: WallGrade;
  private gradeAt = -1;
  private cssWidth = 1;
  private cssHeight = 1;
  private width = 1;
  private height = 1;

  constructor(
    private readonly quad: GlQuad,
    private readonly canvas: HTMLCanvasElement,
    grade: WallGrade,
    private readonly still: boolean,
  ) {
    this.grade = grade;
    this.fromGrade = grade;
    this.toGrade = grade;
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (this.cssWidth * this.cssHeight)));
    this.width = Math.max(1, Math.round(this.cssWidth * scale));
    this.height = Math.max(1, Math.round(this.cssHeight * scale));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.render(performance.now(), 0);
  }

  setGrade(next: WallGrade, animate: boolean): void {
    this.fromGrade = this.grade;
    this.toGrade = next;
    if (!animate || this.still) {
      this.grade = next;
      this.gradeAt = -1;
      this.render(performance.now(), 0);
      return;
    }
    this.gradeAt = performance.now();
    this.kick();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) this.kick();
  }

  pointer(u: number, v: number): void {
    if (this.still) return;
    this.target = [u, v];
    this.kick();
  }

  /** Stops drawing; the canvas and its program go back to the pool. */
  dispose(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private busy(): boolean {
    const moving = Math.abs(this.target[0] - this.light[0]) + Math.abs(this.target[1] - this.light[1]) > 0.002;
    return this.gradeAt >= 0 || moving;
  }

  private kick(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.quad.lost() || this.paused || (typeof document !== "undefined" && document.hidden)) return;
    const busy = this.busy();
    if (!busy) return;
    const dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    if (!this.still) this.time += dt / 1000;
    this.render(now, dt);
    if (this.busy()) this.kick();
  };

  private render(now: number, dt: number): void {
    const q = this.quad;
    const k = 1 - Math.exp((-dt / 1000) * 3.2);
    this.light[0] += (this.target[0] - this.light[0]) * k;
    this.light[1] += (this.target[1] - this.light[1]) * k;
    if (this.gradeAt >= 0) {
      const t = Math.min(1, (now - this.gradeAt) / 900);
      this.grade = mixGrade(this.fromGrade, this.toGrade, t * t * (3 - 2 * t));
      if (t >= 1) this.gradeAt = -1;
    }
    const g = this.grade;
    q.set("uRes", [this.width, this.height]);
    q.set("uTime", this.time);
    q.set("uLight", this.light);
    q.set("uBg", g.bg);
    q.set("uC0", g.c0);
    q.set("uC1", g.c1);
    q.set("uC2", g.c2);
    q.set("uC3", g.c3);
    q.set("uAmbient", g.ambient);
    q.set("uGloss", g.gloss);
    q.set("uLift", g.lift);
    q.draw(this.width, this.height);
  }
}
