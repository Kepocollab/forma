import { describe, expect, it } from "vitest";
import { IntroClock, RELEASE_MS, WAVE_MS, waveArrival, waveRadius } from "./introClock";

describe("intro clock", () => {
  it("follows real time until the snap", () => {
    const clock = new IntroClock();
    clock.tick(0);
    clock.tick(16);
    expect(clock.tick(1000)).toBeCloseTo(66, 0); // one tick is capped at 50 ms
    expect(clock.bend(1000)).toBe(0);
  });

  it("nearly stops on the snap, then recovers to full speed", () => {
    const clock = new IntroClock();
    clock.warp(100);
    expect(clock.rate(100 + RELEASE_MS / 2)).toBeLessThan(0.1);
    expect(clock.bend(100 + RELEASE_MS / 2)).toBeGreaterThan(0.95);
    expect(clock.rate(100 + RELEASE_MS + 2000)).toBe(1);
    expect(clock.bend(100 + RELEASE_MS + 2000)).toBe(0);
  });

  it("releases the wave only after the pause, and the tiles meet it on time", () => {
    const reach = 1600;
    expect(waveRadius(RELEASE_MS - 1, reach)).toBe(-1);
    expect(waveRadius(RELEASE_MS + WAVE_MS, reach)).toBe(reach);
    for (const dist of [0, 120, 800, 1500]) {
      expect(waveRadius(waveArrival(dist, reach), reach)).toBeCloseTo(dist, 3);
    }
  });
});
