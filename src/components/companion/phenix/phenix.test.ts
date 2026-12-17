import { describe, expect, it } from "vitest";
import { PhenixAbort, PhenixClock } from "./phenixClock";
import { ORIGIN, burnField, cloudPath, noiseAt, noiseTexture } from "./phenixField";
import { onPhenix, triggerPhenix } from "./phenixTrigger";

describe("phenix burn field", () => {
  it("builds a normalized, tileable noise texture", () => {
    const n = noiseTexture();
    expect(Math.min(...n)).toBeCloseTo(0, 5);
    expect(Math.max(...n)).toBeCloseTo(1, 5);
    expect(noiseAt(0.2, 0.7)).toBeCloseTo(noiseAt(1.2, 1.7), 6);
  });

  it("ignites at the nib and reaches the far side of the disc last", () => {
    const nib = burnField(ORIGIN[0], ORIGIN[1]);
    const chin = burnField(0.5, 0.68);
    expect(chin).toBeGreaterThan(nib + 0.3);
  });

  it("draws Shiro's head as one closed scalloped path starting at the top", () => {
    const d = cloudPath(33, 26, 14, 11);
    expect(d.startsWith("M0.00 -26.00")).toBe(true);
    expect(d.match(/Q/g)).toHaveLength(14);
    expect(d.trim().endsWith("0.00 -26.00")).toBe(true);
  });
});

describe("phenix clock", () => {
  it("advances tweens and waits only when stepped", async () => {
    const clock = new PhenixClock();
    const seen: number[] = [];
    const done = clock.tween(1, (p) => seen.push(p), (t) => t);
    clock.step(0.5); clock.step(0.6);
    await done;
    expect(seen).toEqual([0.5, 1]);
  });

  it("rejects pending work on abort", async () => {
    const clock = new PhenixClock();
    const pending = clock.wait(5);
    clock.abort();
    await expect(pending).rejects.toBeInstanceOf(PhenixAbort);
    await expect(clock.wait(1)).rejects.toBeInstanceOf(PhenixAbort);
  });
});

describe("phenix trigger", () => {
  it("falls back when nothing on screen can play the egg", () => {
    expect(triggerPhenix()).toBe(false);
    const off = onPhenix(() => true);
    expect(triggerPhenix()).toBe(true);
    off();
    expect(triggerPhenix()).toBe(false);
  });
});
