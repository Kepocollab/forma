import { describe, expect, it } from "vitest";
import { buildGalleryColumns } from "./homeGalleryData";
import { claimThumbLeader, galleryReady, getFrozenThumb, publishThumb } from "./galleryMount";
import { areSpringsSettled, createSprings, snapSpringsToTargets } from "./trait/traitPhysics";
import { buildPrismLut, injectWaveAt, stepWaveGrid, type LatticeGrid } from "@/components/studio/rgbBackdropPalette";

describe("Home 200x gallery budget & single-leader freeze", () => {
  it("fills all 6 x 4 = 24 gallery slots with all 20 Outils + 4 Notebooks (zero empty slots)", () => {
    const cols = buildGalleryColumns("en", [], 42);
    expect(cols).toHaveLength(6);
    for (const col of cols) expect(col).toHaveLength(4);
    const flat = cols.flat();
    expect(flat.every((c) => !c.empty)).toBe(true);
    const uniqueKeys = new Set(flat.map((c) => c.key));
    expect(uniqueKeys.size).toBe(24);
    const toolCount = flat.filter((c) => Boolean(c.toolId)).length;
    expect(toolCount).toBe(20);
  });

  it("claims only one leader per cacheKey and freezes snapshots for instant reuse", async () => {
    const key = `test-card-${Date.now()}`;
    const release = claimThumbLeader(key);
    expect(release).not.toBeNull();
    expect(claimThumbLeader(key)).toBeNull();
    const fakeStage = { cloneNode: () => ({ nodeType: 1 }) } as unknown as Element;
    publishThumb(key, fakeStage);
    expect(getFrozenThumb(key)).not.toBeNull();
    expect(claimThumbLeader(key)).toBeNull();
    await expect(galleryReady(50)).resolves.toBeUndefined();
  });
});

describe("Trait idle spring settle & zero-alloc RGB wave helpers", () => {
  it("detects settled springs accurately and snaps cleanly", () => {
    const set = createSprings();
    const list = Object.values(set);
    expect(areSpringsSettled(list)).toBe(true);
    set.px.t = 40;
    expect(areSpringsSettled(list)).toBe(false);
    snapSpringsToTargets(list);
    expect(areSpringsSettled(list)).toBe(true);
  });

  it("precomputes prism LUT and settles injected wave energy cleanly", () => {
    const lut = buildPrismLut([[233, 168, 76], [108, 180, 217]], true, 64);
    expect(lut.base).toHaveLength(64);
    expect(lut.hot).toHaveLength(64);
    const grid: LatticeGrid = {
      width: 360,
      height: 240,
      cols: 22,
      rows: 15,
      pitch: 18,
      waveH: new Float32Array(22 * 15),
      waveV: new Float32Array(22 * 15),
    };
    injectWaveAt(grid, 180, 120, 0, 0, 27.5, 208);
    const peak0 = Math.max(...grid.waveV.map(Math.abs));
    expect(peak0).toBeGreaterThan(10);
    for (let i = 0; i < 60; i++) stepWaveGrid(grid, 0.016);
    const peakAfter = Math.max(...grid.waveV.map(Math.abs));
    expect(peakAfter).toBeLessThan(peak0 * 0.5);
  });
});
