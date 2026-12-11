import fs from "node:fs";
import path from "node:path";
import { createParser, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { LOCAL_PATCHES, LOCAL_PROGRAMS, SCENARIO_CATALOG } from "./scenarios";

const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
const SCENARIOS_DIR = path.resolve(__dirname, "../../engine-rs/src/scenarios");

function extractFromFile(filename: string, constNames: string[]): string | null {
  const full = path.join(SCENARIOS_DIR, filename);
  if (!fs.existsSync(full)) return null;
  const src = fs.readFileSync(full, "utf8");
  for (const name of constNames) {
    const rx = new RegExp(`pub const ${name}: &str = r#"([\\s\\S]*?)"#;`);
    const match = src.match(rx);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function extractRustProgram(files: string[], constNames: string[]): string {
  for (const file of files) {
    const program = extractFromFile(file, constNames);
    if (program !== null) return program;
  }
  throw new Error(`Missing Rust program in ${files.join(" | ")} (${constNames.join(" | ")})`);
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

const SCREENS: Array<[string, string[], string[]]> = [
  ["savings", ["savings.rs"], ["PROGRAM"]],
  ["laptop", ["laptop.rs"], ["PROGRAM"]],
  ["sprint", ["sprint.rs"], ["PROGRAM"]],
  ["travel", ["travel.rs"], ["PROGRAM"]],
  ["rent-vs-buy", ["rent_vs_buy.rs", "rent-vs-buy.rs"], ["PROGRAM"]],
  ["subscriptions", ["subscriptions.rs"], ["PROGRAM"]],
  ["allocation", ["chained.rs"], ["ALLOCATION_PROGRAM"]],
  ["laptop-checklist", ["chained.rs"], ["LAPTOP_CHECKLIST_PROGRAM"]],
];

const PATCHES: Array<[string, string[], string[], string[]]> = [
  ["savings-stress", ["savings.rs"], ["PROGRAM"], ["SAVINGS_STRESS_PROGRAM", "SAVINGS_STRESS"]],
  ["laptop-budget", ["laptop.rs"], ["PROGRAM"], ["LAPTOP_BUDGET_PROGRAM", "LAPTOP_BUDGET"]],
  ["sprint-protect", ["sprint.rs"], ["PROGRAM"], ["SPRINT_PROTECT_PROGRAM", "SPRINT_PROTECT"]],
  ["travel-cut", ["travel.rs"], ["PROGRAM"], ["TRAVEL_CUT_PROGRAM", "TRAVEL_CUT"]],
  ["rent-stress", ["rent_vs_buy.rs", "rent-vs-buy.rs"], ["PROGRAM"], ["RENT_STRESS_PROGRAM", "RENT_STRESS"]],
  ["sub-trim", ["subscriptions.rs"], ["PROGRAM"], ["SUB_TRIM_PROGRAM", "SUB_TRIM", "SUBSCRIPTIONS_TRIM_PROGRAM"]],
];

describe("Rust engine-rs OpenUI Lang 1.0 parity", () => {
  for (const [id, files, names] of SCREENS) {
    it(`parses Rust screen "${id}" with 0 errors, 0 unresolved, 0 orphans`, () => {
      assertCleanOpenUi(extractRustProgram(files, names), `rust:${id}`);
    });

    it(`matches the TS screen "${id}" byte-for-byte`, () => {
      const rustProgram = extractRustProgram(files, names);
      const tsProgram = LOCAL_PROGRAMS[id]?.code ?? "";
      expect(tsProgram.length, id).toBeGreaterThan(0);
      expect(rustProgram.trim() === tsProgram.trim(), id).toBe(true);
      expect(rustProgram.trim(), id).toBe(tsProgram.trim());
    });
  }

  for (const [id, , , patchConst] of PATCHES) {
    it(`matches the TS patch "${id}" byte-for-byte`, () => {
      const rustProgram = extractRustProgram(["patches.rs"], patchConst);
      const tsProgram = LOCAL_PATCHES[id] ?? "";
      expect(tsProgram.length, id).toBeGreaterThan(0);
      expect(rustProgram.trim() === tsProgram.trim(), id).toBe(true);
      expect(rustProgram.trim(), id).toBe(tsProgram.trim());
    });
  }

  for (const [id, baseFile, baseConst, patchConst] of PATCHES) {
    it(`merges Rust patch "${id}" cleanly via mergeStatements with 0 errors`, () => {
      const base = extractRustProgram(baseFile, baseConst);
      const patch = extractRustProgram(["patches.rs"], patchConst);
      const merged = mergeStatements(base, patch, "root");
      expect(merged, id).not.toBe(base);
      assertCleanOpenUi(merged, `rust-patch:${id}`);
    });
  }
});

function extractRustCatalogField(filename: string, field: string): string {
  const src = fs.readFileSync(path.join(SCENARIOS_DIR, filename), "utf8");
  const match = src.match(new RegExp(`${field}:\\s*"([^"]+)"`));
  if (!match?.[1]) throw new Error(`Missing Rust catalog ${field} in ${filename}`);
  return match[1];
}

describe("Rust↔TS Living Decision Studio catalog parity", () => {
  const FILES: Record<string, string> = {
    savings: "savings.rs",
    laptop: "laptop.rs",
    sprint: "sprint.rs",
    travel: "travel.rs",
    "rent-vs-buy": "rent_vs_buy.rs",
    subscriptions: "subscriptions.rs",
  };

  it("syncs title, prompt and tag for every flagship scenario", () => {
    expect(SCENARIO_CATALOG.map((scenario) => scenario.id)).toEqual([
      "savings",
      "rent-vs-buy",
      "laptop",
      "sprint",
      "travel",
      "subscriptions",
    ]);
    for (const scenario of SCENARIO_CATALOG) {
      const file = FILES[scenario.id] ?? "";
      expect(extractRustCatalogField(file, "title"), scenario.id).toBe(scenario.title);
      expect(extractRustCatalogField(file, "prompt"), scenario.id).toBe(scenario.prompt);
      expect(extractRustCatalogField(file, "tag"), scenario.id).toBe(scenario.tag);
    }
  });

  it("keeps Rust SCENARIOS catalog order identical to TS SCENARIO_CATALOG 1-to-1", () => {
    const src = fs.readFileSync(path.join(SCENARIOS_DIR, "..", "scenarios.rs"), "utf8");
    const block = src.match(/pub static SCENARIOS[^=]*=\s*\[([\s\S]*?)\];/)?.[1] ?? "";
    const moduleToId: Record<string, string> = {
      savings: "savings",
      rent_vs_buy: "rent-vs-buy",
      laptop: "laptop",
      sprint: "sprint",
      travel: "travel",
      subscriptions: "subscriptions",
    };
    const rustOrder = [...block.matchAll(/(\w+)::SCENARIO/g)].map(
      (match) => moduleToId[match[1] ?? ""] ?? match[1] ?? "",
    );
    expect(rustOrder).toEqual(SCENARIO_CATALOG.map((scenario) => scenario.id));
  });
});
