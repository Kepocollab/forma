import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiquidSkin } from "./liquidSkin";
import { REAL_RIM_FLOOR, REAL_RIM_HOVER, REAL_RIM_LINKED, REAL_RIM_SPRING, clampRoundedBox, realDisplacement, realRim, windowClipPath } from "./liquidReal";

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), "utf8");
interface FakeNode {
  attrs: Map<string, string>; dataset: Record<string, string | undefined>;
  style: { scale: string; transformOrigin: string };
  setAttribute(name: string, value: string): void; getAttribute(name: string): string | null; removeAttribute(name: string): void;
}
function fakeNode(scale = "", origin = ""): FakeNode {
  const attrs = new Map<string, string>();
  return {
    attrs, dataset: {}, style: { scale, transformOrigin: origin },
    setAttribute(name, value) { attrs.set(name, value); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    removeAttribute(name) { attrs.delete(name); },
  };
}
export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }
/** Bounds of the quadratic control points of the path. */
export function pathBounds(d: string): Bounds {
  const pts = Array.from(d.matchAll(/Q(-?\d+\.\d+),(-?\d+\.\d+)/g), (m) => ({ x: Number(m[1] ?? 0), y: Number(m[2] ?? 0) }));
  return { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)) };
}
function curvePoints(d: string): Array<{ x: number; y: number }> {
  const start = d.match(/^M(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (!start) return [];
  let px = Number(start[1]), py = Number(start[2]);
  const out = [{ x: px, y: py }];
  for (const m of d.matchAll(/Q(-?\d+\.\d+),(-?\d+\.\d+) (-?\d+\.\d+),(-?\d+\.\d+)/g)) {
    const cx = Number(m[1]), cy = Number(m[2]), ex = Number(m[3]), ey = Number(m[4]);
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const u = 1 - t;
      out.push({ x: u * u * px + 2 * u * t * cx + t * t * ex, y: u * u * py + 2 * u * t * cy + t * t * ey });
    }
    px = ex; py = ey;
  }
  return out;
}
function outsideRoundedBox(p: { x: number; y: number }, w: number, h: number, r: number): number {
  const dx = Math.abs(p.x - w / 2) - (w / 2 - r), dy = Math.abs(p.y - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}
function useAnimationClock(reduced = false) {
  let now = 0, seq = 0, queue: Array<{ id: number; cb: FrameRequestCallback }> = [];
  let mqlListener: ((e: MediaQueryListEvent) => void) | null = null;
  vi.stubGlobal("matchMedia", () => ({
    matches: reduced,
    addEventListener: (_t: string, cb: (e: MediaQueryListEvent) => void) => { mqlListener = cb; },
    removeEventListener: (_t: string, cb: (e: MediaQueryListEvent) => void) => { if (mqlListener === cb) mqlListener = null; },
  } as unknown as MediaQueryList));
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { const id = ++seq; queue.push({ id, cb }); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { queue = queue.filter((q) => q.id !== id); });
  const frame = (ms = 1000 / 60) => { now += ms; const due = queue; queue = []; for (const q of due) q.cb(now); };
  const frameAt = (ts: number) => { const due = queue; queue = []; for (const q of due) q.cb(ts); };
  const settle = (max = 280) => { for (let i = 0; i < max && queue.length > 0; i++) frame(); };
  return { frame, frameAt, settle, pending: () => queue.length, setReduced: (next: boolean) => { mqlListener?.({ matches: next } as MediaQueryListEvent); }, hasMqlListener: () => mqlListener !== null };
}
function makeSkin(host: FakeNode | null, withBead = true) {
  const svg = fakeNode(), path = fakeNode(), clip = fakeNode(), bead = withBead ? fakeNode() : null;
  const skin = new LiquidSkin(host as unknown as HTMLElement | null, path as unknown as SVGPathElement, svg as unknown as SVGSVGElement, bead as unknown as SVGCircleElement | null, clip as unknown as SVGPathElement);
  return { skin, svg, path, clip, bead };
}
const dOf = (path: FakeNode) => path.attrs.get("d") ?? "";
afterEach(() => { vi.unstubAllGlobals(); });

describe("real-window liquid geometry helpers", () => {
  it("keeps rim offsets in 2.5-4 px band, with hover swelling past linked", () => {
    expect(REAL_RIM_LINKED).toBeGreaterThanOrEqual(2.5);
    expect(REAL_RIM_HOVER).toBeLessThanOrEqual(4);
    expect(REAL_RIM_HOVER).toBeGreaterThan(REAL_RIM_LINKED);
    expect(REAL_RIM_FLOOR).toBeGreaterThan(0); expect(REAL_RIM_FLOOR).toBeLessThan(1);
    expect(REAL_RIM_SPRING.k).toBeGreaterThan(0); expect(REAL_RIM_SPRING.c).toBeGreaterThan(0);
  });

  it("keeps the even-odd clip removing the window interior and clamps invalid radii/sizes", () => {
    expect(windowClipPath(400, 300, 10)).toBe(
      "M-60,-110H460V360H-60Z M10,0H390A10,10 0 0 1 400,10V290A10,10 0 0 1 390,300H10A10,10 0 0 1 0,290V10A10,10 0 0 1 10,0Z",
    );
    expect(windowClipPath(400, 300, 0)).toBe("M-60,-110H460V360H-60Z M0,0H400V300H0Z");
    expect(windowClipPath(400, 300, -5)).toBe(windowClipPath(400, 300, 0));
    expect(windowClipPath(100, 60, 200)).toBe(windowClipPath(100, 60, 30));
    expect(windowClipPath(Number.NaN, 60, Number.NaN)).not.toContain("NaN");
    expect(clampRoundedBox(-10, Number.POSITIVE_INFINITY, -2)).toEqual({ w: 0, h: 0, r: 0 });
  });

  it("adds the rim only to hostless paths and never lets a ripple trough break the ring", () => {
    expect(realRim(true, 3.2)).toBe(3.2); expect(realRim(true, -2)).toBe(0); expect(realRim(false, 3.2)).toBe(0);
    expect(realDisplacement(false, 3.2, 7.5)).toBe(7.5);
    expect(realDisplacement(true, 3.2, 0)).toBeCloseTo(3.2, 5);
    expect(realDisplacement(true, 3.2, 9)).toBeCloseTo(12.2, 5);
    expect(realDisplacement(true, 3.2, -9)).toBeCloseTo(3.2 * REAL_RIM_FLOOR, 5);
    expect(realDisplacement(true, 0, -2)).toBe(-2); expect(realDisplacement(true, 0, 0)).toBe(0);
  });
});

describe("LiquidSkin on real OS windows (hostless)", () => {
  it("draws a closed rim, swells on hover, holds after land, and clears path at rest", () => {
    const clock = useAnimationClock();
    const { skin, svg, path, clip } = makeSkin(null);
    expect(svg.dataset.real).toBe("true");
    skin.resize(400, 300, 10);
    expect(clip.attrs.get("d")).toBe(windowClipPath(400, 300, 10));
    clock.settle(); expect(dOf(path)).toBe("");

    skin.hover(200); clock.settle();
    expect(dOf(path).endsWith("Z")).toBe(true);
    const hover = pathBounds(dOf(path));
    expect(hover.minX).toBeGreaterThan(-4.6); expect(hover.minX).toBeLessThan(-3.4);
    expect(hover.maxX).toBeGreaterThan(403.4); expect(hover.maxX).toBeLessThan(404.6);
    expect(hover.maxY).toBeGreaterThan(303.4); expect(hover.maxY).toBeLessThan(304.6);
    expect(hover.minY).toBeLessThan(-11);
    expect(skin.perch().y).toBeLessThan(-12); expect(skin.perch().x).toBeCloseTo(200, 0);

    skin.land(200, 1); clock.settle();
    const linked = pathBounds(dOf(path));
    expect(linked.minX).toBeGreaterThan(-3.9); expect(linked.minX).toBeLessThan(-2.7);
    expect(linked.maxX).toBeGreaterThan(402.7); expect(linked.maxX).toBeLessThan(403.9);
    expect(linked.maxY).toBeGreaterThan(302.7); expect(linked.maxY).toBeLessThan(303.9);
    expect(linked.minY).toBeLessThan(-7.6); expect(linked.minY).toBeGreaterThan(-9.4);
    expect(hover.maxY - linked.maxY).toBeGreaterThan(0.5); expect(hover.minX).toBeLessThan(linked.minX);

    skin.snap(); clock.settle();
    expect(dOf(path)).toBe(""); expect(clock.pending()).toBe(0);
    skin.destroy();
    expect(svg.dataset.real).toBeUndefined();
    expect(clip.attrs.get("d")).toBe(""); expect(svg.getAttribute("viewBox")).toBeNull();
  });

  it("keeps every on-curve quadratic point outside the clip on 1440x900/2560x1440 and sharp r=0 windows", () => {
    const clock = useAnimationClock();
    for (const [w, h, r] of [[1440, 900, 10], [2560, 1440, 10], [1440, 900, 0]] as const) {
      const { skin, path } = makeSkin(null);
      skin.resize(w, h, r); skin.hover(w / 2); clock.settle(); skin.land(w / 2, 1); clock.settle();
      const d = dOf(path);
      expect(d.endsWith("Z")).toBe(true);
      const pts = curvePoints(d);
      expect(pts.length).toBeGreaterThan(400);
      expect(Math.min(...pts.map((p) => outsideRoundedBox(p, w, h, r)))).toBeGreaterThan(2.5);
      skin.destroy();
    }
  });

  it("keeps the snap drop bead working, and never loops rAF forever when bead is null", () => {
    const clock = useAnimationClock();
    const { skin, path, bead } = makeSkin(null, true);
    skin.resize(400, 300, 10);
    skin.hover(200); clock.settle(); skin.land(200, 1); clock.settle(); skin.stretch(200, 40); clock.settle();
    skin.snap(); clock.frame();
    expect(Number(bead?.attrs.get("r"))).toBeGreaterThan(0); expect(Number(bead?.attrs.get("cy"))).toBeLessThan(0);
    clock.settle(); expect(bead?.attrs.get("r")).toBe("0"); expect(dOf(path)).toBe("");
    skin.destroy();

    const noBead = makeSkin(null, false);
    noBead.skin.resize(400, 300, 10); noBead.skin.stretch(200, 40); clock.settle();
    noBead.skin.snap(); clock.settle(200);
    expect(clock.pending()).toBe(0); expect(dOf(noBead.path)).toBe("");
    noBead.skin.destroy();
  });

  it("clamps perch().x inside narrow windows and survives negative rAF dt clock skew", () => {
    const clock = useAnimationClock();
    for (const w of [40, 100]) {
      const { skin } = makeSkin(null);
      skin.resize(w, 80, 10);
      skin.hover(500); clock.settle();
      expect(skin.perch().x).toBeGreaterThanOrEqual(0); expect(skin.perch().x).toBeLessThanOrEqual(w);
      skin.land(-200, 1); clock.settle();
      expect(skin.perch().x).toBeGreaterThanOrEqual(0); expect(skin.perch().x).toBeLessThanOrEqual(w);
      skin.destroy();
    }
    const { skin, path } = makeSkin(null);
    skin.resize(400, 300, 10); skin.land(200, 1); clock.frameAt(-50);
    expect(Number.isFinite(skin.A.v)).toBe(true); expect(Number.isFinite(skin.rim.v)).toBe(true);
    expect(dOf(path)).not.toContain("NaN");
    clock.settle(); skin.destroy();
  });

  it("snaps with zero spring rAF loop under reduced motion and reacts to live change events", () => {
    const clock = useAnimationClock(true);
    const host = fakeNode();
    const { skin, path } = makeSkin(host);
    skin.resize(400, 300, 10); expect(clock.pending()).toBe(0);
    skin.hover(200); expect(clock.pending()).toBe(0); expect(pathBounds(dOf(path)).minY).toBeLessThan(-8);
    skin.land(200, 1); expect(clock.pending()).toBe(0); expect(host.style.scale).toBe("");
    skin.snap(); expect(clock.pending()).toBe(0); expect(dOf(path)).toBe("");

    clock.setReduced(false); skin.hover(200); expect(clock.pending()).toBeGreaterThan(0);
    clock.setReduced(true); expect(clock.pending()).toBe(0);
    skin.destroy(); expect(clock.hasMqlListener()).toBe(false);
  });
});

describe("LiquidSkin on DOM windows, jelly math, and destroy guard", () => {
  it("rises only from top edge, keeps jelly, round-trips toHost/unscale, and restores prior host styles", () => {
    const clock = useAnimationClock();
    const host = fakeNode("1.02", "50% 50%");
    const { skin, svg, path } = makeSkin(host);
    expect(svg.dataset.real).toBeUndefined();
    skin.resize(400, 300, 10); clock.settle(); skin.hover(200); clock.settle();
    const hover = pathBounds(dOf(path));
    expect(hover.minX).toBeGreaterThan(-0.3); expect(hover.maxX).toBeLessThan(400.3);
    expect(hover.maxY).toBeLessThan(300.3); expect(hover.minY).toBeLessThan(-8);

    for (let i = 0; i < 6; i++) skin.land(200, 1);
    clock.frame(); expect(host.style.scale).not.toBe("");
    const tl = skin.toHost(0, 0), br = skin.toHost(400, 300);
    const back = skin.unscale({ x: 100 + tl.x, y: 50 + tl.y, w: br.x - tl.x, h: br.y - tl.y });
    expect(back.x).toBeCloseTo(100, 3); expect(back.y).toBeCloseTo(50, 3);
    expect(back.w).toBeCloseTo(400, 3); expect(back.h).toBeCloseTo(300, 3);
    expect(Math.abs(skin.jy.v)).toBeLessThanOrEqual(0.25);

    clock.settle();
    expect(host.style.scale).toBe("1.02"); expect(host.style.transformOrigin).toBe("50% 50%");
    skin.destroy();
    expect(host.style.scale).toBe("1.02"); expect(host.style.transformOrigin).toBe("50% 50%");
  });

  it("ignores post-destroy calls so old references never fight a new skin on shared SVG", () => {
    const clock = useAnimationClock();
    const svg = fakeNode(), path = fakeNode(), clip = fakeNode(), bead = fakeNode();
    const first = new LiquidSkin(null, path as unknown as SVGPathElement, svg as unknown as SVGSVGElement, bead as unknown as SVGCircleElement, clip as unknown as SVGPathElement);
    first.resize(400, 300, 10); first.hover(200); first.destroy(); first.destroy();
    const second = new LiquidSkin(fakeNode() as unknown as HTMLElement, path as unknown as SVGPathElement, svg as unknown as SVGSVGElement, bead as unknown as SVGCircleElement, clip as unknown as SVGPathElement);
    second.resize(300, 200, 8); clock.settle();
    first.hover(150); first.land(150, 1); first.resize(900, 900, 12); first.snap();
    expect(clock.pending()).toBe(0); expect(svg.dataset.real).toBeUndefined();
    expect(svg.getAttribute("viewBox")).toBe("-60 -110 420 370");
    second.destroy();
  });
});

describe("real-window liquid styling", () => {
  const css = read("src/styles/link.css");

  it("gives real skins a semantic warm fill and glow, distinct in hover and linked states", () => {
    expect(css).toContain('.lk-skin[data-real="true"] path');
    expect(css).toContain("var(--warning");
    expect(css).toContain('.lk-skin[data-real="true"][data-phase="hover"]');
    expect(css).toContain('.lk-skin[data-real="true"][data-phase="linked"]');
    const realCss = css.slice(css.indexOf('.lk-skin[data-real="true"]'), css.indexOf("/* Real OS windows cannot take a DOM outline"));
    expect(realCss).not.toMatch(/--signal|--cyan|blue/i);
  });

  it("leaves the DOM fill token and its flat rise rules intact", () => {
    expect(css).toContain(".lk-skin path, .lk-skin circle { fill: var(--lk-fill, var(--wd-surface, #FAF8F4)); }");
    expect(read("src/desktop/link/liquidSkin.ts")).toContain('if (this.host) delete this.svg.dataset.real; else this.svg.dataset.real = "true";');
  });
});
