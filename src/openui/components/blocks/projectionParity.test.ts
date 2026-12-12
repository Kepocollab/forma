import { describe, expect, it } from "vitest";
import { buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";
import { pointAtFraction } from "./projectionLiquid";
import { axisLabels } from "./ProjectionReadout";
import { readHorizon } from "./projectionSample";

// Control set of the brief, built independently of the chart: $ over 36 months, 7 %/12 per month.
const rate = 0.07 / 12;
const grow = (monthly: number) => Array.from({ length: 37 }, (_, month) => monthly * ((Math.pow(1 + rate, month) - 1) / rate));
const freelance = grow(3618);
const salary = grow(2375);

describe("continuous curve reading (state 10)", () => {
  const geo = buildProjectionGeometry({ rawPoints: freelance, rawBaseline: salary, rawSymbol: "$" });
  const samples = Array.from({ length: 361 }, (_, step) => resolveProjectionModel(geo, step / 10));

  it("generates 361 readings at 0.1-month steps with the brief's figures", () => {
    expect(samples).toHaveLength(361);
    const at18 = samples[180]!, at181 = samples[181]!;
    expect(Math.round(at18.value)).toBe(68456);
    expect(Math.round(at18.baseValue ?? 0)).toBe(44937);
    expect(Math.round(at18.value) - Math.round(at18.baseValue ?? 0)).toBe(23519);
    expect(Math.round(at181.value)).toBe(68856);
    expect(Math.round(at181.baseValue ?? 0)).toBe(45200);
    expect(readHorizon("36 months", 180 / 360)).toBe("Month 18.0");
    expect(readHorizon("36 months", 181 / 360)).toBe("Month 18.1");
  });

  it("moves the marker continuously and keeps it on the drawn curve", () => {
    expect(new Set(samples.map((s) => s.cursor?.x)).size).toBe(361);
    for (let step = 0; step < 360; step += 1) {
      expect(samples[step + 1]!.value).toBeGreaterThanOrEqual(samples[step]!.value);
    }
    for (const step of [0, 1, 37, 180, 181, 359, 360]) {
      const drawn = pointAtFraction(geo.primary, step / 360)!;
      expect(Math.abs((samples[step]!.cursor?.y ?? NaN) - drawn.y)).toBeLessThanOrEqual(1);
    }
  });

  it("labels the axis in quarters of the horizon", () => {
    expect(axisLabels("36 months")).toEqual(["Start", "9 mo", "18 mo", "27 mo", "36 mo"]);
    expect(axisLabels("10 years")).toEqual(["Start", "2.5 yr", "5 yr", "7.5 yr", "10 yr"]);
    expect(axisLabels("")).toEqual(["Start", "25%", "50%", "75%", "End"]);
  });
});
