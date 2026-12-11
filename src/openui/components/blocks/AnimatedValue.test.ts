import { describe, expect, it } from "vitest";
import { formatFormattedNumber, parseFormattedNumber } from "./AnimatedValue";
import { niceTickValue } from "./projectionLiquid";

describe("parseFormattedNumber / formatFormattedNumber (LOT 26 negatives)", () => {
  it("parses -$12,400 with the sign before the currency symbol", () => {
    const parsed = parseFormattedNumber("-$12,400");
    expect(parsed).not.toBeNull();
    expect(parsed?.value).toBe(-12400);
    expect(parsed?.grouped).toBe(true);
    expect(formatFormattedNumber(parsed!, -12400)).toBe("-$12,400");
    expect(formatFormattedNumber(parsed!, -5000)).toBe("-$5,000");
    expect(formatFormattedNumber(parsed!, 5000)).toBe("$5,000");
  });

  it("keeps an explicit + at rest and drops it while negative (never +-$)", () => {
    const parsed = parseFormattedNumber("+$12.7k");
    expect(parsed?.value).toBe(12.7);
    expect(formatFormattedNumber(parsed!, 12.7)).toBe("+$12.7k");
    expect(formatFormattedNumber(parsed!, -3)).toBe("-$3.0k");
  });

  it("parses signed prose values without a currency symbol", () => {
    const parsed = parseFormattedNumber("Total: -5");
    expect(parsed?.value).toBe(-5);
    expect(formatFormattedNumber(parsed!, -5)).toBe("Total: -5");
  });
});

describe("niceTickValue (LOT 26 chart ticks)", () => {
  it("snaps interpolated values to nice steps (no $239.9k mid-morph)", () => {
    // Span $49k..$240k with 4 intervals: raw step ~47.75k snaps to 50k.
    expect(niceTickValue(239900, 191000, 4)).toBe(250000);
    expect(niceTickValue(49000, 191000, 4)).toBe(50000);
    expect(niceTickValue(0, 191000, 4)).toBe(0);
  });

  it("handles negative domains and guards degenerate inputs", () => {
    expect(niceTickValue(-49900, 250000, 5)).toBe(-50000);
    expect(niceTickValue(123.45, 0, 4)).toBe(123.45);
    expect(Number.isFinite(niceTickValue(100, 1000, 4))).toBe(true);
  });
});
