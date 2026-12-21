import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SPRING_DEFAULTS, type SpringSet } from "./traitPhysics";
import type { TraitMode } from "./traitRig";
import { TraitSendActor } from "./traitSendActor";

class MockDOMRect {
  readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
  constructor(readonly x = 0, readonly y = 0, readonly width = 0, readonly height = 0) {
    this.left = x; this.top = y; this.right = x + width; this.bottom = y + height;
  }
  toJSON(): Record<string, number> { return { x: this.x, y: this.y, width: this.width, height: this.height }; }
}

interface BoxRef { x: number; y: number; w: number; h: number }
interface MockEl {
  dataset: Record<string, string | undefined>;
  style: Record<string, string>;
  isConnected: boolean;
  classList: {
    add: (...c: string[]) => void; remove: (...c: string[]) => void;
    contains: (c: string) => boolean; toggle: (c: string, force?: boolean) => boolean;
  };
  setAttribute: (k: string, v: string) => void;
  removeAttribute: (k: string) => void;
  toggleAttribute: (k: string, force?: boolean) => boolean;
  getAttribute: (k: string) => string | null;
  getBoundingClientRect: () => DOMRect;
  addEventListener: (t: string, fn: () => void) => void;
  removeEventListener: (t: string, fn: () => void) => void;
  closest: (sel: string) => MockEl | null;
  querySelector: (sel: string) => MockEl | null;
  querySelectorAll: (sel: string) => MockEl[];
}

function makeEl(box: BoxRef, lookup?: (sel: string) => MockEl | null, closest?: (sel: string) => MockEl | null): MockEl {
  const classes = new Set<string>(), attrs = new Map<string, string>();
  return {
    dataset: {}, style: {}, isConnected: true,
    classList: {
      add: (...c) => { for (const name of c) classes.add(name); },
      remove: (...c) => { for (const name of c) classes.delete(name); },
      contains: (c) => classes.has(c),
      toggle: (c, force) => { const on = force ?? !classes.has(c); if (on) classes.add(c); else classes.delete(c); return on; },
    },
    setAttribute: (k, v) => { attrs.set(k, v); },
    removeAttribute: (k) => { attrs.delete(k); },
    toggleAttribute: (k, force) => { const on = force ?? !attrs.has(k); if (on) attrs.set(k, ""); else attrs.delete(k); return on; },
    getAttribute: (k) => attrs.get(k) ?? null,
    getBoundingClientRect: () => new MockDOMRect(box.x, box.y, box.w, box.h) as unknown as DOMRect,
    addEventListener: () => {}, removeEventListener: () => {},
    closest: (sel) => closest?.(sel) ?? null, querySelector: (sel) => lookup?.(sel) ?? null, querySelectorAll: () => [],
  };
}

interface FakeEnv {
  slot: MockEl; stage: MockEl; traitStage: MockEl; slotBox: BoxRef;
  emitResize: () => void; runFrame: (dtMs?: number) => void; flushMs: (ms: number) => Promise<void>; restore: () => void;
}

const KEYS = ["window", "document", "DOMRect", "getComputedStyle", "performance"] as const;
const PARTS = [".trait-body", ".trait-stage", ".trait-root-layer", ".trait-props-layer", ".trait-face-layer", ".trait-eyes-layer", ".p-arcs", ".trait-ground"] as const;

