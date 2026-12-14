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
const QUIET_MS = 60;
const LIGHT_BUDGET_MS = 6;
const MAX_FROZEN_CACHE = 24;

/** Two painted frames, or 120 ms when the tab is hidden and frames stop. */
function afterPaint(next: () => void): void {
  let done = false;
  const go = () => { if (!done) { done = true; window.setTimeout(next, 0); } };
  window.requestAnimationFrame(() => window.requestAnimationFrame(go));
  window.setTimeout(go, 120);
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
  const job = heavy.shift();
  if (job) job();
  else {
    const start = performance.now();
    while (light.length > 0 && performance.now() - start < LIGHT_BUDGET_MS) light.shift()?.();
  }
  if (heavy.length > 0 || light.length > 0) { afterPaint(pump); return; }
  pumping = false;
  flushWaitersIfIdle();
}

function enqueue(list: Job[], job: Job): () => void {
  let live = true;
  const run = () => { if (live) job(); };
  list.push(run);
  window.clearTimeout(quietTimer);
  if (!pumping) { pumping = true; afterPaint(pump); }
  return () => {
    live = false;
    const i = list.indexOf(run);
    if (i >= 0) list.splice(i, 1);
    if (heavy.length === 0 && light.length === 0) flushWaitersIfIdle();
  };
}

/** A live OpenUI miniature: one per turn. */
export const queueMount = (job: Job): (() => void) => enqueue(heavy, job);
/** A cheap DOM clone: several per turn within a 5 ms budget. */
export const queueClone = (job: Job): (() => void) => enqueue(light, job);

/** Resolves once queued miniatures and active lazy captures finish, or on timeout. */
export function galleryReady(timeout = 2800): Promise<void> {
  if (!pumping && waiters.length === 0 && heavy.length === 0 && activeLeaders.size === 0) return Promise.resolve();
  return new Promise((resolve) => {
    waiters.push(resolve);
    window.setTimeout(resolve, timeout);
  });
}

/** Two painted frames, then `extra` ms. Skips long waits in Dark mode (no gallery). */
export function calmAfter(extra?: number): Promise<void> {
  const waitMs = extra ?? (isDarkTheme() ? 40 : 180);
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => { window.setTimeout(resolve, waitMs); }));
    window.setTimeout(resolve, waitMs + 350);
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
