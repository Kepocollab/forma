/**
 * The wall of chat behind the intro: its words pop in at random and it drifts on the
 * intro's own clock (so it hangs when time does), and is swept away by the
 * snap's shockwave. One WebGL canvas; the shader compiles in the background
 * and nothing shows until it is ready, so the first frame is already smooth.
 */
import { GlQuad, type PendingQuad } from "@/desktop/fx/glQuad";
import { IntroClock, RELEASE_MS, WAVE_MS, waveRadius } from "./introClock";
import { typesetWall } from "./introText";
import { WALL_FRAGMENT, WALL_VERTEX } from "./wallShader";

/** Drift of the transcript, CSS px per (virtual) ms. */
const DRIFT = 0.012;
/** Words appear at random; before the Trait sets the pace, the whole wall takes this long. */
const APPEAR_MS = 7000;
const SPARE = 280;
const MAX_PIXELS = 2_400_000;

type Rgb = readonly [number, number, number];

/** An opaque-enough CSS colour as 0…1 RGB, else null. */
function rgb(css: string): Rgb | null {
  const parts = css.match(/rgba?\(([^)]+)\)/)?.[1]?.split(/[ ,/]+/).filter(Boolean).map(Number);
  if (!parts || parts.length < 3 || (parts[3] ?? 1) < 0.5) return null;
  return [(parts[0] ?? 0) / 255, (parts[1] ?? 0) / 255, (parts[2] ?? 0) / 255];
}

/** The colour actually painted behind the stage. */
function backdrop(el: HTMLElement | null): Rgb | null {
  for (let node = el; node; node = node.parentElement) {
    const c = rgb(getComputedStyle(node).backgroundColor);
    if (c) return c;
  }
  return rgb(getComputedStyle(document.body).backgroundColor);
}

export class IntroWall {
  private readonly canvas = document.createElement("canvas");
  private pending: PendingQuad | null = null;
  private quad: GlQuad | null = null;
  private raf = 0;
  private w = 1;
  private h = 1;
  private scale = 1;
  private tex: readonly [number, number] = [1, 1];
  private textures: WebGLTexture[] = [];
  private floodAt = -1;
  private lastV = 0;
  private appear = 0;
  private appearRate = 1 / APPEAR_MS;
  private origin: readonly [number, number] = [0, 0];
  private reach = 1;
  private colors: { bg: Rgb; ink: Rgb } = { bg: [1, 1, 1], ink: [0, 0, 0] };
  private sizeDirty = false;
  private colorsDirty = false;
  private themeObserver: MutationObserver | null = null;
  private listening = false;

  constructor(private readonly stage: HTMLElement, private readonly clock: IntroClock) {}

