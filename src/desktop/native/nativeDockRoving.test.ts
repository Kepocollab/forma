import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNativeRovingController } from "./nativeDockRoving";

interface FakeItem {
  x: number;
  y: number;
  focusVisible: boolean;
  reads: number;
  readonly offsetLeft: number;
  readonly offsetTop: number;
  closest: (sel: string) => FakeItem | null;
  matches: (sel: string) => boolean;
}

function makeItem(x: number, y: number): FakeItem {
  const item: FakeItem = {
    x,
    y,
    focusVisible: false,
    reads: 0,
    get offsetLeft() { this.reads += 1; return this.x; },
    get offsetTop() { this.reads += 1; return this.y; },
    closest(sel: string) { return sel === ".ns-item" ? item : null; },
    matches(sel: string) { return sel === ":focus-visible" ? item.focusVisible : false; },
  };
  return item;
}

function makeHost(items: FakeItem[]) {
  const set = new Set(items);
  return {
    querySelectorAll: (sel: string) => (sel === ".ns-item" ? items : []),
    querySelector: (sel: string) => (sel === ".ns-item:focus-visible" ? items.find((i) => i.focusVisible) ?? null : null),
    contains: (node: unknown) => set.has(node as FakeItem),
  } as unknown as HTMLElement;
}

