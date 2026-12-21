import { afterEach, describe, expect, it, vi } from "vitest";
import {
  armLasso,
  disarmLasso,
  emitLassoArmedChange,
  isLassoShortcut,
  subscribeLassoEvents,
} from "./lassoEvents";
import {
  clampRectToViewport,
  computeLassoBounds,
  computeLassoSurfacePlacement,
  doubleLassoWirePath,
  isValidLassoGesture,
  organicOvalPath,
  rectIntersectionArea,
  rectIntersectionRatio,
  sampleCubicBezier,
  shiftRectIntoSafeBounds,
} from "./lassoGeometry";
import { LASSO_MIN_INTERSECTION, type LassoPoint, type LassoRect } from "./lassoTypes";
import { clampLassoSize, filterLassoHeaderBadge } from "./useLassoSurfaceResize";

const pt = (x: number, y: number, t = 0): LassoPoint => ({ x, y, t, w: 3 });

function makeLoop(x: number, y: number, w: number, h: number): LassoPoint[] {
  return [pt(x, y, 0), pt(x + w, y, 10), pt(x + w, y + h, 20), pt(x, y + h, 30), pt(x, y, 40)];
}

function makeKeyEvent(init: {
  key: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): KeyboardEvent {
  return {
    key: init.key,
    code: init.code ?? "",
    metaKey: Boolean(init.metaKey),
    ctrlKey: Boolean(init.ctrlKey),
    shiftKey: Boolean(init.shiftKey),
    altKey: Boolean(init.altKey),
  } as KeyboardEvent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lassoGeometry: bounds, gesture validation & 20% intersection", () => {
  it("computes tight bounds and rejects empty or non-finite point lists", () => {
    expect(computeLassoBounds([])).toBeNull();
    expect(computeLassoBounds([{ x: Number.NaN, y: 10 }])).toBeNull();
    expect(computeLassoBounds([pt(12, 30), pt(112, 85), pt(45, 20)])).toEqual({
      x: 12,
      y: 20,
      w: 100,
      h: 65,
    });
  });

  it("rejects micro-scribbles (< 24px span or short perimeter) and accepts real loops", () => {
    expect(isValidLassoGesture([pt(0, 0), pt(40, 40)])).toBe(false);
    expect(isValidLassoGesture(makeLoop(10, 10, 23, 40))).toBe(false);
    expect(isValidLassoGesture(makeLoop(10, 10, 40, 23))).toBe(false);
    expect(isValidLassoGesture(makeLoop(10, 10, 10, 10))).toBe(false);
    // 3 points forming a 24x24 L-bend have perimeter 48 < 72 -> rejected as accidental tap/scratch.
    expect(isValidLassoGesture([pt(0, 0), pt(24, 0), pt(24, 24)])).toBe(false);
    expect(isValidLassoGesture(makeLoop(10, 10, 24, 24))).toBe(true);
    expect(isValidLassoGesture(makeLoop(100, 120, 180, 90))).toBe(true);
  });

  it("enforces exact >= 20% intersection ratio (19% rejected, 20% accepted)", () => {
    const block: LassoRect = { x: 100, y: 100, w: 100, h: 100 };
    const ratio19 = rectIntersectionRatio(block, { x: 181, y: 100, w: 100, h: 100 });
    const ratio20 = rectIntersectionRatio(block, { x: 180, y: 100, w: 100, h: 100 });
    expect(ratio19).toBeCloseTo(0.19, 6);
    expect(ratio19 < LASSO_MIN_INTERSECTION).toBe(true);
    expect(ratio20).toBeCloseTo(0.2, 6);
    expect(ratio20 >= LASSO_MIN_INTERSECTION).toBe(true);
    expect(rectIntersectionRatio(block, { x: 300, y: 300, w: 50, h: 50 })).toBe(0);
    expect(rectIntersectionRatio({ x: 0, y: 0, w: 0, h: 10 }, block)).toBe(0);
  });
});

