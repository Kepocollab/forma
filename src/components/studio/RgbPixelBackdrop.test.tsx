import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  canvas: null as unknown,
  effects: [] as Array<() => void | (() => void)>,
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: () => ({ current: env.canvas }),
  useEffect: (fn: () => void | (() => void)) => {
    env.effects.push(fn);
  },
}));

import { RgbPixelBackdrop } from "./RgbPixelBackdrop";

const makeCtx = () => ({
  clearRect: () => {},
  drawImage: () => {},
  fillRect: () => {},
  rect: () => {},
  beginPath: () => {},
  fill: () => {},
  arc: () => {},
  roundRect: () => {},
  setTransform: () => {},
  fillStyle: "",
});

afterEach(() => {
  env.effects.length = 0;
  env.canvas = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RgbPixelBackdrop idle rAF budget", () => {
  it("halts requestAnimationFrame after initial settle and wakes on pointermove", () => {
    let now = 0;
    const rafQueue = new Map<number, FrameRequestCallback>();
    const listeners = new Map<string, Set<(e: unknown) => void>>();
    let nextId = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const addListener = (type: string, fn: (e: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    };
    const removeListener = (type: string, fn: (e: unknown) => void) => listeners.get(type)?.delete(fn);

    const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => makeCtx() });
    env.canvas = fakeCanvas();
    const fakeWindow = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      matchMedia: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        const id = nextId++;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id: number) => rafQueue.delete(id),
      addEventListener: addListener,
      removeEventListener: removeListener,
    };

    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", {
      hidden: false,
      documentElement: { getAttribute: () => "dark", classList: { contains: () => true } },
      createElement: () => fakeCanvas(),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal("MutationObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));

    RgbPixelBackdrop({ active: false });
    expect(env.effects.length).toBe(1);
    const cleanup = env.effects[0]!();
    expect(rafQueue.size).toBe(1);

    const stepFrames = (durationMs: number, stepMs = 50) => {
      const target = now + durationMs;
      while (now < target && rafQueue.size > 0) {
        now += stepMs;
        const batch = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of batch) cb(now);
      }
    };

    stepFrames(1600);
    expect(rafQueue.size).toBe(0);

    for (const fn of listeners.get("pointermove") ?? []) fn({ clientX: 120, clientY: 160 });
    expect(rafQueue.size).toBe(1);

    stepFrames(1600);
    expect(rafQueue.size).toBe(0);
    if (typeof cleanup === "function") cleanup();
  });
});
