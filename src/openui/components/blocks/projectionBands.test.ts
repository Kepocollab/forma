import { expect, it } from "vitest";
import { buildProjectionGeometry } from "./projectionMath";

it("shades both losing intervals when the initial lead reverses twice", () => {
  const geometry = buildProjectionGeometry({ rawPoints: [-10, 10, 10, -10], rawBaseline: [0, 0, 0, 0] });
  expect(geometry.breakEven?.index).toBeCloseTo(0.5);
  expect(geometry.crossingCount).toBe(2);
  expect(geometry.negativeBandPath.match(/M /g)).toHaveLength(2);
  expect(geometry.positiveBandPath.match(/M /g)).toHaveLength(1);
  expect(geometry.negativeBandPath).not.toMatch(/NaN|Infinity/);
});

it("colors a descending crossing by which curve leads, including an exact tie", () => {
  const geometry = buildProjectionGeometry({ rawPoints: [10, 5, 0], rawBaseline: [5, 5, 5] });
  expect(geometry.crossingCount).toBe(1);
  expect(geometry.positiveBandPath).toMatch(`M ${geometry.primary[0]?.x} `);
  expect(geometry.negativeBandPath).toMatch(`M ${geometry.primary[1]?.x} `);
});

it("keeps no-crossing projections and single-series charts separate", () => {
  const below = buildProjectionGeometry({ rawPoints: [-10, -5], rawBaseline: [0, 0] });
  expect(below.positiveBandPath).toBe("");
  expect(below.negativeBandPath).not.toBe("");
  expect(below.breakEven).toBeNull();
  const single = buildProjectionGeometry({ rawPoints: [1, 2] });
  expect(single.areaPath).not.toBe("");
  expect(single.negativeBandPath).toBe("");
});
