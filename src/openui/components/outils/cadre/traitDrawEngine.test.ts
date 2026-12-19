import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTraitAccessoryAction, resetTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { alignSvgPointToRect, buildStroke, collectStrokes, computeSvgAlignContext, resolveEffectiveZoom, sampleStrokeAt, svgPts } from "./traitDrawPaths";
import { computeSafeTraitPerch, shouldIgnoreDrawEscape } from "./traitDrawPerch";
import { cancelOutilDraw, enqueueOutilDraw, getDrawStats, redrawOutil, setDrawScenario, type DrawState } from "./traitDrawEngine";
import { setDrawingActorLock } from "./traitHandoff";

afterEach(() => {
  if (typeof window !== "undefined") cancelOutilDraw();
  setDrawScenario("normal");
  setDrawingActorLock("notebook", false);
  setDrawingActorLock("outil", false);
  resetTraitOutfit();
  vi.restoreAllMocks();
});

describe("traitDrawPaths CSS zoom, SVG alignment & NaN guards", () => {
  it("corrects WebKit unzoomed/double-zoomed getScreenCTM without stretching letterboxed meet SVGs", () => {
    const vb = { x: 0, y: 0, width: 100, height: 100 };
    const id = computeSvgAlignContext(vb, { a: 0.7, b: 0, c: 0, d: 0.7, e: 100, f: 200 } as unknown as DOMMatrix, { left: 100, top: 200, width: 70, height: 70 });
    expect(id?.z).toBe(1);
    expect(alignSvgPointToRect(135, 235, id)).toEqual([135, 235]);

    const unzoomed = computeSvgAlignContext(vb, { a: 1, b: 0, c: 0, d: 1, e: 140, f: 280 } as unknown as DOMMatrix, { left: 100, top: 200, width: 70, height: 70 });
    expect(unzoomed?.z).toBeCloseTo(0.7, 3);
    expect(alignSvgPointToRect(140, 280, unzoomed).map((v) => Math.round(v))).toEqual([100, 200]);

    const dbl = computeSvgAlignContext(vb, { a: 0.49, b: 0, c: 0, d: 0.49, e: 50, f: 60 } as unknown as DOMMatrix, { left: 100, top: 200, width: 70, height: 70 });
    expect(dbl?.z).toBeCloseTo(1 / 0.7, 3);
    expect(alignSvgPointToRect(50, 60, dbl).map((v) => Math.round(v))).toEqual([100, 200]);

    const box = computeSvgAlignContext({ x: 0, y: 0, width: 100, height: 50 }, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 25 } as unknown as DOMMatrix, { left: 0, top: 0, width: 100, height: 100 });
    expect(box?.z).toBe(1);
    expect(alignSvgPointToRect(50, 50, box)).toEqual([50, 50]);
  });

  it("returns finite points from sampleStrokeAt even with leading or all-NaN slots", () => {
    const leading = buildStroke([NaN, NaN, 10, 20, 50, 20], "struct");
    expect(sampleStrokeAt(leading, 0)).toEqual([10, 20]);
    expect(sampleStrokeAt(leading, 0.5).every(Number.isFinite)).toBe(true);
    expect(sampleStrokeAt(leading, 1)).toEqual([50, 20]);
    expect(sampleStrokeAt(buildStroke([NaN, NaN, Infinity, -Infinity], "struct"), 0.4)).toEqual([0, 0]);
  });

  it("handles throwing SVG methods gracefully and scales borderTopLeftRadius by CSS zoom", () => {
    const brokenSvg = { getTotalLength: () => { throw new Error("detached"); }, getScreenCTM: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as unknown as SVGGeometryElement;
    expect(svgPts(brokenSvg, { left: 0, top: 0 })).toBeNull();

    const fakeObj = { offsetWidth: 200, parentElement: null, hasAttribute: () => false, querySelectorAll: () => [] } as unknown as HTMLElement;
    const origCs = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() => ({ borderTopLeftRadius: "10px", zoom: "1.5" })) as unknown as typeof getComputedStyle;
    try {
      expect(resolveEffectiveZoom(fakeObj, { width: 300 })).toBeCloseTo(1.5, 3);
      expect(collectStrokes(fakeObj, { left: 0, top: 0, width: 300, height: 150 })[0]?.d.startsWith("M15.5 0.5")).toBe(true);
    } finally {
      globalThis.getComputedStyle = origCs;
    }
  });
});

