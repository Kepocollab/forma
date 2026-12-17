import { describe, expect, it } from "vitest";
import { ASPIRE, BURN, aspireDelays, aspireEnd, bezier, burnDelays, burnStage, sendFxMode, stretch, suck } from "./sendFxPlan";

describe("send effect plan", () => {
  it("draws the effect at random on each send unless one is forced", () => {
    expect(sendFxMode(null, () => 0.1)).toBe("burn");
    expect(sendFxMode(null, () => 0.9)).toBe("aspire");
    expect(sendFxMode({ getItem: () => "anything" }, () => 0.1)).toBe("burn");
    expect(sendFxMode({ getItem: () => { throw new Error("blocked"); } }, () => 0.9)).toBe("aspire");
    expect(sendFxMode({ getItem: () => "burn" }, () => 0.9)).toBe("burn");
    expect(sendFxMode({ getItem: () => "aspire" }, () => 0.1)).toBe("aspire");
  });

  it("spreads letter departures in reading order within the cap", () => {
    const delays = aspireDelays(200);
    expect(delays[0]).toBe(ASPIRE.lead);
    expect(delays.at(-1)).toBe(ASPIRE.lead + ASPIRE.spreadMax);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
    expect(aspireDelays(1)).toEqual([ASPIRE.lead]);
    expect(aspireEnd(1)).toBe(ASPIRE.lead + ASPIRE.fly);
  });

  it("burns from left to right and later on lower lines", () => {
    const [left, right, below] = burnDelays([{ x: 0, y: 10 }, { x: 100, y: 10 }, { x: 0, y: 40 }], 300, () => 0);
    expect(left).toBe(300);
    expect(right).toBe(300 + BURN.front);
    expect(below).toBeGreaterThan(left ?? Infinity);
    expect(burnDelays([], 0)).toEqual([]);
  });

  it("accelerates into the mouth and ends exactly on it", () => {
    expect(suck(0)).toBe(0);
    expect(suck(1)).toBe(1);
    expect(suck(0.5)).toBeLessThan(0.5);
    expect(bezier({ x: 0, y: 0 }, { x: 5, y: -9 }, { x: 10, y: 0 }, 1)).toEqual({ x: 10, y: 0 });
  });

  it("caps the stretch and walks the burn stages", () => {
    expect(stretch(0)).toBe(1);
    expect(stretch(1000)).toBe(3.2);
    expect(burnStage(0.1).color).toBe("heat");
    expect(burnStage(0.5).color).toBe("char");
    expect(burnStage(1)).toEqual({ color: "ash", amount: 1, opacity: 0 });
  });
});
