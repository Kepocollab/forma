import { afterEach, describe, expect, it } from "vitest";
import { BURN_TAIL } from "./burnPlan";
import { sampleFieldMax } from "./burnField";
import {
  cachedGeometry, clearGeometryCache, computeGeometry, geometryKey, prepareGeometry,
  type BurnGeometryRequest,
} from "./burnCache";

const base: BurnGeometryRequest = {
  x: 344, y: 244, width: 400, height: 300, twin: true, clipActive: true, cell: 22, seed: 2.75,
};

afterEach(() => clearGeometryCache());

describe("burn geometry cache", () => {
  it("prepares once and reuses the identical plan, grid and target for the same request", () => {
    const first = prepareGeometry(base);
    expect(first.grid).not.toBeNull();
    expect(first.to).toBeCloseTo((first.grid?.max ?? 0) + BURN_TAIL, 6);
    expect(cachedGeometry(base)).toBe(first);
    // Same key ignores a fresh seed: the prepared plan stays byte-identical.
    const again = prepareGeometry({ ...base, seed: 8.5 });
    expect(again).toBe(first);
    expect(again.plan).toBe(first.plan);
    expect(again.grid).toBe(first.grid);
    expect(again.to).toBe(first.to);
  });

  it("invalidates on viewport, origin, twin, clip or cell changes", () => {
    const first = prepareGeometry(base);
    const variants: Partial<BurnGeometryRequest>[] = [
      { width: 401 }, { height: 301 }, { x: 340 }, { y: 240 }, { twin: false }, { clipActive: false }, { cell: 28 },
    ];
    for (const patch of variants) {
      const req = { ...base, ...patch };
      expect(cachedGeometry(req)).toBeNull();
      const next = prepareGeometry(req);
      expect(next).not.toBe(first);
      expect(next.key).toBe(geometryKey(req));
      expect(cachedGeometry(req)).toBe(next);
    }
    // Only the last prepared viewport remains cached.
    expect(cachedGeometry(base)).toBeNull();
  });

  it("skips field sampling when no grid is needed and derives `to` from the coarse sample", () => {
    const light = computeGeometry(base, false);
    expect(light.grid).toBeNull();
    expect(light.to).toBeCloseTo(sampleFieldMax(light.plan, base.width, base.height) + BURN_TAIL, 6);
    const withGrid = computeGeometry(base, true);
    expect(withGrid.grid).not.toBeNull();
    expect(withGrid.plan).toEqual(light.plan);
  });

  it("keys native reveal geometry without the seed and clears explicitly", () => {
    expect(geometryKey({ ...base, seed: 1 })).toBe(geometryKey({ ...base, seed: 9 }));
    expect(geometryKey({ ...base, seed: undefined })).toBe(geometryKey(base));
    expect(prepareGeometry(base)).toBe(cachedGeometry(base));
    clearGeometryCache();
    expect(cachedGeometry(base)).toBeNull();
  });
});
