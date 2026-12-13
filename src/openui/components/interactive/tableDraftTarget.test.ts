import { describe, expect, it } from "vitest";
import { tableDraftClue, tableDraftStatus } from "./tableDraftTarget";

const first = { table: "t", row: "oneRow", id: "one", columns: ["Teinte", "Volume", "Unité"], cells: ["Indigo", "12 ml", "Tube"] };
const other = { ...first, row: "twoRow", id: "two", cells: ["Indigo", "6 ml", "Tube"] };
const target = { witness: first, code: "original" };
const shown = new Set(["one", "two"]);
const ready = { code: "original", visibleIds: shown, selectedId: "one", witness: first };

describe("an open table draft never follows a new selection", () => {
  it("blocks another Indigo until the original is selected again", () => {
    expect(tableDraftStatus(target, { ...ready, selectedId: other.id, witness: other })).toBe("other");
    expect(tableDraftStatus(target, ready)).toBe("ready");
  });
  it("blocks when a filter hides the original even if the loose selection still points to it", () => {
    expect(tableDraftStatus(target, { ...ready, visibleIds: new Set([other.id]) })).toBe("filtered");
    expect(tableDraftStatus(target, ready)).toBe("ready");
  });
  it("does not let the user retry over actual new data or a read-only canvas", () => {
    expect(tableDraftStatus(target, { ...ready, code: "revised" })).toBe("changed");
    expect(tableDraftStatus(target, { ...ready, code: undefined })).toBe("changed");
    expect(tableDraftStatus(target, { ...ready, witness: { ...first, cells: other.cells } })).toBe("changed");
  });
  it("uses the original visible measurement to disambiguate identical names, even if the draft is different", () => {
    expect(tableDraftClue(first, [other, first])).toBe("Volume : 12 ml");
    expect(tableDraftClue(first, [{ ...other, cells: ["Indigo", "12 ml", "Flacon"] }, first])).toBe("Unité : Tube");
  });
});
