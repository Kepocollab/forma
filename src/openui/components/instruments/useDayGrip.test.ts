import { describe, expect, it } from "vitest";
import { dragDay, tapDay, ticksForDays } from "./useDayGrip";

describe("a vertical ruler that reads the position under the hand", () => {
  it("uses only the displacement from the grab point, not the point on the rail", () => {
    expect(dragDay(7,110,110,180,30)).toBe(7);
    expect(dragDay(7,124,112,180,30)).toBe(9);
    expect(dragDay(7,96,84,180,30)).toBe(9);
    expect(dragDay(7,124,112,165,30)).toBeCloseTo(9.1818);
  });
  it("does not accumulate samples or move past either engraved end", () => {
    expect(dragDay(7,124,-200,180,30)).toBe(30);
    expect(dragDay(7,124,300,180,30)).toBe(0);
    expect(dragDay(7,124,124,180,30)).toBe(7);
  });
  it("targets the same scale when a point on the bare rail is tapped", () => {
    expect(tapDay(272,272,180,30)).toBe(0);
    expect(tapDay(266,272,180,30)).toBe(1);
    expect(tapDay(230,272,180,30)).toBe(7);
    expect(tapDay(92,272,180,30)).toBe(30);
  });
  it("labels truthful endpoints, keeping integral and readable marks on short or long rails", () => {
    expect(ticksForDays(1).map(t=>t.n)).toEqual([0,1]);
    expect(ticksForDays(30).filter(t=>t.major).map(t=>t.n)).toEqual([0,10,20,30]);
    for (const max of [2,13,31,241,365]) {
      const ticks=ticksForDays(max);
      expect(ticks.length).toBeLessThanOrEqual(11);
      expect(ticks[0]).toEqual({n:0,major:true});
      expect(ticks.at(-1)).toEqual({n:max,major:true});
      expect(ticks.every(({n},i)=>Number.isInteger(n) && (!i || n>ticks[i-1]!.n))).toBe(true);
    }
  });
});
