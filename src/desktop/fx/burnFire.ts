/**
 * Pooled WebGL fire canvas: warm compile, viewport sizing, per-frame uniforms.
 * Shared by the web sandbox (transparent fire overlay, uPaper=0) and the
 * native overlay (opaque GPU paper cover, uPaper=1).
 */
import { VERTEX_SRC } from "./shaderSource";
import { FIRE_FRAGMENT } from "./fireSource";
import { igniteGlow, type BurnPlan } from "./burnPlan";
import { activeTheme, paperColor } from "./burnCover";
import { bindCoverTexture, quadFailed, quadReady, releaseCoverTexture, takeQuad, warmQuad, type PooledQuad, type QuadSpec } from "./glPool";

const FIRE: QuadSpec = { vertex: VERTEX_SRC, fragment: FIRE_FRAGMENT, extensions: ["OES_standard_derivatives"] };
export const FIRE_MAX_PIXELS = 260_000;
export const NATIVE_MAX_PIXELS = 400_000;
export const MAX_HOLD_MS = 1500;
const FADE_TAIL = 0.14;

/** Snapshot of the app window burned as the native paper sheet (rect in top-left CSS px). */
export interface CoverShot {
  image: TexImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FireFrame {
  width: number;
  height: number;
  maxPixels: number;
  plan: BurnPlan;
  start: number;
  held: number;
  configured: boolean;
  paperOn: boolean;
  coverOn: boolean;
  coverShot: CoverShot | null;
  theme: string;
  fireDead: boolean;
}

export interface PreparedFireSize {
  width: number;
  height: number;
  maxPixels: number;
}

let fire: PooledQuad | null = null;
let host: HTMLElement | null = null;
let parkTimer = 0;
let shrinkTimer = 0;
let prepared: PreparedFireSize | null = null;
const lastCoverRects = new WeakMap<PooledQuad, string>();

/**
 * Where the desktop and the fire live: a body-level host outside Forma's
 * tree, so mounting them never restyles Forma's (large) document.
 */
export function desktopHost(): HTMLElement {
  if (host?.isConnected) return host;
  host = document.createElement("div");
  host.id = "forma-desktop-host";
  document.body.appendChild(host);
  return host;
}

function sizeFor(width: number, height: number, maxPixels: number): [number, number] {
  const area = Math.max(1, width * height);
  const scale = Math.min(1, Math.sqrt(maxPixels / area));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number): boolean {
  if (canvas.width === width && canvas.height === height) return false;
  canvas.width = width;
  canvas.height = height;
  return true;
}

function sizePrepared(q: PooledQuad): void {
  if (!prepared) return;
  const [cw, ch] = sizeFor(prepared.width, prepared.height, prepared.maxPixels);
  sizeCanvas(q.canvas, cw, ch);
}

function fireCanvas(): PooledQuad | null {
  if (fire && !fire.quad.lost()) return fire;
  const next = takeQuad("fire", FIRE);
  if (!next) return null;
  fire?.canvas.remove();
  fire = next;
  // Build the GPU pipeline before resizing (takeQuad can win the race against the settle timer).
  if (next.canvas.width === 1 && next.canvas.height === 1) next.quad.draw(1, 1);
  const c = fire.canvas;
  c.setAttribute("aria-hidden", "true");
  c.dataset.testid = "desktop-burn";
  Object.assign(c.style, {
    position: "fixed", inset: "0", width: "100%", height: "100%", zIndex: "70", display: "none", cursor: "default", pointerEvents: "none",
  });
  desktopHost().appendChild(c);
  return fire;
}

function cancelShrink(): void {
  if (shrinkTimer) {
    window.clearTimeout(shrinkTimer);
    shrinkTimer = 0;
  }
}

/** Compiles the fire program and parks a hidden canvas, pre-sized when a viewport is given. */
export function warmFire(size?: PreparedFireSize): void {
  cancelShrink();
  if (size) prepared = size;
  if (!fire || fire.quad.lost()) warmQuad("fire", FIRE);
  const live = fire && !fire.quad.lost();
  if (live || parkTimer) {
    if (fire && live && prepared) sizePrepared(fire);
    return;
  }
  const park = () => {
    parkTimer = 0;
    if (fire && !fire.quad.lost()) return;
    if (quadReady("fire")) {
      const q = fireCanvas();
      if (q && prepared) sizePrepared(q);
      return;
    }
    if (!quadFailed("fire")) parkTimer = window.setTimeout(park, 60);
  };
  park();
}

export function currentFire(): PooledQuad | null {
  return fire && !fire.quad.lost() ? fire : null;
}

/** Uploads the app snapshot ahead of the launch event so the first fire frame never pays for it. */
export function warmCoverTexture(image: TexImageSource | null): void {
  const q = currentFire();
  if (q && image) bindCoverTexture(q, image);
}

/** Waits for the pooled WebGL fire program to finish compiling so frame 0 never falls back to CPU clip. */
export function waitFireReady(timeoutMs = 700, image?: TexImageSource | null): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  warmFire();
  const finish = (): boolean => {
    const q = fireCanvas();
    if (!q) return false;
    if (prepared) sizePrepared(q);
    if (image) bindCoverTexture(q, image);
    return true;
  };
  if (fire && !fire.quad.lost()) return Promise.resolve(finish());
  if (quadFailed("fire")) return Promise.resolve(false);
  if (quadReady("fire")) return Promise.resolve(finish());
  return new Promise<boolean>((resolve) => {
    const deadline = performance.now() + timeoutMs;
    const step = () => {
      if (fire && !fire.quad.lost()) { resolve(finish()); return; }
      if (quadFailed("fire")) { resolve(false); return; }
      if (quadReady("fire") || performance.now() >= deadline) { resolve(finish()); return; }
      if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(step);
      else window.setTimeout(step, 16);
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(step);
    else window.setTimeout(step, 16);
  });
}

export function releaseFireCover(): void {
  if (fire) lastCoverRects.delete(fire);
  releaseCoverTexture();
}

export function hideFire(): void {
  if (fire) fire.canvas.style.display = "none";
}

/** Frees the big framebuffer and cover texture later; resizing right at the end would stall the frame. */
export function shrinkWebFireLater(idle: () => boolean): void {
  cancelShrink();
  shrinkTimer = window.setTimeout(() => {
    shrinkTimer = 0;
    if (!idle()) return;
    releaseCoverTexture();
    if (fire) {
      fire.canvas.style.display = "none";
      fire.canvas.width = 1;
      fire.canvas.height = 1;
    }
  }, 2000);
}

/** Web path: lights the canvas once its program is compiled; false while still waiting. */
export function litWebFire(r: FireFrame): boolean {
  cancelShrink();
  if (fire && !fire.quad.lost() && fire.canvas.style.display === "block") return true;
  if ((!fire || fire.quad.lost()) && !quadReady("fire") && r.held < MAX_HOLD_MS) return false;
  const gl = fireCanvas();
  if (!gl) return true;
  const [cw, ch] = sizeFor(r.width, r.height, FIRE_MAX_PIXELS);
  sizeCanvas(gl.canvas, cw, ch);
  gl.canvas.style.display = "block";
  return true;
}

/** Native path: never blocks on driver compilation; null means "not ready, use fallback". */
export function ensureNativeFire(r: FireFrame): PooledQuad | null {
  cancelShrink();
  if (!(fire && !fire.quad.lost())) {
    if (r.fireDead || !quadReady("fire")) return null;
    if (!fireCanvas()) {
      r.fireDead = true;
      return null;
    }
  }
  const gl = fire;
  if (!gl || gl.quad.lost()) return null;
  const [cw, ch] = sizeFor(r.width, r.height, r.maxPixels);
  if (sizeCanvas(gl.canvas, cw, ch)) r.configured = false;
  if (gl.canvas.style.display !== "block") gl.canvas.style.display = "block";
  return gl;
}

/** Draws one frame; static uniforms upload only on canvas resize, new quad, theme or paper-mode changes. */
export function drawFire(q: PooledQuad, r: FireFrame, now: number, front: number, p: number, paper: boolean): void {
  const gl = q.quad;
  const cw = q.canvas.width;
  const ch = q.canvas.height;
  const theme = activeTheme();
  const shot = paper ? r.coverShot : null;
  const coverOn = shot ? bindCoverTexture(q, shot.image) : false;
  if (!r.configured || r.paperOn !== paper || r.coverOn !== coverOn) {
    r.configured = true;
    r.paperOn = paper;
    r.coverOn = coverOn;
    gl.set("uRes", [cw, ch]);
    gl.set("uScale", cw / r.width);
    gl.set("uIg0", r.plan.ig0);
    gl.set("uIg1", r.plan.ig1);
    gl.set("uIg2", r.plan.ig2);
    gl.set("uIgDelay", r.plan.delays);
    gl.set("uSeed", r.plan.seed);
    gl.set("uPaper", paper ? 1 : 0);
    gl.set("uCover", coverOn ? 1 : 0);
    if (coverOn && shot) {
      const rectKey = `${shot.x},${shot.y},${shot.w},${shot.h},${r.height}`;
      if (lastCoverRects.get(q) !== rectKey) {
        lastCoverRects.set(q, rectKey);
        // GL is y-up while snapshot geometry is top-left CSS px: convert to the rect's bottom edge.
        gl.set("uCoverPos", [shot.x, r.height - (shot.y + shot.h)]);
        gl.set("uCoverSize", [shot.w, shot.h]);
      }
    } else {
      lastCoverRects.delete(q);
    }
    r.theme = "";
  } else if (coverOn && shot) {
    const rectKey = `${shot.x},${shot.y},${shot.w},${shot.h},${r.height}`;
    if (lastCoverRects.get(q) !== rectKey) {
      lastCoverRects.set(q, rectKey);
      gl.set("uCoverPos", [shot.x, r.height - (shot.y + shot.h)]);
      gl.set("uCoverSize", [shot.w, shot.h]);
    }
  }
  if (r.theme !== theme) {
    r.theme = theme;
    gl.set("uLift", theme === "dark" ? 0 : 1);
    if (paper) gl.set("uPaperCol", paperColor(theme));
  }
  gl.set("uTime", (now - r.start + r.held) / 1000 + r.plan.seed);
  gl.set("uBurn", front);
  gl.set("uIgnite", igniteGlow(p));
  gl.set("uFade", Math.min(1, (1 - p) / FADE_TAIL));
  gl.draw(cw, ch);
}