describe("lassoGeometry: SVG oval, Double Lasso wire & 0-px occlusion placement", () => {
  it("builds closed organic oval paths and viewport-bounded Double Lasso cubic wires", () => {
    const rectA: LassoRect = { x: 40, y: 120, w: 220, h: 140 };
    const rectB: LassoRect = { x: 980, y: 420, w: 260, h: 150 };
    const oval = organicOvalPath(rectA, 6);
    expect(oval.startsWith("M ")).toBe(true);
    expect(oval.endsWith("Z")).toBe(true);
    expect(oval.match(/\bC\b/g)?.length).toBe(4);

    const wire = doubleLassoWirePath(rectA, rectB, 1280, 800);
    expect(wire.startsWith("M ")).toBe(true);
    expect(wire.includes(" C ")).toBe(true);
    const nums = wire.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    expect(nums.length).toBe(8);
    for (let i = 0; i < nums.length; i += 2) {
      expect(nums[i]!).toBeGreaterThanOrEqual(0);
      expect(nums[i]!).toBeLessThanOrEqual(1280);
      expect(nums[i + 1]!).toBeGreaterThanOrEqual(0);
      expect(nums[i + 1]!).toBeLessThanOrEqual(800);
    }
    const mid = sampleCubicBezier({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 150, y: 100 }, { x: 200, y: 0 }, 0.5);
    expect(mid.x).toBeCloseTo(100, 4);
    expect(mid.y).toBeCloseTo(75, 4);
    expect(clampRectToViewport({ x: -20, y: -10, w: 2000, h: 1200 }, { vw: 1280, vh: 800 }, 10)).toEqual({
      x: 10,
      y: 10,
      w: 1260,
      h: 780,
    });
  });

  it("places surfaces with 0 px occlusion across 1440x900, 1280x800, and 420x844 mobile", () => {
    const panel = { w: 420, h: 360 };
    // 1440x900: target on left -> right placement, clear of TopBar & WindowsTaskbar.
    const tLeft: LassoRect = { x: 120, y: 140, w: 300, h: 220 };
    const pRight = computeLassoSurfacePlacement(tLeft, panel, { vw: 1440, vh: 900 });
    expect(pRight.side).toBe("right");
    expect(pRight.occluded).toBe(false);
    expect(rectIntersectionArea(pRight, tLeft)).toBe(0);
    expect(pRight.y).toBeGreaterThanOrEqual(58);
    expect(pRight.y + pRight.h).toBeLessThanOrEqual(900 - 66);

    // 1440x900: target on right -> flips cleanly to left with 0 px overlap.
    const tRight: LassoRect = { x: 1020, y: 160, w: 340, h: 240 };
    const pLeft = computeLassoSurfacePlacement(tRight, panel, { vw: 1440, vh: 900 });
    expect(pLeft.side).toBe("left");
    expect(pLeft.occluded).toBe(false);
    expect(rectIntersectionArea(pLeft, tRight)).toBe(0);

    // 1280x800: wide target + NativeDock obstacle -> places below/above with 0 px occlusion.
    const tWide: LassoRect = { x: 180, y: 90, w: 920, h: 200 };
    const nativeDock: LassoRect = { x: 1180, y: 680, w: 80, h: 80 };
    const p1280 = computeLassoSurfacePlacement(tWide, { w: 420, h: 300 }, { vw: 1280, vh: 800 }, { obstacles: [nativeDock] });
    expect(p1280.occluded).toBe(false);
    expect(rectIntersectionArea(p1280, tWide)).toBe(0);
    expect(rectIntersectionArea(p1280, nativeDock)).toBe(0);

    // 420x844 mobile: bottom-sheet mode with 0 px occlusion for upper and lower targets.
    const tMobTop: LassoRect = { x: 24, y: 96, w: 372, h: 160 };
    const pMobTop = computeLassoSurfacePlacement(tMobTop, { w: 400, h: 340 }, { vw: 420, vh: 844 });
    expect(pMobTop.side).toBe("sheet");
    expect(pMobTop.occluded).toBe(false);
    expect(rectIntersectionArea(pMobTop, tMobTop)).toBe(0);
    expect(pMobTop.x + pMobTop.w).toBeLessThanOrEqual(420);

    const tMobBot: LassoRect = { x: 24, y: 580, w: 372, h: 180 };
    const pMobBot = computeLassoSurfacePlacement(tMobBot, { w: 400, h: 340 }, { vw: 420, vh: 844 });
    expect(pMobBot.side).toBe("sheet");
    expect(pMobBot.occluded).toBe(false);
    expect(rectIntersectionArea(pMobBot, tMobBot)).toBe(0);
  });

  it("requires >= 200px top/bottom slots (no 50px rail overflow) and shifts resized rects inside safe bounds", () => {
    // Wide band leaving only 170px above & 170px below: must NOT pick a cramped <200px top/bottom slot.
    const tCramped: LassoRect = { x: 40, y: 244, w: 1200, h: 304 };
    const pCramped = computeLassoSurfacePlacement(tCramped, { w: 440, h: 360 }, { vw: 1280, vh: 800 }, { top: 58, bottom: 66, left: 16, right: 16 });
    expect(pCramped.h).toBeGreaterThanOrEqual(200);

    // Wide band leaving 240px below -> clean bottom slot >= 200px with 0 px occlusion.
    const tRoomy: LassoRect = { x: 40, y: 90, w: 1200, h: 380 };
    const pRoomy = computeLassoSurfacePlacement(tRoomy, { w: 440, h: 360 }, { vw: 1280, vh: 800 }, { top: 58, bottom: 66, left: 16, right: 16 });
    expect(pRoomy.side).toBe("bottom");
    expect(pRoomy.h).toBeGreaterThanOrEqual(200);
    expect(pRoomy.occluded).toBe(false);

    // shiftRectIntoSafeBounds keeps resized/dragged cards clear of TopBar (top=62) and taskbar+rail (bottom=106).
    expect(
      shiftRectIntoSafeBounds({ x: 960, y: 520, w: 440, h: 380 }, { vw: 1000, vh: 700 }, { top: 62, bottom: 106, left: 12, right: 12 }),
    ).toEqual({ x: 548, y: 214 });
    expect(
      shiftRectIntoSafeBounds({ x: -24, y: 8, w: 440, h: 380 }, { vw: 1000, vh: 700 }, { top: 62, bottom: 106, left: 12, right: 12 }),
    ).toEqual({ x: 12, y: 62 });
    expect(
      shiftRectIntoSafeBounds({ x: 200, y: 200, w: 800, h: 700 }, { vw: 680, vh: 600 }, { top: 62, bottom: 106, left: 12, right: 12 }),
    ).toEqual({ x: 12, y: 62 });
  });

  it("avoids cramped <360px side placements when bottom/top offers full width, while preserving 0px occlusion fallback", () => {
    // 1280x800: target leaves 300px on right and 290px on left (<360px), but 320px below at full 496px width.
    const tMidWide: LassoRect = { x: 320, y: 90, w: 640, h: 280 };
    const pBottom = computeLassoSurfacePlacement(tMidWide, { w: 496, h: 460 }, { vw: 1280, vh: 800 }, { top: 62, bottom: 66, left: 16, right: 16 });
    expect(pBottom.side).toBe("bottom");
    expect(pBottom.w).toBe(496);
    expect(pBottom.occluded).toBe(false);
    expect(rectIntersectionArea(pBottom, tMidWide)).toBe(0);

    // 1280x800: tall target leaves <200px top/bottom, but 280px on right -> must keep 0px occlusion narrow side fallback.
    const tTallMid: LassoRect = { x: 320, y: 120, w: 640, h: 520 };
    const pSideFallback = computeLassoSurfacePlacement(tTallMid, { w: 496, h: 460 }, { vw: 1280, vh: 800 }, { top: 62, bottom: 66, left: 16, right: 16 });
    expect(pSideFallback.side).toBe("right");
    expect(pSideFallback.w).toBeGreaterThanOrEqual(220);
    expect(pSideFallback.w).toBeLessThan(360);
    expect(pSideFallback.occluded).toBe(false);
    expect(rectIntersectionArea(pSideFallback, tTallMid)).toBe(0);

    // Resize bounds & noisy header badge suppression.
    expect(clampLassoSize({ w: 200, h: 120 }, { vw: 1280, vh: 800 }, 62, 66, 40)).toEqual({ w: 360, h: 260 });
    expect(clampLassoSize({ w: 980, h: 900 }, { vw: 1280, vh: 800 }, 62, 66, 40)).toEqual({ w: 760, h: 632 });
    expect(filterLassoHeaderBadge("Preview")).toBe("");
    expect(filterLassoHeaderBadge("Aperçu")).toBe("");
    expect(filterLassoHeaderBadge("Table")).toBe("");
    expect(filterLassoHeaderBadge("1 block")).toBe("");
    expect(filterLassoHeaderBadge("2 options")).toBe("");
    expect(filterLassoHeaderBadge("3 postes")).toBe("3 postes");
  });
});

