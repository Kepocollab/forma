import { describe, expect, it } from "vitest";
import { overlappingPins } from "./markupPositions";

describe("only annotations whose true touch targets collide are grouped", () => {
  it("does not move positions and keeps identifiers, including the full original order", () => {
    const points = Object.freeze([
      Object.freeze({ x: 50, y: 50 }), Object.freeze({ x: 50, y: 50 }),
      Object.freeze({ x: 52, y: 52 }), Object.freeze({ x: 84, y: 74 }),
    ]);
    expect(overlappingPins(points, { width: 320, height: 230 })).toEqual([[0, 1, 2], [3]]);
    expect(points[1]).toEqual({ x: 50, y: 50 });
  });
  it("is transitive and never leaves a covering control in another group", () => {
    const points = [{ x: 20, y: 20 }, { x: 33, y: 20 }, { x: 46, y: 20 }, { x: 90, y: 80 }];
    expect(overlappingPins(points, { width: 320, height: 230 })).toEqual([[0, 1, 2], [3]]);
  });
  it("uses image pixels, not Euclidean percent distance, so resizing preserves real access", () => {
    const points = [{ x: 20, y: 30 }, { x: 20, y: 70 }, { x: 40, y: 30 }];
    expect(overlappingPins(points, { width: 800, height: 78 })).toEqual([[0, 1], [2]]);
    expect(overlappingPins(points, { width: 800, height: 440 })).toEqual([[0], [1], [2]]);
  });
  it("groups identical points even before measurement without merging unrelated locations", () => {
    expect(overlappingPins([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }], { width: 0, height: 0 })).toEqual([[0, 1], [2]]);
  });
  it("accounts for edge-aligned touch handles without shifting the original anchor", () => {
    const points = [{ x: 0, y: 33 }, { x: 20, y: 33 }, { x: 100, y: 33 }];
    expect(overlappingPins(points, { width: 300, height: 200 })).toEqual([[0, 1], [2]]);
    expect(points[0]?.x).toBe(0);
  });
  it("retains every one of 24 coincident points, not only the first few", () => {
    const points = Array.from({ length: 24 }, () => ({ x: 100, y: 100 }));
    expect(overlappingPins(points, { width: 300, height: 400 })).toEqual([points.map((_, i) => i)]);
  });
});

