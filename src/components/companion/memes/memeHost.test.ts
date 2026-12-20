import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTraitMemeActive, setTraitMemeActive, triggerTraitMeme } from "./memeTrigger";

const hooks = vi.hoisted(() => {
  const states: unknown[] = [], refs: Array<{ current: unknown }> = [], cleanups: Array<(() => void) | undefined> = [];
  const callbacks: Array<{ fn: unknown; deps: readonly unknown[] | undefined }> = [];
  let effectDeps: Array<readonly unknown[] | undefined> = [], sIdx = 0, rIdx = 0, eIdx = 0, cIdx = 0;
  const resetRender = () => { sIdx = 0; rIdx = 0; eIdx = 0; cIdx = 0; };
  const resetAll = () => {
    for (const c of cleanups) c?.();
    cleanups.length = 0; states.length = 0; refs.length = 0; effectDeps = []; callbacks.length = 0; resetRender();
  };
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
    !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return {
    resetRender, resetAll,
    useId: () => ":r0:",
    useCallback: <T,>(fn: T, deps?: readonly unknown[]): T => {
      const i = cIdx++;
      if (i in callbacks && same(callbacks[i]?.deps, deps)) return callbacks[i]!.fn as T;
      callbacks[i] = { fn, deps };
      return fn;
    },
    useRef: <T,>(init: T): { current: T } => {
      const i = rIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i] as { current: T };
    },
    useState: <T,>(init: T): [T, (v: T | ((prev: T) => T)) => void] => {
      const i = sIdx++;
      if (!(i in states)) states[i] = init;
      return [states[i] as T, (v) => { states[i] = typeof v === "function" ? (v as (p: T) => T)(states[i] as T) : v; }];
    },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const i = eIdx++;
      if (i in effectDeps && same(effectDeps[i], deps)) return;
      cleanups[i]?.();
      effectDeps[i] = deps;
      const res = fn();
      cleanups[i] = typeof res === "function" ? res : undefined;
    },
  };
});

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useId: hooks.useId, useCallback: hooks.useCallback, useEffect: hooks.useEffect, useRef: hooks.useRef, useState: hooks.useState,
}));
vi.mock("react-dom", () => ({ createPortal: (node: unknown) => node }));

import { TraitMemeHost } from "./TraitMemeHost";

function makeAnchor(cx = 720, cy = 450, size = 60) {
  let spot = { cx, cy, size };
  const dataset: Record<string, string | undefined> = {};
  const slot = {
    getBoundingClientRect: () => ({ left: spot.cx - spot.size / 2, top: spot.cy - spot.size / 2, width: spot.size, height: spot.size }),
  };
  const ring = {
    getBoundingClientRect: () => ({ left: spot.cx - spot.size / 2, top: spot.cy - spot.size / 2, width: spot.size, height: spot.size }),
  };
  const el = {
    isConnected: true,
    dataset,
    parentElement: null,
    hasAttribute: () => false,
    closest: () => null,
    querySelector: (sel: string) => (sel === ".trait-slot" ? slot : sel === ".trait-ring" ? ring : null),
    getBoundingClientRect: () => slot.getBoundingClientRect(),
  };
  return {
    ref: { current: el as unknown as HTMLElement },
    dataset,
    move: (nx: number, ny: number) => { spot = { ...spot, cx: nx, cy: ny }; },
  };
}

describe("TraitMemeHost lifecycle — synthetic resize survival & smooth cancel", () => {
  const winListeners = new Map<string, Set<(e: unknown) => void>>();
  let winSize = { w: 1440, h: 900 };
  const emitWin = (type: string, ev: unknown = {}) => { for (const fn of winListeners.get(type) ?? []) fn(ev); };

  beforeEach(() => {
    vi.useFakeTimers();
    hooks.resetAll();
    winListeners.clear();
    winSize = { w: 1440, h: 900 };
    setTraitMemeActive(false);
    vi.stubGlobal("document", { body: {}, documentElement: {} });
    vi.stubGlobal("window", {
      get innerWidth() { return winSize.w; },
      get innerHeight() { return winSize.h; },
      matchMedia: () => ({ matches: false }),
      getComputedStyle: () => ({ display: "flex", visibility: "visible", opacity: "1" }),
      setTimeout: (...a: Parameters<typeof setTimeout>) => globalThis.setTimeout(...a),
      clearTimeout: (...a: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...a),
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        let s = winListeners.get(t);
        if (!s) { s = new Set(); winListeners.set(t, s); }
        s.add(fn);
      },
      removeEventListener: (t: string, fn: (e: unknown) => void) => { winListeners.get(t)?.delete(fn); },
    });
  });

  afterEach(() => {
    hooks.resetAll();
    setTraitMemeActive(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("survives synthetic resize events and smoothly re-anchors on real viewport resize without killing the meme", () => {
    const anchor = makeAnchor(720, 450, 60);
    const render = () => { hooks.resetRender(); return TraitMemeHost({ anchor: anchor.ref, scope: "desktop" }); };
    expect(render()).toBeNull();

    const onDone = vi.fn();
    expect(triggerTraitMeme({ kind: "swarm", prompt: "mega swarm", onDone })).toBe(true);
    const initialTree = render();
    expect(initialTree).not.toBeNull();
    expect(isTraitMemeActive()).toBe(true);
    expect(anchor.dataset.memeActive).toBe("true");

    // Synthetic resize (e.g. ReperesOverlay dock wake or input blur): must NEVER cancel or call onDone.
    emitWin("resize");
    expect(isTraitMemeActive()).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    expect(render()).not.toBeNull();

    // Real viewport resize: recomputes box smoothly without terminating the active run.
    winSize = { w: 1024, h: 700 };
    anchor.move(512, 350);
    emitWin("resize");
    const afterResize = render();
    expect(afterResize).not.toBeNull();
    expect(isTraitMemeActive()).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    expect((afterResize?.props as { style?: Record<string, string> })?.style?.["--tm-ox"]).toBe("512px");

    // Escape plays smooth 180ms cancel exit before teardown and onDone.
    const preventDefault = vi.fn();
    emitWin("keydown", { key: "Escape", defaultPrevented: false, isComposing: false, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    const closingTree = render();
    expect((closingTree?.props as Record<string, unknown>)?.["data-closing"]).toBe("true");
    expect((closingTree?.props as Record<string, unknown>)?.["data-exit-mode"]).toBe("cancel");
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(185);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(isTraitMemeActive()).toBe(false);
    expect(anchor.dataset.memeActive).toBeUndefined();
  });
});
