import fs from "node:fs";
import path from "node:path";
import { createParser, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";

const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
const SCENARIOS_DIR = path.resolve(__dirname, "../../engine-rs/src/scenarios");

function extractRustProgram(filename: string, constName: string): string {
  const src = fs.readFileSync(path.join(SCENARIOS_DIR, filename), "utf8");
  const rx = new RegExp(`pub const ${constName}: &str = r#"([\\s\\S]*?)"#;`);
  const match = src.match(rx);
  if (!match?.[1]) throw new Error(`Missing ${constName} in ${filename}`);
  return match[1].trim();
}

function assertCleanOpenUi(code: string, label: string): void {
  const result = parser.parse(code);
  const errors = result.meta.errors.map((e) => `${e.code} @ ${e.path}: ${e.message}`);
  expect(result.root?.typeName, label).toBe("Surface");
  expect(result.meta.incomplete, label).toBe(false);
  expect(errors, label).toEqual([]);
  expect(result.meta.unresolved, label).toEqual([]);
  expect(result.meta.orphaned, label).toEqual([]);
}

describe("Rust engine-rs OpenUI Lang 1.0 parity", () => {
  const screens: Array<[string, string, string]> = [
    ["savings", "savings.rs", "PROGRAM"],
    ["laptop", "laptop.rs", "PROGRAM"],
    ["sprint", "sprint.rs", "PROGRAM"],
    ["allocation", "chained.rs", "ALLOCATION_PROGRAM"],
    ["laptop-checklist", "chained.rs", "LAPTOP_CHECKLIST_PROGRAM"],
  ];

  for (const [id, file, name] of screens) {
    it(`parses Rust screen "${id}" with 0 errors, 0 unresolved, 0 orphans`, () => {
      assertCleanOpenUi(extractRustProgram(file, name), `rust:${id}`);
    });
  }

  const patches: Array<[string, string, string, string]> = [
    ["savings-stress", "savings.rs", "PROGRAM", "SAVINGS_STRESS_PROGRAM"],
    ["laptop-budget", "laptop.rs", "PROGRAM", "LAPTOP_BUDGET_PROGRAM"],
    ["sprint-protect", "sprint.rs", "PROGRAM", "SPRINT_PROTECT_PROGRAM"],
  ];

  for (const [id, baseFile, baseConst, patchConst] of patches) {
    it(`merges Rust patch "${id}" cleanly via mergeStatements with 0 errors`, () => {
      const base = extractRustProgram(baseFile, baseConst);
      const patch = extractRustProgram("patches.rs", patchConst);
      const merged = mergeStatements(base, patch, "root");
      assertCleanOpenUi(merged, `rust-patch:${id}`);
    });
  }
});
