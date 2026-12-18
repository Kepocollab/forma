import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiquidSkin } from "./liquidSkin";
import { REAL_RIM_FLOOR, REAL_RIM_HOVER, REAL_RIM_LINKED, REAL_RIM_SPRING, realDisplacement, realRim, windowClipPath } from "./liquidReal";

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), "utf8");

interface FakeNode {
  attrs: Map<string, string>;
  dataset: Record<string, string | undefined>;
  style: { scale: string; transformOrigin: string };
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

function fakeNode(): FakeNode {
  const attrs = new Map<string, string>();
  return {
    attrs,
    dataset: {},
    style: { scale: "", transformOrigin: "" },
    setAttribute(name, value) { attrs.set(name, value); },
    getAttribute(name) { return attrs.get(name) ?? null; },
  };
}

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }

/** Bounds of the quadratic control points (the sampled displaced points) of the path. */
export function pathBounds(d: string): Bounds {
  const pts = Array.from(d.matchAll(/Q(-?\d+\.\d+),(-?\d+\.\d+)/g), (m) => ({ x: Number(m[1] ?? 0), y: Number(m[2] ?? 0) }));
  return {
    minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)),
  };
}

/** Deterministic rAF clock so the spring loop can be stepped to rest in node. */
function useAnimationClock() {
  let now = 0, seq = 0, queue: Array<{ id: number; cb: FrameRequestCallback }> = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false } as unknown as MediaQueryList));
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = ++seq; queue.push({ id, cb }); return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { queue = queue.filter((q) => q.id !== id); });
  const frame = (ms = 1000 / 60) => {
    now += ms;
    const due = queue; queue = [];
    for (const q of due) q.cb(now);
  };
  const settle = (max = 280) => { for (let i = 0; i < max && queue.length > 0; i++) frame(); };
  return { frame, settle };
}

function makeSkin(host: FakeNode | null) {
  const svg = fakeNode(), path = fakeNode(), clip = fakeNode(), bead = fakeNode();
  const skin = new LiquidSkin(
    host as unknown as HTMLElement | null,
    path as unknown as SVGPathElement,
    svg as unknown as SVGSVGElement,
    bead as unknown as SVGCircleElement,
    clip as unknown as SVGPathElement,
  );
  return { skin, svg, path, clip, bead };
}

const dOf = (path: FakeNode) => path.attrs.get("d") ?? "";

afterEach(() => { vi.unstubAllGlobals(); });

describe("real-window liquid geometry helpers", () => {
  it("keeps the rim offsets in the requested 2.5-4 px band, with hover swelling past linked", () => {
    expect(REAL_RIM_LINKED).toBeGreaterThanOrEqual(2.5);
    expect(REAL_RIM_HOVER).toBeLessThanOrEqual(4);
    expect(REAL_RIM_HOVER).toBeGreaterThan(REAL_RIM_LINKED);
    expect(REAL_RIM_FLOOR).toBeGreaterThan(0);
    expect(REAL_RIM_FLOOR).toBeLessThan(1);
    expect(REAL_RIM_SPRING.k).toBeGreaterThan(0);
    expect(REAL_RIM_SPRING.c).toBeGreaterThan(0);
  });

  it("keeps the even-odd clip removing the window interior while the rim lives outside", () => {
    expect(windowClipPath(400, 300, 10)).toBe(
      "M-60,-110H460V360H-60Z M10,0H390A10,10 0 0 1 400,10V290A10,10 0 0 1 390,300H10A10,10 0 0 1 0,290V10A10,10 0 0 1 10,0Z",
    );
  });

  it("adds the rim only to hostless paths and never lets a ripple trough break the ring", () => {
    expect(realRim(true, 3.2)).toBe(3.2);
    expect(realRim(true, -2)).toBe(0);
    expect(realRim(false, 3.2)).toBe(0);
    expect(realDisplacement(false, 3.2, 7.5)).toBe(7.5);
    expect(realDisplacement(true, 3.2, 0)).toBeCloseTo(3.2, 5);
    expect(realDisplacement(true, 3.2, 9)).toBeCloseTo(12.2, 5);
    expect(realDisplacement(true, 3.2, -9)).toBeCloseTo(3.2 * REAL_RIM_FLOOR, 5);
    // A retracted rim (snap to idle) leaves no thin residue behind.
    expect(realDisplacement(true, 0, -2)).toBe(-2);
    expect(realDisplacement(true, 0, 0)).toBe(0);
  });
});

