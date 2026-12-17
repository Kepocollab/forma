import { describe, expect, it } from "vitest";
import { cardPlace, dockPlace, markKind, markLayout, PIN, type Box } from "./repereGeometry";

const W: Box = { x: 100, y: 100, w: 500, h: 360 };
const screen = { vw: 1440, vh: 900, bottom: 852 };
const inside = (p: { x: number; y: number }) => p.x >= W.x && p.x + PIN <= W.x + W.w && p.y >= W.y && p.y + PIN <= W.y + W.h;

describe("repère geometry", () => {
  it("names the place from its shape", () => {
    expect(markKind(true, W, W, false)).toBe("win");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 24 }, W, false)).toBe("line");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 70 }, W, false)).toBe("zone");
    expect(markKind(false, { x: 110, y: 200, w: 120, h: 30 }, W, false)).toBe("el");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 30 }, W, true)).toBe("el");
  });

  it("keeps every pin inside its window, and never puts a corner pin on whole-window marks", () => {
    const rects: Box[] = [{ x: 96, y: 140, w: 510, h: 20 }, { x: 560, y: 450, w: 60, h: 30 }, { x: 101, y: 135, w: 40, h: 20 }, { x: 102, y: 300, w: 496, h: 90 }];
    for (const r of rects) for (const kind of ["line", "zone", "el"] as const) {
      const p = markLayout(kind, r, W).pin;
      expect(p !== null && inside(p)).toBe(true);
    }
    expect(markLayout("win", W, W)).toEqual({ kind: "win", mark: null, pin: null, edge: null });
  });

  it("waits at the edge for a place scrolled out of the window", () => {
    const up = markLayout("line", { x: 110, y: 20, w: 480, h: 24 }, W);
    const down = markLayout("zone", { x: 110, y: 700, w: 480, h: 80 }, W);
    expect(up).toMatchObject({ edge: "up", mark: null });
    expect(down).toMatchObject({ edge: "down", mark: null });
    expect(up.pin !== null && down.pin !== null && inside(up.pin) && inside(down.pin)).toBe(true);
  });

  it("clips a mark to the window", () => {
    const m = markLayout("el", { x: 80, y: 120, w: 600, h: 400 }, W).mark;
    expect(m && m.x >= W.x && m.x + m.w <= W.x + W.w && m.y >= W.y && m.y + m.h <= W.y + W.h).toBe(true);
  });

  it("puts the card beside the window, then left, then over it, never off screen", () => {
    const a: Box = { x: 140, y: 200, w: 100, h: 30 };
    const dock = dockPlace(W, screen);
    expect(cardPlace(W, a, 180, dock, screen).side).toBe("right");
    const atRight = { ...W, x: 1100 };
    expect(cardPlace(atRight, { ...a, x: 1140 }, 180, dockPlace(atRight, screen), screen).side).toBe("left");
    const wide = { x: 40, y: 60, w: 1360, h: 700 };
    const wd = dockPlace(wide, screen);
    for (const anchor of [{ x: 900, y: 600, w: 200, h: 40 }, { x: 100, y: 120, w: 200, h: 40 }, { x: 600, y: 380, w: 300, h: 60 }]) {
      const c = cardPlace(wide, anchor, 260, wd, screen);
      expect(c.side).toBe("over");
      expect(c.x >= 12 && c.x + c.w <= screen.vw - 12 && c.y >= 12 && c.y + 260 <= screen.bottom - 8).toBe(true);
      const hides = c.x < anchor.x + anchor.w && c.x + c.w > anchor.x && c.y < anchor.y + anchor.h && c.y + 260 > anchor.y;
      expect(hides).toBe(false);
    }
  });

  it("attaches the linked bar right next to Trait (above or beside, never detached at the bottom)", () => {
    const perched: Box = { x: 420, y: 120, w: 60, h: 60 };
    const above = dockPlace(W, screen, perched, 1);
    expect(above.y + above.h).toBeLessThanOrEqual(perched.y);
    const high: Box = { x: 700, y: 18, w: 60, h: 60 };
    const beside = dockPlace({ x: 0, y: 0, w: screen.vw, h: screen.bottom }, screen, high, 0.8);
    expect(beside.y).toBeLessThan(120);
    expect(beside.x + beside.w * (1 + 0.8) / 2).toBeLessThanOrEqual(high.x);
    const phone = { vw: 390, vh: 844, bottom: 796 };
    const pd = dockPlace({ x: 0, y: 80, w: 390, h: 500 }, phone);
    expect(pd).toMatchObject({ x: 12, w: 366 });
    expect(cardPlace({ x: 0, y: 80, w: 390, h: 500 }, { x: 10, y: 200, w: 50, h: 20 }, 200, pd, phone)).toMatchObject({ side: "sheet", w: 366 });
  });

  it("clamps pins at the right edge when content scrolls far above or below", () => {
    for (const kind of ["line", "zone", "el"] as const) {
      const above = markLayout(kind, { x: 110, y: -4000, w: 480, h: 24 }, W);
      const below = markLayout(kind, { x: 110, y: 4000, w: 480, h: 24 }, W);
      expect(above).toMatchObject({ edge: "up", mark: null });
      expect(below).toMatchObject({ edge: "down", mark: null });
      expect(above.pin !== null && below.pin !== null && inside(above.pin) && inside(below.pin)).toBe(true);
      expect(above.pin!.y).toBeGreaterThanOrEqual(W.y);
      expect(above.pin!.y).toBeLessThan(W.y + 60);
      expect(below.pin!.y).toBeGreaterThan(W.y + W.h - PIN - 12);
      expect(below.pin!.y + PIN).toBeLessThanOrEqual(W.y + W.h);
      expect(above.pin!.x).toBe(below.pin!.x);
      expect(above.pin!.x + PIN).toBeLessThanOrEqual(W.x + W.w);
    }
    const chromeUp = markLayout("el", { x: 110, y: -400, w: 200, h: 100 }, W, 92);
    expect(chromeUp.edge).toBe("up");
    expect(chromeUp.pin!.y).toBeGreaterThanOrEqual(W.y + 92);
    // Wide single-line block ending well before window right edge: pin hugs end of text, not far-right margin.
    const wideLine = markLayout("line", { x: 120, y: 200, w: 300, h: 20 }, { x: 100, y: 100, w: 900, h: 500 });
    expect(wideLine.pin!.x).toBeLessThan(460);
    // Card avoids visible pins in "over" mode when another corner is free.
    const max: Box = { x: 0, y: 0, w: screen.vw, h: screen.bottom };
    const dock = dockPlace(max, screen, { x: 700, y: 24, w: 60, h: 60 }, 1);
    const avoided = cardPlace(max, { x: 80, y: 200, w: 200, h: 40 }, 180, dock, screen, [{ x: 1260, y: 700 }]);
    expect(avoided.x).toBeLessThan(400);
  });

  it("places the bar next to Trait and card cleanly on a maximized window", () => {
    const max: Box = { x: 0, y: 0, w: screen.vw, h: screen.bottom };
    const trait: Box = { x: 700, y: 24, w: 60, h: 60 };
    const dock = dockPlace(max, screen, trait, 1);
    expect(dock.y).toBeLessThan(120);
    expect(dock.x + dock.w).toBeLessThanOrEqual(trait.x);
    const anchors: Box[] = [
      { x: 80, y: 180, w: 520, h: 28 },
      { x: 1080, y: 520, w: 240, h: 36 },
      { x: 100, y: 560, w: 900, h: 80 },
    ];
    for (const anchor of anchors) {
      const c = cardPlace(max, anchor, 200, dock, screen);
      expect(c.side).toBe("over");
      expect(c.x >= 12 && c.x + c.w <= screen.vw - 12 && c.y >= 12 && c.y + 200 <= screen.bottom - 8).toBe(true);
      const hides = c.x < anchor.x + anchor.w && c.x + c.w > anchor.x && c.y < anchor.y + anchor.h && c.y + 200 > anchor.y;
      expect(hides).toBe(false);
    }
  });
});
