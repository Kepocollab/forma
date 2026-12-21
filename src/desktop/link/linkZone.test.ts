import { describe, expect, it } from "vitest";
import { dropLinks, HOLD, latchWindow, latchX, overSurface, REACH_ABOVE, REACH_BELOW, REACH_SIDE, VISIBLE_SWELL } from "./linkZone";

const box = { x: 100, y: 200, w: 600, h: 380 };

describe("link zone: what swells is what links", () => {
  it("is the top surface, not the window body", () => {
    expect(overSurface({ x: 400, y: 200 - 60 }, box, false)).toBe(true);
    expect(overSurface({ x: 400, y: 200 + 20 }, box, false)).toBe(true);
    expect(overSurface({ x: 400, y: 200 + REACH_BELOW + 1 }, box, false)).toBe(false);
    expect(overSurface({ x: 400, y: 450 }, box, false)).toBe(false);
    expect(overSurface({ x: 400, y: 200 - REACH_ABOVE - 1 }, box, false)).toBe(false);
  });

  it("forgives the corners and holds once swelling (no flicker)", () => {
    expect(overSurface({ x: 100 - REACH_SIDE + 2, y: 190 }, box, false)).toBe(true);
    const edge = { x: 400, y: 200 + REACH_BELOW + HOLD / 2 };
    expect(overSurface(edge, box, false)).toBe(false);
    expect(overSurface(edge, box, true)).toBe(true);
  });

  it("a drop links while the swell is up or still visible, never right after a pull-off", () => {
    expect(dropLinks(true, 9, true)).toBe(true);
    expect(dropLinks(false, 6, true)).toBe(true);
    expect(dropLinks(false, VISIBLE_SWELL, true)).toBe(false);
    expect(dropLinks(false, VISIBLE_SWELL + 0.01, true)).toBe(true);
    expect(dropLinks(false, 0.5, true)).toBe(false);
    expect(dropLinks(true, 20, false)).toBe(false);
  });

  it("tracks the current candidate continuously without locking onto an abandoned window", () => {
    expect(latchWindow(null, "a", null)).toBe("a");
    expect(latchWindow("a", "b", null)).toBe("b");
    expect(latchWindow("a", null, null)).toBeNull();
    expect(latchWindow("a", "a", "a")).toBeNull();
    expect(latchWindow(null, "a", "a")).toBeNull();
    expect(latchWindow("a", "b", "a")).toBe("b");
  });

  it("lands a latched drop at the pointer x kept on the window", () => {
    expect(latchX(250, box)).toBe(250);
    expect(latchX(20, box)).toBe(100);
    expect(latchX(900, box)).toBe(700);
    expect(latchX(Number.NaN, box)).toBe(100);
    expect(latchX(250, { x: 100, y: 0, w: 0, h: 0 })).toBe(100);
  });

  it("handles windows positioned near or above the top viewport edge", () => {
    const topWin = { x: 0, y: -20, w: 800, h: 600 };
    expect(overSurface({ x: 400, y: 10 }, topWin, false)).toBe(true);
    expect(overSurface({ x: 400, y: 15 }, topWin, false)).toBe(false);
    expect(overSurface({ x: 400, y: 20 }, topWin, true)).toBe(true);
  });
});
