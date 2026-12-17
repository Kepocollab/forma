/**
 * Plays a burn between Forma and the desktop. One fire canvas floats above
 * both screens; the desktop stage is clipped to the burnt hole (reveal) or to
 * the paper still standing (consume), traced from the same field the shader
 * draws, so the real desktop is already there when the fire uncovers it.
 * Lives outside React: the click lights the spark before the stage mounts.
 */
import { VERTEX_SRC } from "./shaderSource";
import { FIRE_FRAGMENT } from "./fireSource";
import { BURN_FROM, BURN_TAIL, burnFront, igniteGlow, planBurn, type BurnPlan } from "./burnPlan";
import { sampleField, sampleFieldMax, type FieldGrid } from "./burnField";
import { burntOutline } from "./burnClip";
import { strikeSpark, warmSparkNodes } from "./burnSpark";
import { quadReady, takeQuad, warmQuad, type PooledQuad, type QuadSpec } from "./glPool";

export type BurnMode = "reveal" | "consume";

export interface IgniteBurnOptions {
  twin?: boolean;
  waitForTarget?: boolean;
  durationMs?: number;
}

export const REVEAL_MS = 2200;
export const CONSUME_MS = 1500;

const FIRE: QuadSpec = { vertex: VERTEX_SRC, fragment: FIRE_FRAGMENT, extensions: ["OES_standard_derivatives"] };
const MAX_PIXELS = 260_000;
const CELL = 22;
const CLIP_MS = 33;
const FADE_TAIL = 0.1;
const HIDDEN = "inset(0 0 100% 0)";
const MAX_HOLD_MS = 1500;

interface Run {
  mode: BurnMode;
  plan: BurnPlan;
  grid: FieldGrid | null;
  to: number;
  start: number;
  duration: number;
  width: number;
  height: number;
  /** Puts out the compositor spark once the fire has caught. */
  douse: () => void;
  /** Last frame time, to hold the smoulder while the desktop is still mounting. */
  last: number;
  held: number;
  clipAt: number;
  waitForTarget: boolean;
  promise: Promise<void>;
  resolve: () => void;
}

let fire: PooledQuad | null = null;
let run: Run | null = null;
let target: HTMLElement | null = null;
let clip = "none";
let raf = 0;
let host: HTMLElement | null = null;
const waits = new Set<Promise<unknown>>();

const stillMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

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

let parkTimer = 0;

/** Compile the fire program ahead of the click (idle, hover, focus) and park the fire canvas. */
export function warmBurn(): void {
  if (!fire || fire.quad.lost()) warmQuad("fire", FIRE);
  warmSparkNodes(desktopHost);
  if ((fire && !fire.quad.lost()) || parkTimer) return;
  const park = () => {
    parkTimer = 0;
    if (fire && !fire.quad.lost()) return;
    if (quadReady("fire")) fireCanvas();
    else parkTimer = window.setTimeout(park, 60);
  };
  park();
}

export function burning(): BurnMode | null {
  return run?.mode ?? null;
}

/** The element the burn uncovers or eats; gets its clip at once, before paint. */
export function attachBurnTarget(el: HTMLElement | null): void {
  if (target && target !== el) delete target.dataset.burning;
  target = el;
  if (el) {
    el.style.clipPath = run ? clip : "none";
    if (run) el.dataset.burning = "true";
  }
}

/** Keeps the spark smouldering (the hole closed) until `ready` settles. */
export function deferBurn(ready: Promise<unknown>): void {
  waits.add(ready);
  void ready.finally(() => waits.delete(ready));
}

function setClip(next: string): void {
  clip = next;
  if (target && target.style.clipPath !== next) target.style.clipPath = next;
}

function fireCanvas(): PooledQuad | null {
  if (fire && !fire.quad.lost()) return fire;
  const next = takeQuad("fire", FIRE);
  if (!next) return null;
  fire?.canvas.remove();
  fire = next;
  const c = fire.canvas;
  c.setAttribute("aria-hidden", "true");
  c.dataset.testid = "desktop-burn";
  Object.assign(c.style, {
    position: "fixed", inset: "0", width: "100%", height: "100%", zIndex: "70", display: "none", cursor: "default", pointerEvents: "none",
  });
  desktopHost().appendChild(c);
  return fire;
}

