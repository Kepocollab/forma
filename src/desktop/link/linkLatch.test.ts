import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clearLinkHint, placeLinkHint, syncSkinGeometry, type LinkDomRefs, type SkinEntry } from "./linkDom";
import { clampPerchToViewport, computePerchY, isEscapeBlockedByUi, shouldBreakLink, SNAP_LIFT } from "./linkPerch";
import { latchWindow } from "./linkZone";
import type { LinkWindow } from "./windowTargets";

const origWindow = globalThis.window;

afterEach(() => {
  if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = origWindow;
});

function makeDomRefs(): LinkDomRefs {
  const mk = () => ({ style: {} as Record<string, string>, dataset: {} as Record<string, string> });
  return {
    layer: mk() as unknown as HTMLDivElement,
    svg: mk() as unknown as SVGSVGElement,
    path: mk() as unknown as SVGPathElement,
    clip: mk() as unknown as SVGPathElement,
    bead: mk() as unknown as SVGCircleElement,
    hint: mk() as unknown as HTMLSpanElement,
    ring: mk() as unknown as HTMLDivElement,
  };
}

describe("linkPerch: smooth perch, pull-off snap, and Escape guard", () => {
  it("avoids any vertical cliff across y=56..57 and scales floor with zoom", () => {
    const r56 = computePerchY(56, -3.2, false, false, 1);
    const r57 = computePerchY(57, -3.2, false, false, 1);
    expect(Math.abs(r56 - r57)).toBeLessThan(2);
    expect(computePerchY(0, -3.2, false, false, 1)).toBe(84);
    expect(computePerchY(0, -3.2, false, false, 1.45)).toBeGreaterThanOrEqual(84);
    expect(computePerchY(200, -5, true, false, 1)).toBe(195);
    expect(computePerchY(300, -5, true, true, 1)).toBe(384);
  });

  it("handles top-tight real macOS windows without blocking upward snap or false-snapping downward", () => {
    const macMax = { x: 0, y: 30, w: 1280, h: 770 };
    expect(shouldBreakLink({ b: macMax, grabY: 62, clientX: 400, clientY: 32 }).broke).toBe(true);
    expect(shouldBreakLink({ b: macMax, grabY: 90, clientX: 400, clientY: 185 }).broke).toBe(false);
    expect(shouldBreakLink({ b: macMax, grabY: 90, clientX: 400, clientY: 205 }).broke).toBe(true);
    const nearTop = { x: 100, y: 60, w: 800, h: 600 };
    expect(shouldBreakLink({ b: nearTop, grabY: 90, clientX: 400, clientY: 195 }).broke).toBe(false);
    expect(shouldBreakLink({ b: nearTop, grabY: 160, clientX: 400, clientY: 160 - SNAP_LIFT }).broke).toBe(true);
    expect(shouldBreakLink({ b: nearTop, grabY: 160, clientX: 400, clientY: 160 - SNAP_LIFT + 1 }).near).toBe(true);
  });

  it("blocks Escape during IME composition, defaultPrevented, or open UI blockers", () => {
    expect(isEscapeBlockedByUi({ key: "Enter", defaultPrevented: false, isComposing: false }, () => false)).toBe(true);
    expect(isEscapeBlockedByUi({ key: "Escape", defaultPrevented: true, isComposing: false }, () => false)).toBe(true);
    expect(isEscapeBlockedByUi({ key: "Escape", defaultPrevented: false, isComposing: true }, () => false)).toBe(true);
    expect(isEscapeBlockedByUi({ key: "Escape", defaultPrevented: false, isComposing: false }, () => true)).toBe(true);
    expect(isEscapeBlockedByUi({ key: "Escape", defaultPrevented: false, isComposing: false }, () => false)).toBe(false);
  });

  it("clamps perched Trait inside viewport bounds across 1280->420 resizes and zooms", () => {
    const offLeft = clampPerchToViewport(-524, 80, 420, 844, 1, true);
    expect(offLeft.x - 36).toBeGreaterThanOrEqual(12);
    expect(offLeft.y).toBeGreaterThanOrEqual(72);

    const offRight = clampPerchToViewport(960, 1000, 420, 844, 1.45, true);
    expect(offRight.x + 49).toBeLessThanOrEqual(408);
    expect(offRight.y).toBeLessThanOrEqual(832);

    const mid = clampPerchToViewport(210, 120, 420, 844, 0.7, false);
    expect(mid).toEqual({ x: 210, y: 120 });

    const nonFinite = clampPerchToViewport(Number.NaN, Number.NaN, 420, 844, 1, true);
    expect(nonFinite).toEqual({ x: 210, y: 72 });
  });

  it("never latches a window that was blocked during the same drag", () => {
    expect(latchWindow(null, "a", "a")).toBeNull();
    expect(latchWindow("a", "b", "a")).toBe("b");
    expect(latchWindow(null, "b", "a")).toBe("b");
  });
});

