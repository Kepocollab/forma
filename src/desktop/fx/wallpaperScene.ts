/**
 * Drives the hybrid WebGL 1 + Canvas 2D Retina desktop wallpaper:
 * 60 fps during transitions/pointer/done, 0 rAF at equilibrium (or when paused,
 * hidden, or under prefers-reduced-motion). Cross-fades look/theme swaps (540ms).
 */
import type { Rgb, WallLookId, WallpaperState, WallTheme } from "./palettes";
import { clampNum, mixNum, smoothNum, type ArtFrame, type WallpaperMote } from "./wallpaperArtShared";
import { drawLightArt, drawLightFallback } from "./wallpaperArtLight";
import { drawDarkArt, drawDarkFallback } from "./wallpaperArtDark";
import { returnWallpaperGl, takeWallpaperGl, type WallpaperGl } from "./wallpaperGl";

const MAX_PIXELS = 380_000;
const FADE_MS = 540;
const DONE_SEC = 1.65;

export class WallpaperScene {
  private readonly gl: WallpaperGl | null;
  private readonly c2d: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly fadeCanvas: HTMLCanvasElement;
  private readonly fadeCtx: CanvasRenderingContext2D | null;
  private fadeAnim: Animation | null = null;
  private raf = 0; private last = 0; private time = 6;
  private paused = false; private disposed = false;
  private lookId: WallLookId; private theme: WallTheme; private state: WallpaperState = "idle";
  private inkMix: [number, number, number]; private inkTarget: [number, number, number];
  private focus: [number, number] = [0.60, 0.48]; private focusTarget: [number, number] = [0.60, 0.48];
  private wThink = 0; private wWork = 0; private wLinked = 0;
  private donePulse = 0; private doneActive = false; private doneElapsed = 0;
  private cssWidth = 1; private cssHeight = 1; private glWidth = 1; private glHeight = 1;
  private readonly motes: WallpaperMote[];