describe("traitDrawPerch zoomed/Chef safety & Escape priority ladder", () => {
  it("reserves headroom for 1.45x Chef toque, falls below card on tight mobile, clamps narrow", () => {
    applyTraitAccessoryAction({ kind: "equip", items: ["hat-chef", "tool-whisk"], selfChosen: false, clearOthers: true });
    expect(computeSafeTraitPerch({ left: 300, top: 180, right: 700, bottom: 420, width: 400 }, { width: 1440, height: 900 }, null, 43.5).y).toBeLessThanOrEqual(180 - 43.5 - 12);
    expect(computeSafeTraitPerch({ left: 10, top: 60, right: 310, bottom: 260, width: 300 }, { width: 320, height: 568 }, null, 30).y).toBeGreaterThanOrEqual(260 + 30 + 12);
    const narrow = computeSafeTraitPerch({ left: 500, top: 200, right: 590, bottom: 300, width: 90 }, { width: 1440, height: 900 }, null, 30);
    expect(narrow.x).toBeGreaterThanOrEqual(500);
    expect(narrow.x).toBeLessThanOrEqual(590);
  });

  it("enforces Decision #3 Escape priority ladder (IME, modals, dock focus, gliding)", () => {
    const base = { key: "Escape", defaultPrevented: false, isComposing: false, target: null };
    expect(shouldIgnoreDrawEscape(base, "drawing")).toBe(false);
    expect(shouldIgnoreDrawEscape(base, "gliding")).toBe(true);
    expect(shouldIgnoreDrawEscape({ ...base, isComposing: true }, "drawing")).toBe(true);
    expect(shouldIgnoreDrawEscape({ ...base, defaultPrevented: true }, "drawing")).toBe(true);
    const inDock = { closest: (sel: string) => (sel.includes(".rp-dock") ? {} : null) } as unknown as EventTarget;
    expect(shouldIgnoreDrawEscape({ ...base, target: inDock }, "drawing")).toBe(true);
  });
});

