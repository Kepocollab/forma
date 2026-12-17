import { describe, expect, it } from "vitest";
import { dropLinks, HOLD, overSurface, REACH_ABOVE, REACH_BELOW, REACH_SIDE } from "./linkZone";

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
    expect(dropLinks(false, 0.5, true)).toBe(false);
    expect(dropLinks(true, 20, false)).toBe(false);
  });
});
