import { describe, expect, it } from "vitest";
import { validateGestures } from "@/engine/gestureIntent";
import { readRefineProgram } from "@/engine/refineLists";
import { visibleEditErrors } from "@/engine/visibleEditContract";
import { writeMarkupState } from "./imageMarkupState";

const base = [
  "root = Surface([photoA, photoB])", '$a = ""', '$b = ""',
  'photoA = MarkupBoard("Croquis", $a, "fr")',
  'photoB = MarkupBoard("Croquis", $b, "fr")',
].join("\n");
const liveState = {
  $a: writeMarkupState([{ x: 55, y: 50, label: "Porte côté A" }], "file-" + "a".repeat(64)),
  $b: writeMarkupState([{ x: 50, y: 45, label: "Bord côté B" }], "file-" + "b".repeat(64)),
};
const errors = (code: string) => visibleEditErrors(readRefineProgram(base), readRefineProgram(code), { liveState });

describe("a model refinement must not inherit another tool’s real photo", () => {
  it("permits duplicate display titles, a label edit, and a reorder independent of the sources", () => {
    expect(errors(base)).toEqual([]);
    expect(errors(base.replace("photoA, photoB","photoB, photoA")
      .replace('photoA = MarkupBoard("Croquis"', 'photoA = MarkupBoard("Croquis retitré"'))).toEqual([]);
  });

  it("rejects replacing or swapping the true working declarations even with the same visible title", () => {
    expect(errors(base.replaceAll("photoA","photoNew"))).toContain(
      "Keep $a connected to the original working control photoA.");
    const swapped = base.replace('MarkupBoard("Croquis", $a', 'MarkupBoard("Croquis", $x')
      .replace('MarkupBoard("Croquis", $b', 'MarkupBoard("Croquis", $a')
      .replace('MarkupBoard("Croquis", $x', 'MarkupBoard("Croquis", $b');
    expect(errors(swapped)).toEqual(expect.arrayContaining([
      "Keep $a connected to the original working control photoA.",
      "Keep $b connected to the original working control photoB.",
    ]));
  });

  it("rejects adding an apparent second image tool that shares another tool’s image and annotations", () => {
    const duplicate = base.replace("photoA, photoB","photoA, photoB, photoC") + '\nphotoC = MarkupBoard("Croquis", $a, "fr")';
    expect(validateGestures(null, duplicate)).toEqual(expect.arrayContaining([expect.stringMatching(/share|separate|distinct|own/) ]));
  });
});