  /** Starts typesetting and compiling; false if this browser cannot draw it. */
  mount(lang: "fr" | "en"): boolean {
    const { stage, canvas } = this;
    this.w = Math.max(1, stage.clientWidth);
    this.h = Math.max(1, stage.clientHeight);
    this.scale = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (this.w * this.h))));
    canvas.width = Math.round(this.w * this.scale);
    canvas.height = Math.round(this.h * this.scale);
    canvas.className = "intro-wall";
    canvas.setAttribute("aria-hidden", "true");
    // Inserted now, while the stage is still empty: adding or removing a node there later
    // restyles the whole home (~30 ms). From here on it is only shown and hidden via visibility.
    canvas.style.visibility = "hidden";
    const center = stage.querySelector(".fm-companion-center");
    if (center) center.before(canvas);
    else stage.prepend(canvas);
    this.pending = GlQuad.begin(canvas, WALL_VERTEX, WALL_FRAGMENT);
    if (!this.pending) return false;
    const css = getComputedStyle(stage);
    this.colors = {
      bg: backdrop(stage) ?? this.colors.bg,
      ink: rgb(css.color) ?? this.colors.ink,
    };
    const text = typesetWall(this.w, this.h + SPARE, this.scale, lang, css.fontFamily || "system-ui, sans-serif");
    this.tex = [text.width, text.height];
    const gl = canvas.getContext("webgl");
    if (!gl) return false;
    const inkTex = gl.createTexture();
    const whenTex = gl.createTexture();
    if (!inkTex || !whenTex) {
      if (inkTex) gl.deleteTexture(inkTex);
      if (whenTex) gl.deleteTexture(whenTex);
      return false;
    }
    this.textures = [inkTex, whenTex];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, inkTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, text.canvas);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, whenTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, text.width, text.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, text.when);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    this.attachObservers();
    this.raf = requestAnimationFrame(this.frame);
    return true;
  }

  private onResize = (): void => { this.sizeDirty = true; };

  private attachObservers(): void {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener("resize", this.onResize, { passive: true });
    if (typeof MutationObserver !== "undefined") {
      this.themeObserver = new MutationObserver(() => { this.colorsDirty = true; });
      this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    }
  }

  private syncSize(now: number): void {
    this.sizeDirty = false;
    const w = Math.max(1, this.stage.clientWidth);
    const h = Math.max(1, this.stage.clientHeight);
    const scale = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h))));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    this.w = w; this.h = h; this.scale = scale;
    if (this.canvas.width !== cw) this.canvas.width = cw;
    if (this.canvas.height !== ch) this.canvas.height = ch;
    if (this.clock.since(now) >= 0) {
      const [ox, oy] = this.origin;
      this.reach = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy)) + 80;
    }
  }

  private syncColors(): void {
    this.colorsDirty = false;
    const css = getComputedStyle(this.stage);
    this.colors = { bg: backdrop(this.stage) ?? this.colors.bg, ink: rgb(css.color) ?? this.colors.ink };
  }

  /** Paces the words so that `fraction` of them are out `ms` (intro time) from now. */
  pace(ms: number, fraction: number): void {
    this.appearRate = Math.max(0, fraction - this.appear) / Math.max(1, ms);
  }

  /** The snap at viewport point (x, y): returns the wave's reach, for the tiles to follow it. */
  snap(x: number, y: number, now: number): number {
    const box = this.stage.getBoundingClientRect();
    const ox = x - box.left, oy = y - box.top;
    this.origin = [ox, oy];
    this.reach = Math.hypot(Math.max(ox, this.w - ox), Math.max(oy, this.h - oy)) + 80;
    this.clock.warp(now);
    return this.reach;
  }

  /** Stops drawing at once (cheap). `unmount` also frees the node and its GPU context:
   *  pass it only from the stage's own teardown, where the page restyles anyway. */
  dispose(unmount = false): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.listening) {
      this.listening = false;
      window.removeEventListener("resize", this.onResize);
    }
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.canvas.style.visibility = "hidden";
    if (!unmount) return;
    const gl = this.canvas.getContext("webgl");
    if (gl && !gl.isContextLost()) {
      for (const tex of this.textures) gl.deleteTexture(tex);
    }
    this.textures = [];
    if (this.quad) this.quad.release();
    else if (this.pending?.ready()) this.pending.finish()?.release();
    this.quad = null;
    this.pending = null;
    this.canvas.remove();
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const v = this.clock.tick(now);
    if (!this.quad) {
      if (!this.pending || this.clock.since(now) >= 0) { this.dispose(); return; }
      if (!this.pending.ready()) return;
      this.quad = this.pending.finish();
      this.pending = null;
      if (!this.quad) { this.dispose(); return; }
      this.quad.setInt("uTex", 0);
      this.quad.setInt("uWhen", 1);
      this.canvas.style.visibility = "visible";
      this.floodAt = v;
      this.lastV = v;
    }
    if (this.sizeDirty) this.syncSize(now);
    if (this.colorsDirty) this.syncColors();
    this.appear = Math.min(1, this.appear + (v - this.lastV) * this.appearRate);
    this.lastV = v;
    const since = this.clock.since(now);
    const front = since < 0 ? -1 : waveRadius(since, this.reach);
    if (since > RELEASE_MS + WAVE_MS + 120) { this.dispose(); return; }
    const q = this.quad;
    q.set("uRes", [this.canvas.width, this.canvas.height]);
    q.set("uScale", this.scale);
    q.set("uTexSize", this.tex);
    q.set("uScroll", DRIFT * (v - this.floodAt));
    q.set("uAppear", this.appear);
    q.set("uOrigin", this.origin);
    q.set("uFront", front);
    q.set("uBend", this.clock.bend(now));
    q.set("uTime", now / 1000);
    q.set("uBg", this.colors.bg);
    q.set("uInk", this.colors.ink);
    q.draw(this.canvas.width, this.canvas.height);
  };
}