describe("linkDom: layer-offset memoization, ring reset, and viewport hint clamp", () => {
  it("translates svg and ring on GPU without resizing on pure position or layer shifts", () => {
    const refs = makeDomRefs();
    let resizes = 0;
    const entry: SkinEntry = {
      id: "real-1",
      el: null,
      s: { resize: () => { resizes += 1; } } as unknown as SkinEntry["s"],
      base: { x: 100, y: 120, w: 500, h: 400 },
      sizeKey: "",
      posKey: "",
    };
    const realWin: LinkWindow = { id: "real-1", el: null, title: "Notes", z: 9, radius: 10, rect: entry.base, kind: "real" };
    syncSkinGeometry(entry, refs, { x: 0, y: 0 }, realWin);
    expect(refs.svg?.style.translate).toBe("40.0px 10.0px");
    expect(refs.ring?.style.translate).toBe("100.0px 120.0px");
    expect(refs.svg?.style.left).toBeUndefined();
    expect(refs.svg?.style.top).toBeUndefined();
    expect(refs.ring?.style.left).toBeUndefined();
    expect(refs.ring?.style.top).toBeUndefined();
    expect(resizes).toBe(1);

    // Pure layer shift updates translate only; LiquidSkin.resize is skipped.
    syncSkinGeometry(entry, refs, { x: 20, y: 10 }, realWin);
    expect(refs.svg?.style.translate).toBe("20.0px 0.0px");
    expect(refs.ring?.style.translate).toBe("80.0px 110.0px");
    expect(resizes).toBe(1);

    // Pure window position shift updates translate only; LiquidSkin.resize stays at 1.
    entry.base = { x: 140, y: 150, w: 500, h: 400 };
    syncSkinGeometry(entry, refs, { x: 20, y: 10 }, { ...realWin, rect: entry.base });
    expect(refs.svg?.style.translate).toBe("60.0px 30.0px");
    expect(refs.ring?.style.translate).toBe("120.0px 140.0px");
    expect(resizes).toBe(1);

    // Resize triggers LiquidSkin.resize and updates width/height.
    entry.base = { x: 140, y: 150, w: 540, h: 420 };
    syncSkinGeometry(entry, refs, { x: 20, y: 10 }, { ...realWin, rect: entry.base });
    expect(refs.svg?.style.width).toBe("660px");
    expect(refs.ring?.style.width).toBe("540px");
    expect(resizes).toBe(2);

    // Switching to a DOM window clears ring translate and phase, and resizes once.
    const domWin: LinkWindow = { id: "chrome", el: {} as HTMLElement, title: "Chrome", z: 12, radius: 12, rect: entry.base, kind: "dom" };
    if (refs.ring) refs.ring.dataset.phase = "linked";
    syncSkinGeometry(entry, refs, { x: 20, y: 10 }, domWin);
    expect(refs.ring?.style.translate).toBe("");
    expect(refs.ring?.style.width).toBe("");
    expect(refs.ring?.style.height).toBe("");
    expect(refs.ring?.style.borderRadius).toBe("");
    expect(refs.ring?.style.zIndex).toBe("");
    expect(refs.ring?.dataset.phase).toBe("");
    expect(resizes).toBe(3);
  });

  it("clamps placeLinkHint inside the viewport and clears data-show on clearLinkHint", () => {
    (globalThis as { window?: unknown }).window = { innerWidth: 800, innerHeight: 600 };
    const refs = makeDomRefs();
    if (refs.hint) refs.hint.dataset.show = "";
    placeLinkHint(refs.hint, { x: 0, y: 0 }, { x: 760, y: -20, w: 500, h: 400 }, 20, 9);
    expect(Number.parseFloat(refs.hint?.style.translate ?? "0")).toBeLessThanOrEqual(632);
    expect(Number.parseFloat((refs.hint?.style.translate ?? "0 0").split(" ")[1] ?? "0")).toBeGreaterThanOrEqual(12);
    clearLinkHint(refs.hint);
    expect(refs.hint?.dataset.show).toBeUndefined();
  });
});

describe("LinkLayer portal stacking regression", () => {
  it("keeps data-link-portal at zIndex 140 above wd-stage (60) / OpenUI (72) / closed dock (90)", () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), "src/desktop/link/LinkLayer.tsx"), "utf8");
    const portalIdx = src.indexOf('data-link-portal="true"');
    expect(portalIdx).toBeGreaterThan(-1);
    const snippet = src.slice(portalIdx, portalIdx + 220);
    expect(snippet).toContain('position: "fixed"');
    expect(snippet).toContain("zIndex: 140");
    expect(snippet).toContain('pointerEvents: "none"');
  });
});