describe("lassoEvents: Cmd+Shift+L / Ctrl+Shift+L shortcut & typed bus", () => {
  it("matches Cmd+Shift+L (Mac) and Ctrl+Shift+L (Win/Linux) and rejects Option+Space", () => {
    expect(isLassoShortcut(makeKeyEvent({ key: "L", code: "KeyL", metaKey: true, shiftKey: true }), "MacIntel")).toBe(true);
    expect(isLassoShortcut(makeKeyEvent({ key: "l", code: "KeyL", ctrlKey: true, shiftKey: true }), "MacIntel")).toBe(false);
    expect(isLassoShortcut(makeKeyEvent({ key: "L", code: "KeyL", ctrlKey: true, shiftKey: true }), "Win32")).toBe(true);
    expect(isLassoShortcut(makeKeyEvent({ key: "L", code: "KeyL", metaKey: true, shiftKey: true }), "Win32")).toBe(false);
    expect(isLassoShortcut(makeKeyEvent({ key: " ", code: "Space", altKey: true }), "MacIntel")).toBe(false);
    expect(isLassoShortcut(makeKeyEvent({ key: "L", code: "KeyL", metaKey: true, shiftKey: true, altKey: true }), "MacIntel")).toBe(false);
  });

  it("delivers arm, disarm, and armed-change events and unsubscribes cleanly", () => {
    const bus = new EventTarget();
    vi.stubGlobal("window", bus);
    const seen: string[] = [];
    const off = subscribeLassoEvents({
      onArm: (d) => seen.push(`arm:${d.source}:${Boolean(d.cross)}`),
      onDisarm: (d) => seen.push(`disarm:${d.reason ?? ""}`),
      onArmedChange: (d) => seen.push(`armed:${d.armed}`),
    });
    armLasso("shortcut", { cross: true });
    emitLassoArmedChange(true, { source: "shortcut", cross: true });
    disarmLasso("escape");
    off();
    armLasso("native-dock");
    expect(seen).toEqual(["arm:shortcut:true", "armed:true", "disarm:escape"]);
  });
});
