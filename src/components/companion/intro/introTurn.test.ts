import { describe, expect, it } from "vitest";
import {
  HOP_FADE_OUT_DEG,
  WHIRL_FADE_FULL_DEG,
  WHIRL_FADE_IN_DEG,
  turnFaceOpacity,
} from "./introTurn";

describe("intro turn face", () => {
  it("is fully visible facing front and at rest", () => {
    expect(turnFaceOpacity(0)).toBe(1);
    expect(turnFaceOpacity(720)).toBe(1);
    expect(turnFaceOpacity(WHIRL_FADE_FULL_DEG)).toBe(1);
  });

  it("fades out cleanly while still nearly front-facing during the hop", () => {
    expect(turnFaceOpacity(HOP_FADE_OUT_DEG)).toBe(0);
    let last = turnFaceOpacity(0);
    for (let ang = 1; ang <= HOP_FADE_OUT_DEG; ang += 1) {
      const op = turnFaceOpacity(ang);
      expect(op).toBeLessThanOrEqual(last);
      expect(op).toBeGreaterThanOrEqual(0);
      last = op;
    }
    // Never left half-collapsed at the profile or while turned away.
    for (const ang of [70, 80, 90, 100, 120, 150, 180]) expect(turnFaceOpacity(ang)).toBe(0);
  });

  it("stays hidden through the whole whirl until it settles back to the front", () => {
    // Including the mid-spin pass at 360°, which used to flash the face for a few frames.
    for (const ang of [270, 300, 315, 330, 345, 360, 375, 420, 450, 540, 600, WHIRL_FADE_IN_DEG - 1]) {
      expect(turnFaceOpacity(ang)).toBe(0);
    }
    expect(turnFaceOpacity(WHIRL_FADE_IN_DEG)).toBe(0);
    const mid = (WHIRL_FADE_IN_DEG + WHIRL_FADE_FULL_DEG) / 2;
    expect(turnFaceOpacity(mid)).toBeCloseTo(0.5, 5);
    let last = 0;
    for (let ang = WHIRL_FADE_IN_DEG; ang <= WHIRL_FADE_FULL_DEG; ang += 1) {
      const op = turnFaceOpacity(ang);
      expect(op).toBeGreaterThanOrEqual(last);
      expect(op).toBeLessThanOrEqual(1);
      last = op;
    }
    expect(turnFaceOpacity(700)).toBe(1);
    expect(turnFaceOpacity(720)).toBe(1);
  });
});