describe("createNativeRovingController — zero frame-0 layout flush & double-rAF first-entry snap", () => {
  let rafSeq = 0;
  let reduced = false;
  const rafs = new Map<number, () => void>();
  let resizeCallbacks: Array<() => void> = [];
  const win = new EventTarget();

  const flushFrame = () => {
    const batch = [...rafs.entries()];
    rafs.clear();
    for (const [, cb] of batch) cb();
  };

  beforeEach(() => {
    rafSeq = 0;
    reduced = false;
    rafs.clear();
    resizeCallbacks = [];
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      const id = ++rafSeq;
      rafs.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { rafs.delete(id); });
    vi.stubGlobal("window", Object.assign(win, {
      matchMedia: () => ({ matches: reduced }),
    }));
    vi.stubGlobal("ResizeObserver", class FakeResizeObserver {
      private cb: () => void;
      constructor(cb: () => void) { this.cb = cb; }
      observe() { resizeCallbacks.push(this.cb); }
      disconnect() { resizeCallbacks = resizeCallbacks.filter((c) => c !== this.cb); }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defers initial offsetLeft/offsetTop measurement to rAF (0 sync reads on mount) and caches reads", () => {
    const a = makeItem(0, 0);
    const b = makeItem(0, 36);
    const host = makeHost([a, b]);
    const pill = { style: { opacity: "0", transition: "", transform: "" } } as unknown as HTMLElement;
    const ctrl = createNativeRovingController(() => host, () => pill);

    const cleanup = ctrl.mount();
    // Frame 0 mount MUST perform 0 synchronous offsetLeft/offsetTop reads.
    expect(a.reads).toBe(0);
    expect(b.reads).toBe(0);
    expect(rafs.size).toBe(1);

    // Frame 1 rAF populates cache once.
    flushFrame();
    expect(a.reads).toBe(2);
    expect(b.reads).toBe(2);
    expect(rafs.size).toBe(0);

    // Hovering cached items triggers zero layout reads and snaps through frame paint before re-enabling glide.
    ctrl.onPointerMove({ pointerType: "mouse", target: b as unknown as EventTarget });
    expect(a.reads).toBe(2);
    expect(b.reads).toBe(2);
    expect(pill.style.transform).toBe("translate3d(0px, 36px, 0)");
    expect(pill.style.opacity).toBe("1");
    expect(pill.style.transition).toBe("none");

    // Outer rAF (same frame, pre-paint) MUST keep transition: "none" intact until after paint.
    flushFrame();
    expect(pill.style.transition).toBe("none");
    expect(rafs.size).toBe(1);

    // Inner rAF (next frame, post-paint) re-enables CSS glide.
    flushFrame();
    expect(pill.style.transition).toBe("");
    expect(rafs.size).toBe(0);

    // Subsequent hover glides smoothly with 0 layout reads.
    ctrl.onPointerMove({ pointerType: "mouse", target: a as unknown as EventTarget });
    expect(a.reads).toBe(2);
    expect(pill.style.transition).toBe("");
    expect(pill.style.transform).toBe("translate3d(0px, 0px, 0)");

    cleanup?.();
  });

  it("cancels redundant initial measureRaf on pre-rAF pointer entry and preserves snap across no-op ResizeObserver", () => {
    const a = makeItem(0, 0);
    const b = makeItem(0, 108);
    const host = makeHost([a, b]);
    const pill = { style: { opacity: "0", transition: "", transform: "" } } as unknown as HTMLElement;
    const ctrl = createNativeRovingController(() => host, () => pill);

    const cleanup = ctrl.mount();
    expect(rafs.size).toBe(1); // initial measureRaf

    // Pointer arrives BEFORE frame 1 rAF fires: boxFor() measures synchronously and cancels initial measureRaf.
    ctrl.onPointerMove({ pointerType: "mouse", target: b as unknown as EventTarget });
    expect(b.reads).toBe(2);
    expect(pill.style.transform).toBe("translate3d(0px, 108px, 0)");
    expect(pill.style.transition).toBe("none");
    expect(rafs.size).toBe(1); // only transitionRaf remains; initial measureRaf was cancelled

    // ResizeObserver fires before paint with unchanged item positions -> must NOT clobber transition: "none".
    for (const cb of resizeCallbacks) cb();
    expect(rafs.size).toBe(2);
    flushFrame();
    expect(b.reads).toBe(4);
    expect(pill.style.transition).toBe("none");

    // Frame 2 restores transition cleanly.
    flushFrame();
    expect(pill.style.transition).toBe("");

    // When layout actually shifts active item, ResizeObserver repositions the pill.
    b.y = 144;
    for (const cb of resizeCallbacks) cb();
    flushFrame();
    expect(pill.style.transform).toBe("translate3d(0px, 144px, 0)");

    // Cleanup cancels any pending inner/outer rAFs cleanly.
    ctrl.onPointerLeave();
    expect(pill.style.opacity).toBe("0");
    ctrl.onPointerMove({ pointerType: "mouse", target: a as unknown as EventTarget });
    expect(rafs.size).toBe(1);
    cleanup?.();
    expect(rafs.size).toBe(0);
    expect(resizeCallbacks.length).toBe(0);
  });

  it("ignores touch pointers and skips transition-disable rAF under prefers-reduced-motion", () => {
    reduced = true;
    const a = makeItem(0, 0);
    const host = makeHost([a]);
    const pill = { style: { opacity: "0", transition: "", transform: "" } } as unknown as HTMLElement;
    const ctrl = createNativeRovingController(() => host, () => pill);

    const cleanup = ctrl.mount();
    flushFrame();
    ctrl.onPointerMove({ pointerType: "touch", target: a as unknown as EventTarget });
    expect(pill.style.opacity).toBe("0");

    ctrl.onPointerMove({ pointerType: "mouse", target: a as unknown as EventTarget });
    expect(pill.style.opacity).toBe("1");
    expect(pill.style.transition).toBe("");
    expect(rafs.size).toBe(0);
    cleanup?.();
  });

  it("handles keyboard :focus-visible entry, pointer-leave fallback to focused item, and null host safely", () => {
    expect(createNativeRovingController(() => null, () => null).mount()).toBeUndefined();

    const a = makeItem(0, 0);
    const b = makeItem(0, 36);
    const host = makeHost([a, b]);
    const pill = { style: { opacity: "0", transition: "", transform: "" } } as unknown as HTMLElement;
    const ctrl = createNativeRovingController(() => host, () => pill);
    const cleanup = ctrl.mount();

    // Pre-rAF keyboard focus-visible on b snaps without transition and cancels initial measureRaf.
    b.focusVisible = true;
    ctrl.onFocusCapture({ target: b as unknown as EventTarget, currentTarget: host as unknown as EventTarget });
    expect(pill.style.transform).toBe("translate3d(0px, 36px, 0)");
    expect(pill.style.transition).toBe("none");
    expect(rafs.size).toBe(1);

    // Pointer leaving while b is already active & focused preserves snap without resetting transition.
    ctrl.onPointerLeave();
    expect(pill.style.opacity).toBe("1");
    expect(pill.style.transition).toBe("none");

    // Blurring b outside host hides pill and cancels pending snap rAF.
    b.focusVisible = false;
    ctrl.onBlurCapture({ target: b as unknown as EventTarget, currentTarget: host as unknown as EventTarget, relatedTarget: null });
    expect(pill.style.opacity).toBe("0");
    expect(rafs.size).toBe(0);
    cleanup?.();
  });
});
