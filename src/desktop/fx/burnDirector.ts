/**
 * Plays a burn between Forma and the desktop. One fire canvas floats above
 * both screens; the desktop stage is clipped to the burnt hole (reveal) or to
 * the paper still standing (consume), traced from the same field the shader
 * draws. Native WKWebView reveals use a GPU paper cover (uPaper=1) so the
 * curtain never repaints a huge clip-path; if WebGL fails, the cached field
 * grid falls back to the DOM clip path. Lives outside React: the click lights
 * the spark before the stage mounts.
 */
import { BURN_FROM, burnFront, type BurnPlan } from "./burnPlan";
import { sampleField, type FieldGrid } from "./burnField";
import { burntOutline, coverClip, HIDDEN_CLIP, revealClip } from "./burnClip";
import { cachedGeometry, computeGeometry, prepareGeometry, type BurnGeometryRequest } from "./burnCache";
import { applyGpuCover, releaseGpuCover } from "./burnCover";
import { strikeSpark, warmSparkNodes } from "./burnSpark";
import { quadFailed } from "./glPool";
import {
  currentFire, desktopHost, drawFire, ensureNativeFire, FIRE_MAX_PIXELS, hideFire, litWebFire,
  MAX_HOLD_MS, NATIVE_MAX_PIXELS, releaseFireCover, shrinkWebFireLater, warmFire, type CoverShot, type FireFrame,
} from "./burnFire";

export { desktopHost } from "./burnFire";

export type BurnMode = "reveal" | "consume";

export interface IgniteBurnOptions {
  twin?: boolean;
  waitForTarget?: boolean;
  durationMs?: number;
  /** Native overlay profile: GPU paper cover, cached geometry, lighter canvas, throttled clip fallback. */
  native?: boolean;
  /** Snapshot of the real app window to burn as the native paper sheet (falls back to uPaperCol). */
  cover?: CoverShot | null;
}

export const REVEAL_MS = 2200;
export const CONSUME_MS = 1500;

const CELL = 22;
const NATIVE_CELL = 28;
const CLIP_MS = 33;
const NATIVE_CLIP_MS = 50;
const WATCHDOG_MS = 500;
const NATIVE_INSET = 56;
const NATIVE_FLOOR = 24;
const HIDDEN = HIDDEN_CLIP;

type GpuCover = "pending" | "on" | "off";

interface Run extends FireFrame {
  mode: BurnMode;
  native: boolean;
  cover: boolean;
  gpu: GpuCover;
  grid: FieldGrid | null;
  to: number;
  duration: number;
  cell: number;
  /** Puts out the compositor spark once the fire has caught. */
  douse: () => void;
  /** Last frame time, to hold the smoulder while the desktop is still mounting. */
  last: number;
  clipMs: number;
  clipAt: number;
  waitForTarget: boolean;
  promise: Promise<void>;
  resolve: () => void;
}

let run: Run | null = null;
let target: HTMLElement | null = null;
let clip = "none";
let raf = 0;
let watchdog = 0;
let releaseTimer = 0;
const waits = new Set<Promise<unknown>>();

const stillMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const isNative = () => document.documentElement.dataset.shell === "native";

/** Native reveal origin: the same bottom-right inset used by the overlay launch. */
export function nativeRevealPoint(): { x: number; y: number; width: number; height: number } {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  return { x: Math.max(NATIVE_FLOOR, width - NATIVE_INSET), y: Math.max(NATIVE_FLOOR, height - NATIVE_INSET), width, height };
}

/** Compile the fire program ahead of the click (idle, hover, focus) and park the fire canvas. */
export function warmBurn(): void {
  warmSparkNodes(desktopHost);
  warmFire();
}

/** Precomputes the native reveal plan/grid + canvas size while the overlay is hidden. */
export function prepareNativeReveal(): void {
  if (run) return;
  const point = nativeRevealPoint();
  prepareGeometry({ ...point, twin: true, clipActive: true, cell: NATIVE_CELL });
  warmSparkNodes(desktopHost);
  warmFire({ width: point.width, height: point.height, maxPixels: NATIVE_MAX_PIXELS });
}

export function burning(): BurnMode | null {
  return run?.mode ?? null;
}

/** The element the burn uncovers or eats; gets its clip at once, before paint. */
export function attachBurnTarget(el: HTMLElement | null): void {
  if (target && target !== el) {
    delete target.dataset.burning;
    if (run?.cover) {
      releaseGpuCover(target);
      target.style.clipPath = "none";
    }
  }
  target = el;
  if (!el) return;
  if (run?.cover && run.gpu === "on") applyGpuCover(el);
  else el.style.clipPath = run ? clip : "none";
  if (run) el.dataset.burning = "true";
}

/** Drops the native GPU cover bookkeeping once the curtain has unmounted. */
export function releaseBurnCover(): void {
  releaseGpuCover();
}

/** Keeps the spark smouldering (the hole closed) until `ready` settles. */
export function deferBurn(ready: Promise<unknown>): void {
  waits.add(ready);
  void ready.finally(() => waits.delete(ready));
}

function setClip(next: string): void {
  if (clip === next && (!target || target.style.clipPath === next)) return;
  clip = next;
  if (target && target.style.clipPath !== next) target.style.clipPath = next;
}

