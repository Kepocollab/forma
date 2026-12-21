import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInkSceneAnimator } from "./inkDrawEngine";

interface FakeStyle {
  strokeDasharray: string;
  strokeDashoffset: string;
  opacity: string;
}

interface FakePath {
  isConnected: boolean;
  dataset: { inkKey?: string };
  style: FakeStyle;
  getTotalLength: () => number;
  getPointAtLength: (d: number) => { x: number; y: number };
}

interface FakeWash {
  style: { opacity: string };
}

interface FakeNib {
  style: { opacity: string };
  attrs: Record<string, string>;
  setAttribute: (k: string, v: string) => void;
}

function makePath(key: string, len = 100): FakePath {
  return {
    isConnected: true,
    dataset: { inkKey: key },
    style: { strokeDasharray: "", strokeDashoffset: "", opacity: "" },
    getTotalLength: () => len,
    getPointAtLength: (d: number) => ({ x: d, y: d * 0.5 }),
  };
}

function makeFakeSvg(paths: FakePath[], washes: FakeWash[]) {
  const nib: FakeNib = {
    style: { opacity: "0" },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
  };
  let nibQueries = 0;
  const svg = {
    isConnected: true,
    querySelectorAll: (sel: string) => (sel === "[data-ink-draw]" ? paths : sel === "[data-ink-wash]" ? washes : []),
    querySelector: (sel: string) => {
      if (sel === ".tc-ink-nib") { nibQueries += 1; return nib; }
      return null;
    },
  } as unknown as SVGSVGElement;
  return { svg, nib, getNibQueries: () => nibQueries, resetNibQueries: () => { nibQueries = 0; } };
}

