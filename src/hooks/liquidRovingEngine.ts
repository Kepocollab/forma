/* 120 Hz imperative liquid-drop physics for RovingPill: cursor-entry bloom, velocity stretch, directional exit. */
import type { RovingRect } from "./useRovingHighlight";

export interface LiquidPoint { readonly x: number; readonly y: number; }

export interface LiquidRovingController {
  enter: (pill: HTMLElement, target: RovingRect, entryPoint?: LiquidPoint | null, reduced?: boolean) => void;
  move: (pill: HTMLElement, target: RovingRect, reduced?: boolean) => void;
  leave: (pill: HTMLElement, exitPoint?: LiquidPoint | null, reduced?: boolean) => void;
  cancel: () => void;
  readonly isInside: () => boolean;
}

const FLUIDITY_K = 16;
const STRETCH_FACTOR = 0.55;
const MIN_PILL_PX = 8;
const SIZE_EPS = 0.5;

export function createLiquidRovingEngine(): LiquidRovingController {
  let activePill: HTMLElement | null = null;
  let sizedPill: HTMLElement | null = null;
  let inside = false;
  let raf = 0;
  let lastTs = 0;
  const base = { w: 0, h: 0 };
  const cur = { x: 0, y: 0, w: 0, h: 0, op: 0 };
  const tgt = { x: 0, y: 0, w: 0, h: 0, op: 0 };
  const vel = { x: 0, y: 0 };

  // Fix layout box outside rAF ticks so continuous frames touch compositor-only properties.
  const ensureBaseSize = (pill: HTMLElement, width: number, height: number): boolean => {
    const nextW = Math.max(MIN_PILL_PX, width);
    const nextH = Math.max(MIN_PILL_PX, height);
    const fresh = sizedPill !== pill;
    const resized = Math.abs(nextW - base.w) > SIZE_EPS || Math.abs(nextH - base.h) > SIZE_EPS;
    if (!fresh && !resized) return false;
    if (fresh) {
      pill.style.transition = "none";
      pill.style.transformOrigin = "0 0";
      sizedPill = pill;
    }
    base.w = nextW;
    base.h = nextH;
    pill.style.width = `${nextW.toFixed(2)}px`;
    pill.style.height = `${nextH.toFixed(2)}px`;
    return true;
  };

  const paint = (pill: HTMLElement) => {
    const speedY = Math.min(1, Math.abs(vel.y) / 900);
    const speedX = Math.min(1, Math.abs(vel.x) / 900);
    const stretchY = 1 + speedY * 0.24 * STRETCH_FACTOR - speedX * 0.06 * STRETCH_FACTOR;
    const stretchX = 1 + speedX * 0.14 * STRETCH_FACTOR - speedY * 0.07 * STRETCH_FACTOR;
    const renderW = Math.max(MIN_PILL_PX, cur.w) * stretchX;
    const renderH = Math.max(MIN_PILL_PX, cur.h) * stretchY;
    const sx = renderW / Math.max(MIN_PILL_PX, base.w);
    const sy = renderH / Math.max(MIN_PILL_PX, base.h);
    const tx = cur.x + (cur.w - renderW) / 2;
    const ty = cur.y + (cur.h - renderH) / 2;
    pill.style.opacity = cur.op.toFixed(3);
    pill.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scaleX(${sx.toFixed(4)}) scaleY(${sy.toFixed(4)})`;
  };

  const stop = () => {
    if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
    raf = 0;
    lastTs = 0;
  };

  const tick = (ts: number) => {
    if (!activePill || !activePill.isConnected) { stop(); return; }
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    const alpha = 1 - Math.exp(-FLUIDITY_K * dt);
    const alphaOp = 1 - Math.exp(-(FLUIDITY_K * 1.15) * dt);

    const prevX = cur.x;
    const prevY = cur.y;
    cur.x += (tgt.x - cur.x) * alpha;
    cur.y += (tgt.y - cur.y) * alpha;
    cur.w += (tgt.w - cur.w) * alpha;
    cur.h += (tgt.h - cur.h) * alpha;
    cur.op += (tgt.op - cur.op) * alphaOp;
    vel.x = (cur.x - prevX) / Math.max(0.004, dt);
    vel.y = (cur.y - prevY) / Math.max(0.004, dt);

    paint(activePill);

    const settled =
      Math.abs(tgt.x - cur.x) < 0.2 &&
      Math.abs(tgt.y - cur.y) < 0.2 &&
      Math.abs(tgt.w - cur.w) < 0.2 &&
      Math.abs(tgt.h - cur.h) < 0.2 &&
      Math.abs(tgt.op - cur.op) < 0.008;

    if (!settled) {
      raf = requestAnimationFrame(tick);
    } else {
      cur.x = tgt.x; cur.y = tgt.y; cur.w = tgt.w; cur.h = tgt.h; cur.op = tgt.op;
      vel.x = 0; vel.y = 0;
      paint(activePill);
      stop();
    }
  };

  const start = (pill: HTMLElement) => {
    activePill = pill;
    if (typeof requestAnimationFrame !== "function") {
      cur.x = tgt.x; cur.y = tgt.y; cur.w = tgt.w; cur.h = tgt.h; cur.op = tgt.op;
      vel.x = 0; vel.y = 0;
      paint(pill);
      return;
    }
    if (!raf) { lastTs = 0; raf = requestAnimationFrame(tick); }
  };

  const enter = (pill: HTMLElement, target: RovingRect, entryPoint?: LiquidPoint | null, reduced = false) => {
    inside = true;
    activePill = pill;
    ensureBaseSize(pill, target.w, target.h);
    if (reduced) {
      stop();
      Object.assign(cur, target, { op: 1 });
      Object.assign(tgt, target, { op: 1 });
      vel.x = 0; vel.y = 0;
      paint(pill);
      return;
    }
    const seedW = entryPoint ? Math.min(target.w * 0.42, 92) : target.w * 0.72;
    const seedH = entryPoint ? target.h * 0.56 : target.h * 0.72;
    cur.x = entryPoint ? entryPoint.x - seedW / 2 : target.x + (target.w - seedW) / 2;
    cur.y = entryPoint ? entryPoint.y - seedH / 2 : target.y + (target.h - seedH) / 2;
    cur.w = seedW;
    cur.h = seedH;
    cur.op = 0;
    Object.assign(tgt, target, { op: 1 });
    vel.x = 0; vel.y = 0;
    paint(pill);
    start(pill);
  };

  const move = (pill: HTMLElement, target: RovingRect, reduced = false) => {
    inside = true;
    activePill = pill;
    Object.assign(tgt, target, { op: 1 });
    const resized = ensureBaseSize(pill, target.w, target.h);
    if (reduced) {
      stop();
      Object.assign(cur, target, { op: 1 });
      vel.x = 0; vel.y = 0;
      paint(pill);
      return;
    }
    if (resized) paint(pill);
    start(pill);
  };

  const leave = (pill: HTMLElement, exitPoint?: LiquidPoint | null, reduced = false) => {
    inside = false;
    activePill = pill;
    if (sizedPill !== pill) ensureBaseSize(pill, cur.w, cur.h);
    if (reduced) {
      stop();
      cur.op = 0; tgt.op = 0; vel.x = 0; vel.y = 0;
      paint(pill);
      return;
    }
    const shrinkW = cur.w * 0.72;
    const shrinkH = cur.h * 0.72;
    const dx = exitPoint ? (exitPoint.x - (cur.x + cur.w / 2)) * 0.18 : 0;
    const dy = exitPoint ? (exitPoint.y - (cur.y + cur.h / 2)) * 0.22 : 0;
    tgt.x = cur.x + dx + (cur.w - shrinkW) / 2;
    tgt.y = cur.y + dy + (cur.h - shrinkH) / 2;
    tgt.w = shrinkW;
    tgt.h = shrinkH;
    tgt.op = 0;
    start(pill);
  };

  return { enter, move, leave, cancel: stop, isInside: () => inside };
}
