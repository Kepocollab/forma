import { afterEach, describe, expect, it, vi } from "vitest";
import { animateFlyToCreationsFolder, buildFlightKeyframes } from "./creationsFly";

function parseTransform(t: string): { x: number; y: number; scale: number; rot: number } {
  const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0\)\s*scale\(([-\d.]+)\)\s*rotate\(([-\d.]+)deg\)/.exec(t);
  if (!m) throw new Error(`Unexpected transform: ${t}`);
  return { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]), rot: Number(m[4]) };
}

class FakeEl {
  tagName: string;
  className = "";
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  offsetWidth = 220;
  value = "";
  checked = false;
  type = "";
  parent: FakeEl | null = null;
  removed = false;
  animateCalls: Array<{ frames: Keyframe[]; opts: KeyframeAnimationOptions }> = [];
  classList = {
    set: new Set<string>(),
    add: (c: string) => { this.classList.set.add(c); },
    remove: (c: string) => { this.classList.set.delete(c); },
    contains: (c: string) => this.classList.set.has(c),
  };
  rect = { left: 200, top: 180, width: 220, height: 140, right: 420, bottom: 320, x: 200, y: 180, toJSON: () => ({}) } as DOMRect;
  constructor(tag = "div") { this.tagName = tag.toUpperCase(); }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  appendChild(child: FakeEl) { child.parent = this; this.children.push(child); return child; }
  remove() {
    this.removed = true;
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
  getBoundingClientRect() { return this.rect; }
  querySelector(sel: string): FakeEl | null {
    if (sel.includes(".obj")) return this.children.find((c) => c.className.includes("obj")) ?? null;
    return null;
  }
  querySelectorAll(sel: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (node: FakeEl) => {
      for (const c of node.children) {
        if (sel === "[id]" && c.attrs.has("id")) out.push(c);
        else if (sel === "*") out.push(c);
        else if (sel.startsWith("[") && sel.endsWith("]") && c.attrs.has(sel.slice(1, -1))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  cloneNode(): FakeEl {
    const c = new FakeEl(this.tagName);
    c.className = this.className;
    c.attrs = new Map(this.attrs);
    c.dataset = { ...this.dataset };
    c.offsetWidth = this.offsetWidth;
    c.children = this.children.map((ch) => { const cc = ch.cloneNode(); cc.parent = c; return cc; });
    return c;
  }
  animate(frames: Keyframe[], opts: KeyframeAnimationOptions) {
    this.animateCalls.push({ frames, opts });
    const anim = { onfinish: null as null | (() => void), oncancel: null as null | (() => void), cancel: vi.fn() };
    return anim as unknown as Animation;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("creationsFly", () => {
  it("builds 31 continuous Bezier keyframes starting at origin and converging on target", () => {
    const frames = buildFlightKeyframes(860, 420, 220, 30);
    expect(frames).toHaveLength(31);
    const first = parseTransform(String(frames[0]!.transform));
    const last = parseTransform(String(frames[30]!.transform));
    expect(first.x).toBe(0);
    expect(first.y).toBe(0);
    expect(last.x).toBeCloseTo(860, 1);
    expect(last.y).toBeCloseTo(420, 1);
    expect(last.scale).toBeCloseTo(0.12, 2);
    expect(frames[30]!.opacity).toBe(0);
    for (const f of frames) {
      const p = parseTransform(String(f.transform));
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(220 + p.y).toBeGreaterThanOrEqual(0);
    }
    const lowTop = buildFlightKeyframes(500, 300, 12, 30);
    for (const f of lowTop) {
      expect(12 + parseTransform(String(f.transform)).y).toBeGreaterThanOrEqual(0);
    }
  });

  it("clones the visual tracer, prefixes SVG IDs, strips hit attrs, pulses target and cleans up", () => {
    vi.useFakeTimers();
    const body = new FakeEl("body");
    const target = new FakeEl("button");
    target.className = "ns-handle";
    target.rect = { left: 1340, top: 790, width: 44, height: 44, right: 1384, bottom: 834, x: 1340, y: 790, toJSON: () => ({}) } as DOMRect;
    const frame = new FakeEl("div");
    frame.dataset.ink = "prussian";
    const obj = new FakeEl("div");
    obj.className = "obj";
    obj.setAttribute("data-native-hit", "true");
    const grad = new FakeEl("linearGradient");
    grad.setAttribute("id", "dial-bg");
    const circle = new FakeEl("circle");
    circle.setAttribute("fill", "url(#dial-bg)");
    obj.appendChild(grad);
    obj.appendChild(circle);
    frame.appendChild(obj);

    vi.stubGlobal("window", {
      innerWidth: 1408, innerHeight: 851,
      matchMedia: () => ({ matches: false }),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal("document", {
      body,
      createElement: (tag: string) => new FakeEl(tag),
      querySelector: (sel: string) => (sel.includes("data-creations-target") ? target : null),
      querySelectorAll: () => [],
    });
    vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible", borderRadius: "14px" }));
    vi.stubGlobal("HTMLElement", FakeEl);

    animateFlyToCreationsFolder(frame as unknown as HTMLElement, { title: "Minuteur", ink: "prussian" });
    const ghost = body.children[0]!;
    expect(ghost.className).toBe("sf-fly-ghost");
    expect(ghost.animateCalls[0]!.frames).toHaveLength(31);
    const clonedObj = ghost.children[0]!;
    expect(clonedObj.getAttribute("data-native-hit")).toBeNull();
    const clonedGradId = clonedObj.children[0]!.getAttribute("id")!;
    expect(clonedGradId.startsWith("sf-fly-")).toBe(true);
    expect(clonedObj.children[1]!.getAttribute("fill")).toBe(`url(#${clonedGradId})`);

    vi.advanceTimersByTime(540);
    expect(target.classList.contains("is-receiving")).toBe(true);
    expect(target.animateCalls).toHaveLength(1);
    expect(body.children.some((c) => c.className === "sf-arrive-ring")).toBe(true);

    vi.advanceTimersByTime(900);
    expect(ghost.removed).toBe(true);
    expect(body.children.some((c) => c.className === "sf-arrive-ring")).toBe(false);
    expect(target.classList.contains("is-receiving")).toBe(false);
  });
});