export function igniteBurn(mode: BurnMode, x: number, y: number, options?: IgniteBurnOptions): Promise<void> {
  if (run) return run.promise;
  if (stillMotion()) {
    setClip(mode === "reveal" ? "none" : HIDDEN);
    return Promise.resolve();
  }
  const native = options?.native === true || isNative();
  const cover = native && mode === "reveal";
  warmBurn();
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const twin = options?.twin === true;
  const waitForTarget = options?.waitForTarget !== false;
  const clipActive = waitForTarget || target !== null;
  const cell = native ? NATIVE_CELL : CELL;
  const req: BurnGeometryRequest = { x, y, width, height, twin, clipActive, cell };
  const geom = (native ? cachedGeometry(req) : null) ?? computeGeometry(req, clipActive && !cover);
  const plan: BurnPlan = geom.plan;
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  const duration = options?.durationMs ?? (mode === "reveal" ? REVEAL_MS : CONSUME_MS);
  const start = performance.now();
  // Native GPU cover draws its own premultiplied WebGL ignition glow; DOM mix-blend-mode sparks
  // leave pale orbs inside transparent burnt holes on WKWebView.
  const douseMain = cover ? null : strikeSpark(desktopHost, x, y, false);
  const douseTwin = !cover && twin ? strikeSpark(desktopHost, plan.ig1[0] * width, (1 - plan.ig1[1]) * height, true) : null;
  const douse = () => {
    douseMain?.();
    douseTwin?.();
  };
  run = {
    mode, native, cover, gpu: cover ? "pending" : "off", plan, width, height,
    maxPixels: native ? NATIVE_MAX_PIXELS : FIRE_MAX_PIXELS,
    grid: geom.grid, to: geom.to, start, held: 0, duration, cell, douse, last: start,
    clipMs: native ? NATIVE_CLIP_MS : CLIP_MS, clipAt: -Infinity, waitForTarget,
    configured: false, paperOn: false, coverOn: false, coverShot: cover ? options?.cover ?? null : null,
    theme: "", fireDead: false, promise, resolve,
  };
  if (target) target.dataset.burning = "true";
  if (releaseTimer) { window.clearTimeout(releaseTimer); releaseTimer = 0; }
  if (watchdog) window.clearTimeout(watchdog);
  watchdog = window.setTimeout(() => {
    watchdog = 0;
    const current = run;
    if (current) finish(current, endClipFor(current));
  }, duration + (native ? WATCHDOG_MS : MAX_HOLD_MS + WATCHDOG_MS));
  frame(start);
  return promise;
}

function endClipFor(r: Run): string {
  if (r.mode === "consume" || (r.cover && r.gpu !== "on")) return HIDDEN;
  return "none";
}

function finish(r: Run, finalClip: string): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  run = null;
  if (watchdog) {
    window.clearTimeout(watchdog);
    watchdog = 0;
  }
  r.douse();
  setClip(finalClip);
  hideFire();
  if (r.cover) releaseFireCover();
  // Release data-burning slightly after the final flame frame so backdrop-filter re-hydration never stalls the end.
  const releaseTarget = target;
  if (releaseTarget) {
    if (releaseTimer) window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(() => {
      releaseTimer = 0;
      if (!run && releaseTarget.isConnected) delete releaseTarget.dataset.burning;
    }, 90);
  }
  shrinkWebFireLater(() => !run);
  r.resolve();
}

function activateCover(r: Run): void {
  r.gpu = "on";
  if (target) applyGpuCover(target);
}

function updateClip(r: Run, front: number): void {
  if (!r.grid) return;
  const loops = burntOutline(r.grid, front);
  setClip(r.cover || r.mode === "consume" ? coverClip(r.width, r.height, loops) : revealClip(loops));
}

function switchToFallback(r: Run, front: number): void {
  r.gpu = "off";
  if (r.cover) {
    releaseGpuCover(target);
    hideFire();
  }
  if (!r.grid) r.grid = sampleField(r.plan, r.width, r.height, r.cell);
  r.clipAt = r.last;
  updateClip(r, front);
}

function frame(now: number): void {
  raf = 0;
  const r = run;
  if (!r) return;
  const dt = now - r.last;
  r.last = now;
  if (!r.native) {
    if (!litWebFire(r)) {
      r.start += dt;
      r.held += dt;
      raf = requestAnimationFrame(frame);
      return;
    }
    if (!currentFire()) {
      finish(r, endClipFor(r));
      return;
    }
  }
  // Nothing to uncover yet (the stage or its wallpaper is still getting ready): keep smouldering.
  const waiting = (r.waitForTarget && !target) || waits.size > 0;
  if (waiting && r.held < MAX_HOLD_MS && burnFront(BURN_FROM, r.to, (now - r.start) / r.duration) > -0.004) {
    r.start += dt;
    r.held += dt;
  }
  const p = Math.min(1, Math.max(0, (now - r.start) / r.duration));
  const front = burnFront(BURN_FROM, r.to, p);
  if (front > 0.02) r.douse();
  if (p < 1) {
    if (r.cover && r.gpu !== "off") {
      const q = ensureNativeFire(r);
      if (q) {
        const pending = r.gpu === "pending";
        // Keep uPaper=1 for the whole native cover: the canvas owns the sheet even after the DOM
        // curtain turns transparent (uCover=1 samples the snapshot, else flat uPaperCol).
        drawFire(q, r, now, front, p, true);
        if (pending) {
          if (!q.quad.lost() && currentFire()) activateCover(r);
          else switchToFallback(r, front);
        }
      } else if (r.gpu === "pending") {
        if (front > -0.004 || r.fireDead || quadFailed("fire")) switchToFallback(r, front);
      } else {
        switchToFallback(r, front);
      }
    } else {
      const q = r.native ? ensureNativeFire(r) : currentFire();
      if (q) drawFire(q, r, now, front, p, false);
    }
  }
  if (p >= 1) {
    finish(r, endClipFor(r));
    return;
  }
  if (!(r.cover && r.gpu === "on") && r.grid && now - r.clipAt >= r.clipMs) {
    r.clipAt = now;
    updateClip(r, front);
  }
  raf = requestAnimationFrame(frame);
}
