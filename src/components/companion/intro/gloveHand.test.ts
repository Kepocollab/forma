import { describe, expect, it } from "vitest";
import { glovePose, snapPoint } from "./gloveHand";

describe("Trait glove", () => {
  it("draws every pose as an ink silhouette under its fill, with finite geometry", () => {
    for (const pose of ["pinch", "snap", "wave"] as const) {
      const ops = glovePose(pose);
      const firstFill = ops.findIndex((op) => op.paint === "fill");
      expect(firstFill).toBeGreaterThan(0);
      expect(ops.slice(0, firstFill).every((op) => op.paint === "ink")).toBe(true);
      expect(JSON.stringify(ops)).not.toMatch(/NaN|Infinity/);
    }
  });

  it("folds two fingers for the snap and shows stitches only on the open glove", () => {
    const creases = (pose: "snap" | "wave") => glovePose(pose).filter((op) => op.el === "path" && op.width === 1.4).length;
    expect(creases("snap")).toBe(3);
    expect(glovePose("wave").some((op) => op.el === "path" && op.faint)).toBe(true);
    expect(glovePose("snap").some((op) => op.el === "path" && op.faint)).toBe(false);
    const [x, y] = snapPoint();
    expect(x).toBeLessThan(0);
    expect(y).toBeLessThan(0);
  });
});