function installEnv(slotBox: BoxRef): FakeEnv {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const key of KEYS) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  let now = 1000, nextId = 1, rafId = 1;
  const timers = new Map<number, { fn: () => void; at: number }>();
  const rafs = new Map<number, (t: number) => void>();
  const winListeners = new Map<string, Set<() => void>>();

  const stage = makeEl({ x: 0, y: 0, w: 1280, h: 800 });
  const parts = new Map<string, MockEl>();
  for (const sel of PARTS) parts.set(sel, makeEl(slotBox));
  const traitStage = parts.get(".trait-stage")!;
  const slot = makeEl(slotBox, (sel) => parts.get(sel) ?? null, (sel) => (sel === ".stage" ? stage : null));
  const docEl = makeEl({ x: 0, y: 0, w: 1280, h: 800 });

  const fakeWin = {
    innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener: (t: string, fn: () => void) => {
      let set = winListeners.get(t); if (!set) { set = new Set(); winListeners.set(t, set); } set.add(fn);
    },
    removeEventListener: (t: string, fn: () => void) => { winListeners.get(t)?.delete(fn); },
    requestAnimationFrame: (fn: (t: number) => void): number => { const id = rafId++; rafs.set(id, fn); return id; },
    cancelAnimationFrame: (id: number): void => { rafs.delete(id); },
    setTimeout: (fn: () => void, ms = 0): number => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout: (id: number): void => { timers.delete(id); },
  };
  const fakeDoc = { hidden: false, documentElement: docEl, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} };

  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWin });
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDoc });
  Object.defineProperty(globalThis, "DOMRect", { configurable: true, writable: true, value: MockDOMRect });
  Object.defineProperty(globalThis, "getComputedStyle", { configurable: true, writable: true, value: () => ({ getPropertyValue: () => "#181613" }) });
  Object.defineProperty(globalThis, "performance", { configurable: true, writable: true, value: { now: () => now } });

  return {
    slot, stage, traitStage, slotBox,
    emitResize: () => { for (const fn of winListeners.get("resize") ?? []) fn(); },
    runFrame: (dtMs = 16) => { now += dtMs; const batch = [...rafs.values()]; rafs.clear(); for (const fn of batch) fn(now); },
    flushMs: async (ms: number) => {
      const target = now + ms;
      for (let i = 0; i < 16; i++) {
        const first = [...timers.entries()].filter(([, v]) => v.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!first) break;
        timers.delete(first[0]); now = Math.max(now, first[1].at); first[1].fn();
        for (let m = 0; m < 6; m++) await Promise.resolve();
      }
      now = target;
      for (let m = 0; m < 6; m++) await Promise.resolve();
    },
    restore: () => {
      timers.clear(); rafs.clear(); winListeners.clear();
      for (const key of KEYS) {
        const desc = saved.get(key);
        if (desc) Object.defineProperty(globalThis, key, desc);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
}

class TestTraitActor extends TraitSendActor {
  get springSet(): SpringSet { return this.s; }
  get currentMode(): TraitMode { return this.mode; }
  get currentToken(): number { return this.token; }
  get curSlotX(): number { return this.slotX; }
  get curSlotY(): number { return this.slotY; }
  syncRect(r: DOMRect, compensate: boolean): void { this.applySlotRect(r, compensate); }
}

describe("Trait drag, unlink glide compensation and link release", () => {
  let env: FakeEnv;
  let actor: TestTraitActor;

  beforeEach(() => {
    env = installEnv({ x: 72, y: 72, w: 56, h: 56 });
    actor = new TestTraitActor(env.slot as unknown as HTMLElement, { tether: "stay", bounds: ".stage" });
  });

  afterEach(() => { actor.destroy(); env.restore(); });

  it("ignores non-forced glide/nudge/snap/home calls while held, but allows glideHome(true)", async () => {
    actor.grab(400, 350);
    expect(actor.isDragging()).toBe(true);
    const snap = { pxV: actor.springSet.px.v, pyV: actor.springSet.py.v, pxT: actor.springSet.px.t, pyT: actor.springSet.py.t, mode: actor.currentMode, token: actor.currentToken };

    actor.glideHome();
    actor.nudgeTo(20, 20);
    actor.snapTo(20, 20);
    await actor.goToNearestSafe();
    await actor.goHome();

    expect(actor.isDragging()).toBe(true);
    expect(actor.currentMode).toBe(snap.mode);
    expect(actor.currentToken).toBe(snap.token);
    expect([actor.springSet.px.v, actor.springSet.py.v, actor.springSet.px.t, actor.springSet.py.t]).toEqual([snap.pxV, snap.pyV, snap.pxT, snap.pyT]);

    actor.glideHome(true);
    expect(actor.currentMode).toBe("home");
    expect(actor.currentToken).toBe(snap.token + 1);
    expect([actor.springSet.px.t, actor.springSet.py.t]).toEqual([0, 0]);
  });

  it("keeps screen position invariant when slotX/slotY glide during stay or drag", () => {
    actor.syncRect(new MockDOMRect(72, 72, 56, 56) as unknown as DOMRect, true);
    actor.springSet.px.snap(200); actor.springSet.py.snap(150);
    const startX = actor.curSlotX + actor.springSet.px.v, startY = actor.curSlotY + actor.springSet.py.v;

    env.slotBox.x += 40; env.slotBox.y -= 25;
    env.emitResize(); actor.wake(); env.runFrame(16);

    expect([actor.curSlotX, actor.curSlotY]).toEqual([140, 75]);
    expect(actor.curSlotX + actor.springSet.px.v).toBeCloseTo(startX, 5);
    expect(actor.curSlotY + actor.springSet.py.v).toBeCloseTo(startY, 5);
    expect(actor.curSlotX + actor.springSet.px.t).toBeCloseTo(startX, 5);
    expect(actor.curSlotY + actor.springSet.py.t).toBeCloseTo(startY, 5);

    actor.grab(500, 350);
    env.slotBox.x -= 30; env.slotBox.y += 45;
    env.emitResize(); env.runFrame(16);
    expect(actor.curSlotX + actor.springSet.px.v).toBeCloseTo(500, 5);
    expect(actor.curSlotY + actor.springSet.py.v).toBeCloseTo(350, 5);

    actor.glideHome(true);
    const homeX = actor.curSlotX + actor.springSet.px.v, homeY = actor.curSlotY + actor.springSet.py.v;
    actor.syncRect(new MockDOMRect(env.slotBox.x + 24, env.slotBox.y + 12, 56, 56) as unknown as DOMRect, true);
    expect(actor.curSlotX + actor.springSet.px.v).toBeCloseTo(homeX, 5);
    expect(actor.curSlotY + actor.springSet.py.v).toBeCloseTo(homeY, 5);
    expect([actor.springSet.px.t, actor.springSet.py.t]).toEqual([0, 0]);
  });

  it("finishDragForLink and perchAt clear dragging, reset springs and restore neutral face", async () => {
    const perturb = () => {
      for (const name of ["rot", "ox", "oy", "sx", "sy", "an"] as const) actor.springSet[name].tune(999, 1);
      actor.springSet.rot.t = 32; actor.springSet.ox.t = 8; actor.springSet.oy.t = 6;
      actor.springSet.sx.t = 1.4; actor.springSet.sy.t = 0.6; actor.springSet.an.t = -1;
    };

    actor.grab(420, 320);
    expect(env.stage.dataset.draggingCompanion).toBe("true");
    expect(env.traitStage.dataset.brows).toBe("worried");
    perturb();

    actor.finishDragForLink();
    expect(actor.isDragging()).toBe(false);
    expect(env.stage.dataset.draggingCompanion).toBeUndefined();
    expect(env.traitStage.classList.contains("s-sweat")).toBe(false);
    expect([env.traitStage.dataset.eyes, env.traitStage.dataset.mouth, env.traitStage.dataset.brows]).toEqual(["neutral", "smile", "none"]);
    for (const name of ["rot", "ox", "oy", "sx", "sy", "an"] as const) {
      expect([actor.springSet[name].k, actor.springSet[name].d]).toEqual([SPRING_DEFAULTS[name][0], SPRING_DEFAULTS[name][1]]);
    }
    expect([actor.springSet.rot.t, actor.springSet.ox.t, actor.springSet.oy.t, actor.springSet.sx.t, actor.springSet.sy.t, actor.springSet.an.t]).toEqual([0, 0, 0, 1, 1, 1]);

    actor.grab(420, 320); perturb();
    const perch = actor.perchAt(520, 260);
    expect(actor.isDragging()).toBe(false);
    expect(env.stage.dataset.draggingCompanion).toBeUndefined();
    expect(env.traitStage.classList.contains("s-sweat")).toBe(false);
    expect(env.traitStage.dataset.brows).toBe("none");
    await env.flushMs(180); await env.flushMs(130); await env.flushMs(340); await perch;
    expect(actor.currentMode).toBe("idle");
    expect(env.traitStage.dataset.eyes).toBe("neutral");
    expect(env.traitStage.dataset.brows).toBe("none");
    expect(env.traitStage.dataset.mouth).not.toBe("o");
  });

  it("wires synchronous finishDragForLink, leaving-only force glide and pointer-loss release", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    const linkSrc = read("src/desktop/link/useLinkController.ts");
    expect(linkSrc).toContain('linkActor()?.finishDragForLink(); if (phaseRef.current === "linked") perchNow(true);');
    expect(linkSrc).not.toContain('queueMicrotask(() => { if (phaseRef.current === "linked") perchNow(true); })');
    const desktopSrc = read("src/desktop/DesktopCompanion.tsx");
    expect(desktopSrc).toContain("actorRef.current.glideHome(true)");
    expect(desktopSrc).toContain("dragUnlinkRef.current");
    expect(read("src/components/companion/trait/TraitCompanion.tsx")).toContain("e.buttons === 0");
  });
});
