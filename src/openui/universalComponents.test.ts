import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "./library";
import { databaseExample } from "./promptExamples";
import { compareTableCells, parseTableNumber } from "./components/interactive/DataTable";

const schema = formaLibrary.toJSONSchema();

function expectClean(program: string): void {
  const result = createParser(schema, "Surface").parse(program);
  expect(result.meta.errors).toEqual([]);
  expect(result.meta.unresolved).toEqual([]);
  expect(result.meta.orphaned).toEqual([]);
  expect(result.root?.typeName).toBe("Surface");
}

describe("ToggleSwitch", () => {
  it("parses a $state-bound switch with a quiet note", () => {
    expectClean([
      "$dark = true",
      "root = Surface([head, toggle])",
      'head = SurfaceHeader("Settings", "Live")',
      'toggle = ToggleSwitch("dark-mode", "Dark mode", $dark, "Applies instantly")',
    ].join("\n"));
  });

  it("parses a switch without the optional note", () => {
    expectClean([
      "$compact = false",
      "root = Surface([head, toggle])",
      'head = SurfaceHeader("View", "Live")',
      'toggle = ToggleSwitch("compact", "Compact rows", $compact)',
    ].join("\n"));
  });
});

describe("DataTable and TableRow", () => {
  it("parses a bound table with badges and @Set onSelect actions", () => {
    expectClean([
      '$pick = "alpha"',
      "root = Surface([head, table])",
      'head = SurfaceHeader("Options", "Live")',
      'table = DataTable("Latency", ["Name", "p95 read", "Score"], [r1, r2, r3], $pick)',
      'r1 = TableRow("alpha", ["Alpha", "12 ms", "92"], "Best", @Set($pick, "alpha"))',
      'r2 = TableRow("beta", ["Beta", "42 ms", "84"], null, @Set($pick, "beta"))',
      'r3 = TableRow("gamma", ["Gamma", "8 ms", "77"])',
    ].join("\n"));
  });

  it("parses an unbound table without the optional selected prop", () => {
    expectClean([
      "root = Surface([head, table])",
      'head = SurfaceHeader("Options", "Live")',
      'table = DataTable("Latency", ["Name", "p95 read"], [r1, r2])',
      'r1 = TableRow("alpha", ["Alpha", "12 ms"])',
      'r2 = TableRow("beta", ["Beta", "42 ms"])',
    ].join("\n"));
  });

  it("parses the shipped database example cleanly", () => {
    expectClean(databaseExample);
  });
});

describe("smart numeric cell sorting", () => {
  it("parses decorated numbers into plain values", () => {
    expect(parseTableNumber("$1,200")).toBe(1200);
    expect(parseTableNumber("8.4%")).toBe(8.4);
    expect(parseTableNumber("42 ms")).toBe(42);
    expect(parseTableNumber("9,400 ops/s")).toBe(9400);
    expect(parseTableNumber("-1,200")).toBe(-1200);
    expect(parseTableNumber("Lisbon")).toBeNull();
    expect(parseTableNumber("EU-Central")).toBeNull();
  });

  it("orders numbers numerically, not lexicographically", () => {
    expect(compareTableCells("$900", "$1,200")).toBeLessThan(0);
    expect(compareTableCells("42 ms", "100 ms")).toBeLessThan(0);
    expect(compareTableCells("12%", "8.4%")).toBeGreaterThan(0);
    expect(compareTableCells("Alpha", "Beta")).toBeLessThan(0);
  });
});
