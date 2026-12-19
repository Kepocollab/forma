import { describe, expect, it } from "vitest";
import { computeDesktopSlot, computeReflowRow, type Rect, type SafeRect } from "./desktopCanvasLayout";

const SAFE_1440: SafeRect = { left: 108, top: 16, right: 1424, bottom: 834 };
const SAFE_1280: SafeRect = { left: 108, top: 16, right: 1264, bottom: 734 };
const SAFE_MOBILE: SafeRect = { left: 14, top: 16, right: 404, bottom: 778 };

const toRect = (p: { x: number; y: number }, w: number, h: number): Rect => ({
  left: p.x, top: p.y, right: p.x + w, bottom: p.y + h, weight: 8,
});

const strictOverlap = (a: Rect, b: Rect): number => {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
};

const inBounds = (r: Rect, safe: SafeRect): boolean =>
  r.left >= safe.left && r.top >= safe.top && r.right <= safe.right && r.bottom <= safe.bottom;

describe("desktopCanvasLayout", () => {
  it("centers the first widget inside safe bounds at 1440x900 and 1280x800", () => {
    const p1440 = computeDesktopSlot({ w: 500, h: 400 }, [], SAFE_1440, 0);
    expect(p1440).toEqual({ x: 516, y: 225 });
    expect(inBounds(toRect(p1440, 500, 400), SAFE_1440)).toBe(true);

    const p1280 = computeDesktopSlot({ w: 500, h: 400 }, [], SAFE_1280, 0);
    expect(p1280).toEqual({ x: 436, y: 175 });
    expect(inBounds(toRect(p1280, 500, 400), SAFE_1280)).toBe(true);
  });

  it("places two wide 500px widgets side-by-side with 0px overlap and 24px gap at 1440x900 and 1280x800", () => {
    for (const safe of [SAFE_1440, SAFE_1280]) {
      const row = computeReflowRow([{ w: 500, h: 400 }, { w: 500, h: 400 }], safe);
      expect(row).not.toBeNull();
      const [p1, p2] = row!;
      const r1 = toRect(p1!, 500, 400), r2 = toRect(p2!, 500, 400);
      expect(inBounds(r1, safe)).toBe(true);
      expect(inBounds(r2, safe)).toBe(true);
      expect(strictOverlap(r1, r2)).toBe(0);
      expect(r2.left - r1.right).toBe(24);
      const slot2 = computeDesktopSlot({ w: 500, h: 400 }, [r1], safe, 1);
      expect(strictOverlap(r1, toRect(slot2, 500, 400))).toBe(0);
      expect(slot2.x - r1.right).toBe(24);
    }
  });

  it("centers 3 fitting widgets with 0px overlap and blocks reflow when hitting an external obstacle", () => {
    const row = computeReflowRow([{ w: 380, h: 320 }, { w: 380, h: 320 }, { w: 380, h: 320 }], SAFE_1440);
    expect(row).not.toBeNull();
    const rects = row!.map((p) => toRect(p, 380, 320));
    expect(strictOverlap(rects[0]!, rects[1]!)).toBe(0);
    expect(strictOverlap(rects[1]!, rects[2]!)).toBe(0);
    expect(rects[1]!.left - rects[0]!.right).toBe(24);
    expect(rects[2]!.left - rects[1]!.right).toBe(24);

    const blocked = computeReflowRow([{ w: 500, h: 400 }, { w: 500, h: 400 }], SAFE_1280, [
      { left: 200, top: 180, right: 360, bottom: 320, weight: 12 },
    ]);
    expect(blocked).toBeNull();
  });

  it("cascades 3rd and 4th wide widgets diagonally with >= 28px origin separation (never stacking)", () => {
    const row = computeReflowRow([{ w: 500, h: 400 }, { w: 500, h: 400 }], SAFE_1280)!;
    const placed: Rect[] = row.map((p) => toRect(p, 500, 400));

    const p3 = computeDesktopSlot({ w: 500, h: 400 }, placed, SAFE_1280, 2);
    const r3 = toRect(p3, 500, 400);
    expect(inBounds(r3, SAFE_1280)).toBe(true);
    expect(p3).toEqual({ x: placed[1]!.left + 44, y: placed[1]!.top + 38 });
    for (const r of placed) expect(Math.hypot(p3.x - r.left, p3.y - r.top)).toBeGreaterThanOrEqual(28);
    placed.push(r3);

    const p4 = computeDesktopSlot({ w: 500, h: 400 }, placed, SAFE_1280, 3);
    const r4 = toRect(p4, 500, 400);
    expect(inBounds(r4, SAFE_1280)).toBe(true);
    for (const r of placed) expect(Math.hypot(p4.x - r.left, p4.y - r.top)).toBeGreaterThanOrEqual(28);
  });

  it("keeps mobile 420x844 placements in bounds with >= 28px origin separation", () => {
    expect(computeReflowRow([{ w: 360, h: 320 }, { w: 360, h: 320 }], SAFE_MOBILE)).toBeNull();
    const placed: Rect[] = [];
    for (let i = 0; i < 4; i += 1) {
      const size = { w: 360, h: 320 };
      const p = computeDesktopSlot(size, placed, SAFE_MOBILE, i);
      const r = toRect(p, size.w, size.h);
      expect(inBounds(r, SAFE_MOBILE)).toBe(true);
      for (const prev of placed) expect(Math.hypot(p.x - prev.left, p.y - prev.top)).toBeGreaterThanOrEqual(28);
      placed.push(r);
    }
  });
});