describe("traitDrawEngine runtime resilience (retry, redraw, linked handoff)", () => {
  function setupMinimalDom() {
    let nowVal = 0, rafId = 0, timerId = 0;
    const rafs = new Map<number, FrameRequestCallback>(), timers = new Map<number, () => void>();
    const clicks = new Map<string, EventListener>(), dispatched: string[] = [];
    const orig = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, perf: performance.now.bind(performance), doc: globalThis.document, win: globalThis.window, cs: globalThis.getComputedStyle, mm: globalThis.matchMedia };
    const makeEl = (tag: string): HTMLElement => {
      const attrs = new Map<string, string>(), kids: HTMLElement[] = [];
      let retryBtn: HTMLElement | null = null, localBtn: HTMLElement | null = null;
      const el = {
        tagName: tag.toUpperCase(), className: "", dataset: {} as Record<string, string>,
        style: { setProperty: () => undefined, removeProperty: () => undefined } as Record<string, unknown>,
        isConnected: true, offsetWidth: 200, clientHeight: 160, textContent: "", innerHTML: "", parentElement: null,
        classList: {
          set: new Set<string>(), add(...c: string[]) { c.forEach((x) => this.set.add(x)); }, remove(...c: string[]) { c.forEach((x) => this.set.delete(x)); },
          toggle(c: string, on?: boolean) { if (on === undefined ? !this.set.has(c) : on) this.set.add(c); else this.set.delete(c); }, contains(c: string) { return this.set.has(c); },
        },
        setAttribute(k: string, v: string) { attrs.set(k, v); }, getAttribute(k: string) { return attrs.get(k) ?? null; }, hasAttribute(k: string) { return attrs.has(k); },
        getBoundingClientRect: () => ({ left: 200, top: 200, right: 400, bottom: 360, width: 200, height: 160 }),
        getClientRects: () => [{ width: 200, height: 160 }], getAnimations: () => [],
        animate: () => ({ cancel: () => undefined, finished: Promise.resolve() }),
        append(...nodes: HTMLElement[]) { kids.push(...nodes); }, replaceChildren(...nodes: HTMLElement[]) { kids.length = 0; kids.push(...nodes); },
        remove() { this.isConnected = false; },
        addEventListener(type: string, fn: EventListener) { if (type === "click") clicks.set(this.className, fn); },
        querySelector(sel: string) {
          if (this.className === "sk-recover" && sel === ".sk-retry") return (retryBtn ??= Object.assign(makeEl("button"), { className: "sk-retry" }));
          if (this.className === "sk-recover" && sel === ".sk-local") return (localBtn ??= Object.assign(makeEl("button"), { className: "sk-local" }));
          if (sel === ".trait-body" || sel === ".trait-stage") return el;
          return null;
        },
        querySelectorAll(sel: string) { return sel.includes(".sk-layer") || sel.includes(".sk-recover") ? kids.filter((k) => sel.includes(k.className)) : []; },
      };
      return el as unknown as HTMLElement;
    };
    const body = makeEl("body"), docEl = Object.assign(makeEl("html"), { lang: "en" });
    docEl.setAttribute("lang", "en");
    Object.defineProperty(globalThis, "document", { value: { documentElement: docEl, body, hidden: false, createElement: (t: string) => makeEl(t), createElementNS: (_n: string, t: string) => Object.assign(makeEl(t), { getTotalLength: () => 400 }), querySelector: () => null }, configurable: true });
    Object.defineProperty(globalThis, "window", { value: { innerWidth: 1440, innerHeight: 900, addEventListener: () => undefined, removeEventListener: () => undefined, setTimeout: (cb: () => void) => { const id = ++timerId; timers.set(id, cb); return id; }, clearTimeout: (id: number) => { timers.delete(id); }, dispatchEvent: (e: Event) => { dispatched.push(e.type); return true; } }, configurable: true });
    Object.defineProperty(performance, "now", { value: () => nowVal, configurable: true });
    globalThis.getComputedStyle = (() => ({ borderTopLeftRadius: "10px", borderLeftWidth: "0px", borderTopWidth: "0px", zoom: "1", transform: "none" })) as unknown as typeof getComputedStyle;
    globalThis.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof matchMedia;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { const id = ++rafId; rafs.set(id, cb); return id; }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => { rafs.delete(id); }) as typeof cancelAnimationFrame;
    return {
      docEl, makeEl, dispatched, clicks,
      tick: (ms: number) => { nowVal += ms; const batch = Array.from(rafs.values()); rafs.clear(); for (const cb of batch) cb(nowVal); },
      flushTimers: () => { const batch = Array.from(timers.values()); timers.clear(); for (const cb of batch) cb(); },
      restore: () => {
        Object.defineProperty(globalThis, "document", { value: orig.doc, configurable: true });
        Object.defineProperty(globalThis, "window", { value: orig.win, configurable: true });
        Object.defineProperty(performance, "now", { value: orig.perf, configurable: true });
        globalThis.getComputedStyle = orig.cs; globalThis.matchMedia = orig.mm;
        globalThis.requestAnimationFrame = orig.raf; globalThis.cancelAnimationFrame = orig.caf;
      },
    };
  }

  it("recovers via .sk-retry during glideAndHide, forces redraw, & emits handoff when linked", async () => {
    const env = setupMinimalDom();
    try {
      env.docEl.dataset.linkActive = "true";
      const states: DrawState[] = [];
      const frameEl = env.makeEl("div"), stageEl = env.makeEl("div"), objEl = env.makeEl("div");
      enqueueOutilDraw({ toolId: "t-retry", frameEl, stageEl, objEl, scenario: "error_before", onStateChange: (s) => states.push(s) });
      env.tick(16);
      expect(states).toContain("failed");
      const retryClick = env.clicks.get("sk-retry");
      expect(retryClick).toBeDefined();
      retryClick!(new Event("click"));
      env.flushTimers();
      await Promise.resolve(); await Promise.resolve();
      expect(getDrawStats().currentId).toBe("t-retry");
      for (let i = 0; i < 200; i += 1) { env.tick(20); await Promise.resolve(); if (states[states.length - 1] === "drawn") break; }
      expect(states[states.length - 1]).toBe("drawn");
      expect(env.dispatched).toContain("forma:draw-handoff-done");

      redrawOutil("t-retry");
      env.tick(16);
      await Promise.resolve();
      expect(getDrawStats().active).toBe(true);
      cancelOutilDraw("t-retry");
      expect(getDrawStats().currentId).toBeNull();
    } finally {
      cancelOutilDraw();
      env.restore();
    }
  });
});
