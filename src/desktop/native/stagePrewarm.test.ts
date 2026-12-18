import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersStageReducedMotion, prewarmTraitClip, TRAIT_MASK_RADIUS } from "./stagePrewarm";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("prewarmTraitClip", () => {
  const center = { x: 1238, y: 673 }; // overlayHomeOrigin() on 1408x851

  it("leaves the Trait unclipped for the full-viewport paper fallback", () => {
    expect(prewarmTraitClip(null, { w: 1408, h: 851 }, center)).toBeNull();
  });

  it("leaves the Trait unclipped when the centered app snapshot already covers it", () => {
    // Main window 1280x820 centered on 1408x851 → cover rect (64, 15.5, 1280, 820).
    expect(prewarmTraitClip({ x: 64, y: 15.5, w: 1280, h: 820 }, { w: 1408, h: 851 }, center)).toBeNull();
  });

  it("clips the prewarmed companion to the snapshot rect on wide displays", () => {
    const clip = prewarmTraitClip({ x: 320, y: 130, w: 1280, h: 820 }, { w: 1920, h: 1080 }, { x: 1750, y: 902 });
    expect(clip).toBe("inset(130px 320px 130px 320px)");
  });

  it("clamps partially off-screen cover rects to the viewport", () => {
    const clip = prewarmTraitClip({ x: -40, y: -20, w: 1000, h: 700 }, { w: 1408, h: 851 }, { x: 1238, y: 673 });
    expect(clip).toBe("inset(0px 448px 171px 0px)");
  });

  it("uses a safe radius large enough for the resting figure", () => {
    expect(TRAIT_MASK_RADIUS).toBeGreaterThanOrEqual(90);
  });
});

describe("prefersStageReducedMotion", () => {
  it("reads the reduced-motion media query", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    expect(prefersStageReducedMotion()).toBe(true);
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(prefersStageReducedMotion()).toBe(false);
  });
});