  constructor(private readonly host: HTMLElement, lookId: WallLookId, theme: WallTheme, inkRgb: Rgb, private still: boolean) {
    this.lookId = lookId; this.theme = theme;
    this.inkMix = [inkRgb[0], inkRgb[1], inkRgb[2]];
    this.inkTarget = [inkRgb[0], inkRgb[1], inkRgb[2]];
    this.motes = Array.from({ length: 6 }, (_, i) => ({
      x: 0.56 + ((i * 0.137) % 0.36), y: 0.20 + ((i * 0.213) % 0.65),
      v: 0.018 + (i % 3) * 0.008, drift: (i % 2 === 0 ? 1 : -1) * (0.008 + (i % 3) * 0.003), phase: i * 1.37,
    }));

    this.gl = takeWallpaperGl();
    if (this.gl) {
      Object.assign(this.gl.canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", pointerEvents: "none", zIndex: "0" });
      this.host.appendChild(this.gl.canvas);
    }

    this.c2d = document.createElement("canvas");
    Object.assign(this.c2d.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", pointerEvents: "none", zIndex: "1" });
    this.host.appendChild(this.c2d);
    this.ctx = this.c2d.getContext("2d");

    this.fadeCanvas = document.createElement("canvas");
    this.fadeCanvas.className = "wd-wp-fade";
    this.fadeCanvas.style.opacity = "0";
    this.host.appendChild(this.fadeCanvas);
    this.fadeCtx = this.fadeCanvas.getContext("2d");
  }

  resize(cssWidth: number, cssHeight: number): void {
    const w = Math.max(1, Math.round(cssWidth));
    const h = Math.max(1, Math.round(cssHeight));
    this.cssWidth = w; this.cssHeight = h;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
    this.glWidth = Math.max(1, Math.round(w * scale)); this.glHeight = Math.max(1, Math.round(h * scale));
    this.gl?.resize(this.glWidth, this.glHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.c2d.width = Math.round(w * dpr); this.c2d.height = Math.round(h * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fadeCanvas.width = this.glWidth; this.fadeCanvas.height = this.glHeight;
    this.render();
  }

  setScene(lookId: WallLookId, theme: WallTheme, inkRgb: Rgb, animate: boolean): void {
    const changed = lookId !== this.lookId || theme !== this.theme;
    this.inkTarget = [inkRgb[0], inkRgb[1], inkRgb[2]];
    if (!changed) {
      if (this.still) {
        this.inkMix = [inkRgb[0], inkRgb[1], inkRgb[2]];
        this.render();
      } else if (this.fastMotion()) {
        this.kick();
      }
      return;
    }

    if (animate && !this.still && this.cssWidth > 1 && this.cssHeight > 1 && this.fadeCtx) {
      this.render();
      this.fadeCtx.clearRect(0, 0, this.fadeCanvas.width, this.fadeCanvas.height);
      if (this.gl && !this.gl.lost()) this.fadeCtx.drawImage(this.gl.canvas, 0, 0, this.fadeCanvas.width, this.fadeCanvas.height);
      this.fadeCtx.drawImage(this.c2d, 0, 0, this.fadeCanvas.width, this.fadeCanvas.height);
      this.fadeAnim?.cancel();
      this.fadeCanvas.style.opacity = "1";
      this.lookId = lookId;
      this.theme = theme;
      this.inkMix = [inkRgb[0], inkRgb[1], inkRgb[2]];
      this.render();
      const anim = this.fadeCanvas.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: FADE_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
      );
      this.fadeAnim = anim;
      void anim.finished.then(() => {
        if (this.fadeAnim === anim) {
          this.fadeAnim = null;
          this.fadeCanvas.style.opacity = "0";
          anim.cancel();
        }
      }).catch(() => { /* cancelled by a newer swap */ });
      this.kick();
      return;
    }

    this.lookId = lookId;
    this.theme = theme;
    this.inkMix = [inkRgb[0], inkRgb[1], inkRgb[2]];
    this.render();
    if (!this.still && this.fastMotion()) this.kick();
  }

  setStill(still: boolean): void {
    if (this.still === still) return;
    this.still = still;
    if (!still) { if (this.fastMotion()) this.kick(); return; }
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0; this.last = 0;
    this.fadeAnim?.cancel(); this.fadeAnim = null;
    this.fadeCanvas.style.opacity = "0";
    this.doneActive = false; this.snapToRest();
    this.donePulse = this.state === "done" ? 0.8 : 0;
    this.render();
  }

  setState(next: WallpaperState): void {
    if (this.state === next && next !== "done") return;
    this.state = next;
    if (next === "done") { this.doneActive = true; this.doneElapsed = 0; }
    if (this.still) {
      this.doneActive = false; this.snapToRest();
      this.donePulse = next === "done" ? 0.8 : 0;
      this.render(); return;
    }
    this.kick();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.last = 0; }
    else if (!this.still && this.fastMotion()) this.kick();
  }

  pointer(u: number, v: number): void {
    if (this.still) return;
    const nu = clampNum(u, 0.08, 0.92), nv = clampNum(v, 0.08, 0.92);
    if (Math.abs(nu - this.focusTarget[0]) + Math.abs(nv - this.focusTarget[1]) < 0.0005) return;
    this.focusTarget = [nu, nv];
    this.kick();
  }

  dispose(): void {
    this.disposed = true; this.setPaused(true);
    this.fadeAnim?.cancel(); this.fadeAnim = null;
    this.c2d.remove(); this.fadeCanvas.remove();
    returnWallpaperGl(this.gl);
  }

  private fastMotion(): boolean {
    const movingFocus = Math.abs(this.focusTarget[0] - this.focus[0]) + Math.abs(this.focusTarget[1] - this.focus[1]) > 0.002;
    const settlingState =
      Math.abs((this.state === "think" ? 1 : 0) - this.wThink) > 0.01
      || Math.abs((this.state === "work" ? 1 : 0) - this.wWork) > 0.01
      || Math.abs((this.state === "linked" ? 1 : 0) - this.wLinked) > 0.01;
    const movingInk =
      Math.abs(this.inkTarget[0] - this.inkMix[0])
      + Math.abs(this.inkTarget[1] - this.inkMix[1])
      + Math.abs(this.inkTarget[2] - this.inkMix[2]) > 0.005;
    return this.doneActive || this.donePulse > 0.005 || movingFocus || settlingState || movingInk || this.fadeAnim !== null;
  }

  private snapToRest(): void {
    this.focus = [this.focusTarget[0], this.focusTarget[1]];
    this.inkMix = [this.inkTarget[0], this.inkTarget[1], this.inkTarget[2]];
    this.wThink = this.state === "think" ? 1 : 0;
    this.wWork = this.state === "work" ? 1 : 0;
    this.wLinked = this.state === "linked" ? 1 : 0;
    if (!this.doneActive) this.donePulse = 0;
  }

  private kick(): void {
    if (!this.disposed && !this.paused && !this.still && !this.raf && !(typeof document !== "undefined" && document.hidden)) {
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.disposed || this.paused || this.still || (typeof document !== "undefined" && document.hidden)) return;
    if (!this.fastMotion()) { this.snapToRest(); this.render(); this.last = 0; return; }
    const dt = this.last ? Math.min(0.064, (now - this.last) / 1000) : 0.016;
    this.last = now;
    this.step(dt);
    if (!this.fastMotion()) { this.snapToRest(); this.render(); this.last = 0; return; }
    this.render();
    this.kick();
  };

  private step(dt: number): void {
    this.time += dt;
    const kState = 1 - Math.exp(-dt * 3.8), kFocus = 1 - Math.exp(-dt * 3.5), kInk = 1 - Math.exp(-dt * 4.2);
    this.focus[0] = mixNum(this.focus[0], this.focusTarget[0], kFocus);
    this.focus[1] = mixNum(this.focus[1], this.focusTarget[1], kFocus);
    this.inkMix[0] = mixNum(this.inkMix[0], this.inkTarget[0], kInk);
    this.inkMix[1] = mixNum(this.inkMix[1], this.inkTarget[1], kInk);
    this.inkMix[2] = mixNum(this.inkMix[2], this.inkTarget[2], kInk);
    this.wThink = mixNum(this.wThink, this.state === "think" ? 1 : 0, kState);
    this.wWork = mixNum(this.wWork, this.state === "work" ? 1 : 0, kState);
    this.wLinked = mixNum(this.wLinked, this.state === "linked" ? 1 : 0, kState);
    if (this.doneActive) {
      this.doneElapsed += dt;
      if (this.doneElapsed >= DONE_SEC) { this.doneActive = false; this.donePulse = 0; }
      else {
        this.donePulse = this.doneElapsed < 0.26
          ? smoothNum(0, 0.26, this.doneElapsed)
          : 1 - smoothNum(0.26, DONE_SEC, this.doneElapsed);
      }
    } else {
      this.donePulse = mixNum(this.donePulse, 0, kState);
    }
    if (this.lookId === "braise") {
      for (const m of this.motes) { m.y -= m.v * dt; if (m.y < 0.08) m.y = 0.88; }
    }
  }

  private render(): void {
    const doneProg = this.doneActive ? clampNum(this.doneElapsed / DONE_SEC, 0, 1) : (this.state === "done" && this.still ? 0.5 : 0);
    const glDrawn = this.gl?.draw(this.lookId, this.theme, {
      res: [this.glWidth, this.glHeight], time: this.time, focus: [this.focus[0], 1 - this.focus[1]],
      ink: this.inkMix, wThink: this.wThink, wWork: this.wWork, wLinked: this.wLinked, done: this.donePulse, doneProg,
    }) === true;
    if (!this.ctx) return;
    if (glDrawn) this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    else if (this.theme === "dark") drawDarkFallback(this.lookId, this.ctx, this.cssWidth, this.cssHeight);
    else drawLightFallback(this.lookId, this.ctx, this.cssWidth, this.cssHeight);
    const frame: ArtFrame = {
      w: this.cssWidth, h: this.cssHeight, time: this.time, focus: this.focus, inkRgb: this.inkMix,
      wThink: this.wThink, wWork: this.wWork, wLinked: this.wLinked, donePulse: this.donePulse, doneProg, motes: this.motes,
    };
    if (this.theme === "dark") drawDarkArt(this.lookId, this.ctx, frame);
    else drawLightArt(this.lookId, this.ctx, frame);
  }
}
