import { describe, expect, it } from "vitest";
import {
  AURORA_MS,
  curtainClipPath,
  curtainDepth,
  curtainKeyframes,
  depthToY,
  frontSpan,
  getActiveSky,
  setActiveSky,
  skyLifetime,
  type AuroraField,
} from "./auroraCurve";

const night: AuroraField = { w: 1280, h: 800, ox: 1240, toDark: true, phases: [0.4, 1.9, 3.1] };
const dawn: AuroraField = { ...night, toDark: false };

describe("aurora curtain curve", () => {
  it("pours from the toggle: only the origin column has started at t=0", () => {
    expect(curtainDepth(night, night.ox, 0)).toBeGreaterThan(-25);
    expect(curtainDepth(night, 0, 0)).toBeLessThan(-400);
  });

  it("covers every column of the viewport when the transition ends", () => {
    for (let x = 0; x <= night.w; x += 16) expect(curtainDepth(night, x, AURORA_MS)).toBeGreaterThan(night.h);
  });

  it("advances monotonically at the origin column", () => {
    let prev = -Infinity;
    for (let t = 0; t <= AURORA_MS; t += 50) {
      const d = curtainDepth(night, night.ox, t);
      expect(d).toBeGreaterThan(prev - 20);
      prev = d;
    }
  });

  it("flips vertically for dawn", () => {
    expect(depthToY(night, 100)).toBe(100);
    expect(depthToY(dawn, 100)).toBe(dawn.h - 100);
  });

  it("emits keyframes with an identical command list so path() interpolates", () => {
    const frames = curtainKeyframes(night, {}, 12);
    expect(frames).toHaveLength(13);
    const shape = (k: Keyframe) => String(k.clipPath).replace(/-?\d+(\.\d+)?/g, "#");
    const first = shape(frames[0]!);
    for (const k of frames) expect(shape(k)).toBe(first);
    expect(frames[0]!.offset).toBe(0);
    expect(frames.at(-1)!.offset).toBe(1);
    expect(curtainClipPath(night, 0).startsWith('path("M')).toBe(true);
  });

  it("inverts to the old-theme side and shifts into a layer's own box", () => {
    const plain = curtainClipPath(night, 600), inv = curtainClipPath(night, 600, { invert: true });
    expect(plain).toContain("L-8.0 -30.0Z");
    expect(inv).toContain(`L-8.0 ${(night.h + 400).toFixed(1)}Z`);
    expect(curtainClipPath(night, 600, { dx: 8, dy: 56 })).toContain("L-16.0 -86.0Z");
    const shape = (s: string) => s.replace(/-?\d+(\.\d+)?/g, "#");
    expect(shape(inv)).toBe(shape(plain));
  });

  it("forgets the active sky once its lifetime has elapsed", () => {
    const sky = { ...night, born: 1000 };
    setActiveSky(sky);
    expect(getActiveSky(1000 + 10)).toBe(sky);
    expect(getActiveSky(1000 + skyLifetime(sky) + 1)).toBeNull();
    setActiveSky(null);
  });

  it("times a ring sky (the snap) from its own wave, not the curtain", () => {
    const ring = { x: 400, y: 300, radius: (t: number) => t - 460, startMs: 460, endMs: 1710 };
    const sky = { ...night, born: 0, ring };
    expect(frontSpan(sky)).toEqual([460, 1710]);
    expect(frontSpan({ ...night, born: 0 })).toEqual([0, AURORA_MS]);
    expect(skyLifetime(sky)).toBeGreaterThan(1710);
  });
});