export function igniteBurn(mode: BurnMode, x: number, y: number, options?: IgniteBurnOptions): Promise<void> {
  if (run) return run.promise;
  if (stillMotion()) {
    setClip(mode === "reveal" ? "none" : HIDDEN);
    return Promise.resolve();
  }
  warmBurn();
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const twin = options?.twin === true;
  const waitForTarget = options?.waitForTarget !== false;
  const plan = planBurn(x, y, width, height, undefined, { twin });
  const clipActive = waitForTarget || target !== null;
  const grid = clipActive ? sampleField(plan, width, height, CELL) : null;
  const to = (grid ? grid.max : sampleFieldMax(plan, width, height)) + BURN_TAIL;
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  const duration = options?.durationMs ?? (mode === "reveal" ? REVEAL_MS : CONSUME_MS);
  const start = performance.now();
  const douseMain = strikeSpark(desktopHost, x, y, false);
  const douseTwin = twin
    ? strikeSpark(desktopHost, plan.ig1[0] * width, (1 - plan.ig1[1]) * height, true)
    : null;
  const douse = () => {
    douseMain();
    douseTwin?.();
  };
  run = {
    mode,
    plan,
    grid,
    to,
    start,
    duration,
    width,
    height,
    douse,
    last: start,
    held: 0,
    clipAt: -Infinity,
    waitForTarget,
    promise,
    resolve,
  };
  if (target) target.dataset.burning = "true";
  frame(start);
  return promise;
}

function finish(r: Run, finalClip: string): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  run = null;
  r.douse();
  setClip(finalClip);
  if (fire) fire.canvas.style.display = "none";
  // Release data-burning slightly after the final flame frame so backdrop-filter re-hydration never stalls the end.
  const releaseTarget = target;
  if (releaseTarget) {
    window.setTimeout(() => {
      if (!run && releaseTarget.isConnected) delete releaseTarget.dataset.burning;
    }, 90);
  }
  // Free the big buffer later: resizing a GL canvas now would stall this frame.
  window.setTimeout(() => {
    if (!run && fire) {
      fire.canvas.width = 1;
      fire.canvas.height = 1;
    }
  }, 2000);
  r.resolve();
}

/** Lights the canvas once its program is compiled; returns false while still waiting. */
function lit(r: Run): boolean {
  if (fire && !fire.quad.lost() && fire.canvas.style.display === "block") return true;
  if ((!fire || fire.quad.lost()) && !quadReady("fire") && r.held < MAX_HOLD_MS) return false;
  const gl = fireCanvas();
  if (!gl) return true;
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (r.width * r.height)));
  gl.canvas.width = Math.round(r.width * scale);
  gl.canvas.height = Math.round(r.height * scale);
  gl.canvas.style.display = "block";
  return true;
}

function frame(now: number): void {
  raf = 0;
  const r = run;
  if (!r) return;
  const endClip = r.mode === "reveal" ? "none" : HIDDEN;
  const dt = now - r.last;
  r.last = now;
  if (!lit(r)) {
    r.start += dt;
    r.held += dt;
    raf = requestAnimationFrame(frame);
    return;
  }
  if (!fire || fire.quad.lost()) {
    finish(r, endClip);
    return;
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
  const q = fire.quad;
  const { width: cw, height: ch } = fire.canvas;
  q.set("uRes", [cw, ch]);
  q.set("uScale", cw / r.width);
  q.set("uTime", (now - r.start + r.held) / 1000 + r.plan.seed);
  q.set("uBurn", front);
  q.set("uIgnite", igniteGlow(p));
  q.set("uLift", document.documentElement.dataset.theme === "dark" ? 0 : 1);
  q.set("uFade", Math.min(1, (1 - p) / FADE_TAIL));
  q.set("uIg0", r.plan.ig0);
  q.set("uIg1", r.plan.ig1);
  q.set("uIg2", r.plan.ig2);
  q.set("uIgDelay", r.plan.delays);
  q.set("uSeed", r.plan.seed);
  q.draw(cw, ch);
  if (p >= 1) {
    finish(r, endClip);
    return;
  }
  if (r.grid && now - r.clipAt >= CLIP_MS) {
    r.clipAt = now;
    const loops = burntOutline(r.grid, front);
    if (r.mode === "reveal") setClip(loops ? `path(evenodd, "${loops}")` : HIDDEN);
    else setClip(`path(evenodd, "M-40 -40H${r.width + 40}V${r.height + 40}H-40Z${loops}")`);
  }
  raf = requestAnimationFrame(frame);
}