describe("LiquidSkin on real OS windows (hostless)", () => {
  it("draws a continuous rim, swells on hover, holds the amber rim after land, and retracts on snap", () => {
    const clock = useAnimationClock();
    const { skin, svg, path, clip } = makeSkin(null);
    expect(svg.dataset.real).toBe("true");
    skin.resize(400, 300, 10);
    expect(clip.attrs.get("d")).toBe(windowClipPath(400, 300, 10));
    clock.settle();

    skin.hover(200);
    clock.settle();
    const hover = pathBounds(dOf(path));
    expect(hover.minX).toBeGreaterThan(-4.6); expect(hover.minX).toBeLessThan(-3.4);
    expect(hover.maxX).toBeGreaterThan(403.4); expect(hover.maxX).toBeLessThan(404.6);
    expect(hover.maxY).toBeGreaterThan(303.4); expect(hover.maxY).toBeLessThan(304.6);
    expect(hover.minY).toBeLessThan(-11); // rim + hovering meniscus swell (9 px)
    expect(skin.perch().y).toBeLessThan(-12);
    expect(skin.perch().x).toBeCloseTo(200, 0);

    skin.land(200, 1);
    clock.settle();
    const linked = pathBounds(dOf(path));
    expect(linked.minX).toBeGreaterThan(-3.9); expect(linked.minX).toBeLessThan(-2.7);
    expect(linked.maxX).toBeGreaterThan(402.7); expect(linked.maxX).toBeLessThan(403.9);
    expect(linked.maxY).toBeGreaterThan(302.7); expect(linked.maxY).toBeLessThan(303.9);
    expect(linked.minY).toBeLessThan(-7.6); expect(linked.minY).toBeGreaterThan(-9.4);
    // Hover reads thicker around the frame than the settled linked rim.
    expect(hover.maxY - linked.maxY).toBeGreaterThan(0.5);
    expect(hover.minX).toBeLessThan(linked.minX);

    skin.snap();
    clock.settle();
    const rest = pathBounds(dOf(path));
    expect(rest.maxY).toBeLessThan(300.5);
    expect(rest.minX).toBeGreaterThan(-0.5);
    expect(rest.maxX).toBeLessThan(400.5);
    expect(rest.minY).toBeGreaterThan(-0.5);

    skin.destroy();
    expect(svg.dataset.real).toBeUndefined();
    expect(path.attrs.get("d")).toBe("");
  });

  it("keeps the snap drop bead working on a real window", () => {
    const clock = useAnimationClock();
    const { skin, path, bead } = makeSkin(null);
    skin.resize(400, 300, 10);
    skin.hover(200); clock.settle();
    skin.land(200, 1); clock.settle();
    skin.stretch(200, 40); clock.settle();
    skin.snap();
    clock.frame();
    expect(Number(bead.attrs.get("r"))).toBeGreaterThan(0);
    expect(Number(bead.attrs.get("cy"))).toBeLessThan(0);
    clock.settle();
    expect(bead.attrs.get("r")).toBe("0");
    expect(pathBounds(dOf(path)).maxY).toBeLessThan(300.5);
    skin.destroy();
  });
});

describe("LiquidSkin on DOM windows keeps exact current behaviour", () => {
  it("rises only from the top edge, keeps jelly, and never carries the real rim or flag", () => {
    const clock = useAnimationClock();
    const host = fakeNode();
    const { skin, svg, path } = makeSkin(host);
    expect(svg.dataset.real).toBeUndefined();
    skin.resize(400, 300, 10);
    clock.settle();
    skin.hover(200);
    clock.settle();
    const hover = pathBounds(dOf(path));
    expect(hover.minX).toBeGreaterThan(-0.3);
    expect(hover.maxX).toBeLessThan(400.3);
    expect(hover.maxY).toBeLessThan(300.3);
    expect(hover.minY).toBeLessThan(-8);

    skin.land(200, 1);
    clock.frame();
    expect(host.style.scale).not.toBe("");
    expect(host.style.transformOrigin).not.toBe("");
    clock.settle();
    const landed = pathBounds(dOf(path));
    expect(landed.minX).toBeGreaterThan(-0.5);
    expect(landed.maxX).toBeLessThan(400.5);
    expect(landed.maxY).toBeLessThan(300.5);
    skin.destroy();
    expect(host.style.scale).toBe("");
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
    expect(read("src/desktop/link/liquidSkin.ts")).toContain("if (this.host) delete this.svg.dataset.real; else this.svg.dataset.real = \"true\";");
  });
});
