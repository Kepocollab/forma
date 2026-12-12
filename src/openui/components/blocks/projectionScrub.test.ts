import { expect, it } from "vitest";
import { buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";
import { pointAtFraction } from "./projectionLiquid";

it("scrubs the actual monotone curve and its baseline between samples", () => {
  const geo = buildProjectionGeometry({ rawPoints: [0, 100, 0], rawBaseline: [20, 40, 60] });
  const point = resolveProjectionModel(geo, 0.5);
  expect(point.index).toBe(0.5);
  expect(point.value).toBeCloseTo(62.5);
  expect(point.baseValue).toBeCloseTo(30);
  expect(point.delta).toBeCloseTo(32.5);
  expect(point.cursor?.y).toBeCloseTo(pointAtFraction(geo.primary, 0.25)!.y);
  const x = Array.from({ length: 75 }, (_, i) => resolveProjectionModel(geo, i / 74).cursor?.x);
  expect(new Set(x).size).toBe(75);
  expect(resolveProjectionModel(geo, null).value).toBe(0);
  expect(resolveProjectionModel(geo, 8).index).toBe(2);
});
