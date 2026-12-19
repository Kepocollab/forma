import { describe, expect, it } from "vitest";
import {
  applyMagneticDetent,
  computeFineRatio,
  normalizeRangeMarks,
  snapRatioToDomain,
} from "./formaRangeMath";

describe("formaRangeMath", () => {
  it("normalizes origin and tipping marks without crowding a rail with competing tick types", () => {
    const atOrigin = normalizeRangeMarks(0, 100, undefined, 50, 50, 5);
    expect(atOrigin).toEqual([]);

    const movedPlain = normalizeRangeMarks(0, 100, undefined, 50, 65, 5);
    expect(movedPlain.map((m) => m.kind)).toEqual(["origin"]);
    expect(movedPlain[0]!.ratio).toBeCloseTo(0.5);

    // When explicit tipping/target marks are present, suppress the separate origin tick so rails stay legible.
    const withTipping = normalizeRangeMarks(0, 100, [{ value: 70, kind: "tipping" }], 50, 65, 5);
    expect(withTipping.map((m) => m.kind)).toEqual(["tipping"]);
    expect(withTipping[0]!.ratio).toBeCloseTo(0.7);
  });

  it("suppresses the origin tick when showOriginMark is false even if defaultValue differs", () => {
    const hidden = normalizeRangeMarks(0, 100, undefined, 50, 65, 5, false);
    expect(hidden).toEqual([]);

    const shown = normalizeRangeMarks(0, 100, undefined, 50, 65, 5, true);
    expect(shown.map((m) => m.kind)).toEqual(["origin"]);
    expect(shown[0]!.ratio).toBeCloseTo(0.5);

    const hiddenWithTip = normalizeRangeMarks(0, 100, [{ value: 70, kind: "tipping" }], 50, 65, 5, false);
    expect(hiddenWithTip.map((m) => m.kind)).toEqual(["tipping"]);
  });

  it("applies subtle magnetic detent only inside the narrow window", () => {
    const marks = normalizeRangeMarks(0, 100, [{ value: 70, kind: "tipping" }]);
    const snapped = applyMagneticDetent(0.708, marks);
    expect(snapped.snappedMark?.value).toBe(70);
    expect(snapped.ratio).toBeCloseTo(0.7);

    const free = applyMagneticDetent(0.74, marks);
    expect(free.snappedMark).toBeNull();
    expect(free.ratio).toBeCloseTo(0.74);
  });

  it("scales Shift fine-tune travel by 5x and snaps fine domain steps cleanly", () => {
    const fineRatio = computeFineRatio(0.5, 100, 150, 200);
    expect(fineRatio).toBeCloseTo(0.55); // +50px / 200px = +0.25 -> * 0.2 = +0.05
    expect(snapRatioToDomain(0.53, 0, 100, 5, false)).toBe(55);
    expect(snapRatioToDomain(0.53, 0, 100, 5, true)).toBe(53);
  });
});
