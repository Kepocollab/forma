/**
 * Keeps the home gallery fast at boot and instant on return/theme-switch.
 *
 * - `queueMount` lets at most one live OpenUI miniature mount per idle turn,
 *   while `claimLeader` ensures each unique `cacheKey` renders at most once.
 * - Completed snapshots are cached as static inert DOM nodes (`frozenCache`),
 *   so live `<Renderer />` fibers unmount immediately after capture and repeats/returns
 *   clone static DOM in < 0.2 ms.
 */
import { isDarkTheme } from "@/components/studio/rgbBackdropPalette";

type Job = () => void;

const heavy: Job[] = [];
const light: Job[] = [];
const waiters: (() => void)[] = [];
let pumping = false;
let quietTimer = 0;
let pausedUntil = 0;
let pausedLock = false;
const QUIET_MS = 60;
const PENDING_CHECK_MS = 48;
const HEAVY_YIELD_MS = 55;
const MAX_FROZEN_CACHE = 36;

/** Temporarily yields background gallery hydration during interactive transitions (chat morph, clicks). */
export function pauseGallery(ms: number): void {
  pausedUntil = Math.max(pausedUntil, performance.now() + ms);
}

/** Holds background gallery hydration for the whole intro choreography until released. */
export function setGalleryPaused(paused: boolean): void {
  pausedLock = paused;
}

/** Next painted frame, yielding cleanly between heavy OpenUI mounts to keep 60fps. */
function afterPaint(next: () => void, yieldMs = 0): void {
  let done = false;
  const go = () => { if (!done) { done = true; next(); } };
  const fire = () => {
    if (pausedLock) {
      window.setTimeout(fire, PENDING_CHECK_MS);
      return;
    }
    const remainingPause = Math.max(0, pausedUntil - performance.now());
    if (remainingPause > 0) {
      window.setTimeout(fire, Math.ceil(remainingPause));
      return;
    }
    if (yieldMs > 0 && typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(go, { timeout: 120 });
      return;
    }
    window.setTimeout(go, yieldMs);
  };
  let framed = false;
  window.requestAnimationFrame(() => {
    framed = true;
    fire();
  });
  window.setTimeout(() => {
    if (!framed) {
      framed = true;
      fire();
    }
  }, yieldMs + 140);
}

function flushWaitersIfIdle(): void {
  if (pumping || heavy.length > 0 || light.length > 0 || activeLeaders.size > 0) return;
  globalThis.clearTimeout(quietTimer);
  quietTimer = Number(globalThis.setTimeout(() => {
    if (!pumping && heavy.length === 0 && light.length === 0 && activeLeaders.size === 0) {
      for (const resolve of waiters.splice(0)) resolve();
    }
  }, QUIET_MS));
}

function pump(): void {
  if (heavy.length === 0 && light.length === 0) { pumping = false; flushWaitersIfIdle(); return; }
  if (pausedLock || pausedUntil - performance.now() > 4) {
    afterPaint(pump, heavy.length > 0 ? HEAVY_YIELD_MS : 0);
    return;
  }
  const ranHeavy = heavy.length > 0;
  if (ranHeavy) heavy.shift()?.();
  else light.shift()?.();
  if (heavy.length > 0 || light.length > 0) { afterPaint(pump, ranHeavy ? HEAVY_YIELD_MS : 0); return; }
  pumping = false;
  flushWaitersIfIdle();
}

function enqueue(list: Job[], job: Job): () => void {
  let live = true;
  const run = () => { if (live) job(); };
  list.push(run);
  window.clearTimeout(quietTimer);
  if (!pumping) { pumping = true; afterPaint(pump, heavy.length > 0 ? HEAVY_YIELD_MS : 0); }
  return () => {
    live = false;
    const i = list.indexOf(run);
    if (i >= 0) list.splice(i, 1);
    if (heavy.length === 0 && light.length === 0) flushWaitersIfIdle();
  };
}

/** A live OpenUI miniature: one per turn. */
export const queueMount = (job: Job): (() => void) => enqueue(heavy, job);
/** A cheap DOM clone: strictly one per animation frame. */
export const queueClone = (job: Job): (() => void) => enqueue(light, job);

/** Resolves once queued miniatures and active lazy captures finish, or on timeout. */
export function galleryReady(timeout = 2800): Promise<void> {
  if (!pumping && waiters.length === 0 && heavy.length === 0 && activeLeaders.size === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const idx = waiters.indexOf(done);
      if (idx >= 0) waiters.splice(idx, 1);
      resolve();
    };
    waiters.push(done);
    timer = window.setTimeout(done, timeout);
  });
}

/** Two painted frames, then `extra` ms. Skips long waits in Dark mode (no gallery). */
export function calmAfter(extra?: number): Promise<void> {
  const waitMs = extra ?? (isDarkTheme() ? 40 : 180);
  return new Promise<void>((resolve) => {
    let settled = false;
    let delayTimer = 0;
    let fallbackTimer = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(delayTimer);
      window.clearTimeout(fallbackTimer);
      resolve();
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => { delayTimer = window.setTimeout(done, waitMs); }));
    fallbackTimer = window.setTimeout(done, waitMs + 350);
  });
}

export function galleryCalm(): Promise<void> {
  return galleryReady().then(() => calmAfter());
}

type Listener = (stage: Element | null) => void;
const frozenCache = new Map<string, Element>();
const activeLeaders = new Set<string>();
const listeners = new Map<string, Set<Listener>>();

export function getFrozenThumb(key: string): Element | null {
  const hit = frozenCache.get(key) ?? null;
  if (hit) {
    frozenCache.delete(key);
    frozenCache.set(key, hit);
  }
  return hit;
}

export function claimThumbLeader(key: string): (() => void) | null {
  if (frozenCache.has(key) || activeLeaders.has(key)) return null;
  activeLeaders.add(key);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (!activeLeaders.delete(key)) return;
    if (!frozenCache.has(key)) {
      for (const listener of [...(listeners.get(key) ?? [])]) listener(null);
    }
    flushWaitersIfIdle();
  };
}

/** Stores a static frozen snapshot of a rendered OpenUI stage and notifies mirror tiles. */
export function publishThumb(key: string, stage: Element | null): void {
  activeLeaders.delete(key);
  if (stage) {
    const frozen = stage.cloneNode(true) as Element;
    frozenCache.delete(key);
    frozenCache.set(key, frozen);
    if (frozenCache.size > MAX_FROZEN_CACHE) {
      const oldest = frozenCache.keys().next().value;
      if (oldest !== undefined) frozenCache.delete(oldest);
    }
    for (const listener of listeners.get(key) ?? []) listener(frozen);
  }
  flushWaitersIfIdle();
}

export function watchThumb(key: string, listener: Listener): () => void {
  const set = listeners.get(key) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(key, set);
  const hit = getFrozenThumb(key);
  if (hit) listener(hit);
  return () => { set.delete(listener); if (set.size === 0) listeners.delete(key); };
}