describe("createInkSceneAnimator — 120 Hz streaming dedupe, non-blinking washes, adaptive queue & zero rAF querySelector", () => {
  let nowMs = 0;
  let rafSeq = 0;
  const rafMap = new Map<number, (t: number) => void>();

  const flushRaf = (advanceMs: number) => {
    nowMs += advanceMs;
    const entries = [...rafMap.entries()];
    rafMap.clear();
    for (const [, cb] of entries) cb(nowMs);
  };

  beforeEach(() => {
    nowMs = 1000;
    rafSeq = 0;
    rafMap.clear();
    vi.stubGlobal("performance", { now: () => nowMs });
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
      const id = ++rafSeq;
      rafMap.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { rafMap.delete(id); });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("replaces active & queued jobs by SVGPathElement without stacking rAFs and caches nibEl outside rAF", () => {
    const p0 = makePath("s0:M 0 0 L 80 0", 80);
    const p1 = makePath("s1:M 0 10 L 80 10", 80);
    const w0: FakeWash = { style: { opacity: "" } };
    const { svg, nib, getNibQueries, resetNibQueries } = makeFakeSvg([p0, p1], [w0]);
    const anim = createInkSceneAnimator();

    anim.sync(svg, false);
    expect(rafMap.size).toBe(1);
    expect(w0.style.opacity).toBe("0");
    expect(p0.style.strokeDashoffset).toBe("80.0");

    // Cache nibEl once per job -> 0 querySelector calls during rAF ticks!
    resetNibQueries();
    flushRaf(40);
    flushRaf(40);
    expect(getNibQueries()).toBe(0);
    expect(nib.style.opacity).toBe("1");

    // Mutate `d` on active `p0` AND queued `p1` mid-flight: replaces in place without stacking rAF callbacks.
    p0.dataset.inkKey = "s0:M 0 0 L 140 0";
    p0.getTotalLength = () => 140;
    p1.dataset.inkKey = "s1:M 0 10 L 120 10";
    p1.getTotalLength = () => 120;
    anim.sync(svg, false);
    expect(rafMap.size).toBe(1);
    expect(p0.style.strokeDasharray).toBe("140.0");
    expect(p0.style.strokeDashoffset).toBe("140.0");

    // Finish both strokes cleanly -> washes revealed, nib hidden, 0 rAF at rest.
    flushRaf(500);
    flushRaf(500);
    expect(rafMap.size).toBe(0);
    expect(p0.style.strokeDashoffset).toBe("");
    expect(p1.style.strokeDashoffset).toBe("");
    expect(w0.style.opacity).toBe("1");
    expect(nib.style.opacity).toBe("0");
  });

  it("never blinks already-revealed washes back to 0 when subsequent strokes stream in, and resets on Replay", () => {
    const p0 = makePath("s0:M 0 0 L 60 0", 60);
    const w0: FakeWash = { style: { opacity: "" } };
    const paths = [p0];
    const washes = [w0];
    const { svg } = makeFakeSvg(paths, washes);
    const anim = createInkSceneAnimator();

    anim.sync(svg, false);
    flushRaf(500);
    expect(w0.style.opacity).toBe("1");

    // Stream a second stroke + a brand-new wash: w0 MUST remain opacity "1", w1 starts at "0".
    const p1 = makePath("s1:M 0 20 L 60 20", 60);
    const w1: FakeWash = { style: { opacity: "" } };
    paths.push(p1);
    washes.push(w1);
    anim.sync(svg, false);
    expect(w0.style.opacity).toBe("1");
    expect(w1.style.opacity).toBe("0");

    flushRaf(500);
    expect(w0.style.opacity).toBe("1");
    expect(w1.style.opacity).toBe("1");

    // Explicit Replay resets ALL washes to "0" and redraws everything.
    anim.sync(svg, true);
    expect(w0.style.opacity).toBe("0");
    expect(w1.style.opacity).toBe("0");
    anim.cancel();
  });

  it("compresses stroke duration adaptively when queue.length >= 3", () => {
    // 4 strokes of length 300 -> base dur = min(380, 110 + 300*0.72) = 326 ms.
    // With pending = 4: compressed dur = 326 / (1 + min(1.8, 4 * 0.35)) = 326 / 2.4 = ~135.8 ms (< 180 ms!).
    const paths = Array.from({ length: 4 }, (_, i) => makePath(`s${i}:d`, 300));
    const { svg } = makeFakeSvg(paths, []);
    const anim = createInkSceneAnimator();

    anim.sync(svg, false);
    // Advancing 160ms would NOT finish an uncompressed 326ms stroke, but MUST finish a compressed ~136ms stroke!
    flushRaf(160);
    expect(paths[0]!.style.strokeDashoffset).toBe("");
    anim.cancel();
  });

  it("clamps negative rAF vsync deltas (WebKit now < t0) and switches per-host tilted nibs cleanly", () => {
    const outerNib: FakeNib = { style: { opacity: "0" }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const beamNib: FakeNib = { style: { opacity: "0" }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const outerHost = { querySelector: (sel: string) => (sel === ".tc-ink-nib" ? outerNib : null) };
    const beamHost = { querySelector: (sel: string) => (sel === ".tc-ink-nib" ? beamNib : null) };
    const pStand = Object.assign(makePath("stand", 100), { closest: () => outerHost });
    const pBeam = Object.assign(makePath("beam", 100), { closest: () => beamHost });
    const svg = {
      isConnected: true,
      querySelectorAll: (sel: string) => (sel === "[data-ink-draw]" ? [pStand, pBeam] : sel === ".tc-ink-nib" ? [outerNib, beamNib] : []),
      querySelector: () => outerNib,
    } as unknown as SVGSVGElement;

    const anim = createInkSceneAnimator();
    anim.sync(svg, false);
    expect(outerNib.style.opacity).toBe("1");
    expect(beamNib.style.opacity).toBe("0");

    // WebKit vsync timestamp earlier than performance.now() MUST clamp to 0 (no dash wrap > 100).
    flushRaf(-6);
    expect(Number(pStand.style.strokeDashoffset)).toBeLessThanOrEqual(100);
    expect(Number(pStand.style.strokeDashoffset)).toBeGreaterThanOrEqual(99.9);

    // Finish stand -> transitions to beamHost nib and hides outerNib.
    flushRaf(500);
    expect(outerNib.style.opacity).toBe("0");
    expect(beamNib.style.opacity).toBe("1");
    flushRaf(500);
    expect(beamNib.style.opacity).toBe("0");
  });

  it("holds a wash-only element streamed mid-draw until active strokes finish, and reveals wash-only SVGs immediately", () => {
    const p0 = makePath("s0:M 0 0 L 80 0", 80);
    const w0: FakeWash = { style: { opacity: "" } };
    const paths = [p0];
    const washes = [w0];
    const { svg } = makeFakeSvg(paths, washes);
    const anim = createInkSceneAnimator();

    // Start first stroke and complete it so w0 is already revealed.
    anim.sync(svg, false);
    flushRaf(500);
    expect(w0.style.opacity).toBe("1");

    // Start a second stroke, then stream a wash-only element while running (no new path added).
    const p1 = makePath("s1:M 0 20 L 80 20", 80);
    paths.push(p1);
    anim.sync(svg, false);
    flushRaf(20);
    const wMid: FakeWash = { style: { opacity: "" } };
    washes.push(wMid);
    anim.sync(svg, false);
    expect(w0.style.opacity).toBe("1");
    expect(wMid.style.opacity).toBe("0");

    // Once active stroke settles, wMid reveals cleanly.
    flushRaf(500);
    expect(wMid.style.opacity).toBe("1");

    // Wash-only SVG with zero strokes reveals immediately without blocking.
    const soloWash: FakeWash = { style: { opacity: "" } };
    const { svg: washOnlySvg } = makeFakeSvg([], [soloWash]);
    createInkSceneAnimator().sync(washOnlySvg, false);
    expect(soloWash.style.opacity).toBe("1");
  });
});
