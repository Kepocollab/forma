import fs from "node:fs";
import path from "node:path";
import { createParser, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { LOCAL_PATCHES, LOCAL_PROGRAMS, SCENARIO_CATALOG, resolveLocalScenario } from "./scenarios";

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

const EXPECTED_UNIVERSAL_COMPARE = `root = Surface([header, board, actions])
$selected = "lisbon"
$wQuality = 40
$wCost = 30
$wFit = 30
header = SurfaceHeader("Lisbon vs Tokyo vs Berlin", "3 options", "Copy shortlist", @CopySummary("Shortlist", "Lisbon leads the shortlist."))
board = WeightedMatrix("Weighted finalists", $selected, [wQuality, wCost, wFit], [row0, row1, row2])
wQuality = MatrixCriterion("w-quality", "Quality", $wQuality)
wCost = MatrixCriterion("w-cost", "Cost", $wCost)
wFit = MatrixCriterion("w-fit", "Fit", $wFit)
row0 = MatrixCandidate("lisbon", "Lisbon", "Option 1", [82, 74, 88], "Strong overall fit", "Worth a closer look", "Front-runner", @Set($selected, "lisbon"))
row1 = MatrixCandidate("tokyo", "Tokyo", "Option 2", [76, 85, 79], "Best value balance", "Trade-offs to weigh", "Best value", @Set($selected, "tokyo"))
row2 = MatrixCandidate("berlin", "Berlin", "Option 3", [88, 68, 72], "Highest quality score", "Premium choice", "Top quality", @Set($selected, "berlin"))
actions = ActionStrip([aLock])
aLock = ActionButton("Lock decision", "primary", @CopySummary("Decision", "Lisbon leads the shortlist."))
`;

describe("Rust↔TS universal instant parity", () => {
  const rustSource = fs.readFileSync(path.join(SCENARIOS_DIR, "universal.rs"), "utf8").replaceAll("\\", "");

  it("emits the golden comparison program byte-for-byte in TS and Rust templates", () => {
    const result = resolveLocalScenario({ prompt: "Compare Lisbon vs Tokyo vs Berlin" });
    expect(result.id).toBe("universal-compare");
    expect(result.code).toBe(EXPECTED_UNIVERSAL_COMPARE);
    assertCleanOpenUi(result.code, "universal-compare-parity");
    for (const fragment of [
      "[82, 74, 88]",
      "[76, 85, 79]",
      "Strong overall fit",
      "Worth a closer look",
      "Front-runner",
      "Weighted finalists",
      'MatrixCriterion("w-quality", "Quality", $wQuality)',
      'MatrixCriterion("w-cost", "Cost", $wCost)',
      'MatrixCriterion("w-fit", "Fit", $wFit)',
    ]) {
      expect(rustSource, fragment).toContain(fragment);
    }
  });

  it("emits the marathon plan with the same horizon, ranges and milestones in both engines", () => {
    const result = resolveLocalScenario({ prompt: "12-week marathon training" });
    expect(result.id).toBe("universal-plan");
    expect(result.title).toBe("Marathon Training");
    assertCleanOpenUi(result.code, "universal-plan-parity");
    for (const fragment of [
      "$horizon = 12",
      'TimelineBoard("12-week milestones"',
      '"Weeks 1-3"',
      '"Weeks 10-12"',
      "Easy aerobic base",
      "Taper and finish strong",
      'SliderControl("horizon"',
      "SparkBar(",
    ]) {
      expect(result.code, fragment).toContain(fragment);
    }
    for (const fragment of ["Easy aerobic base", "Taper and finish strong", "12-week", "TimelineBoard"]) {
      expect(rustSource, fragment).toContain(fragment);
    }
  });

  it("keeps flagship exclusions identical in both engines", () => {
    expect(resolveLocalScenario({ prompt: "Rent $2,400 vs buy $480k" }).id).toBe("rent-vs-buy");
    expect(resolveLocalScenario({ prompt: "10-day Japan trip for 2, €4500" }).id).toBe("travel");
  });
});

describe("Rust↔TS rent horizon parity", () => {
  it("keeps the live derived horizon identical in Rust and TS programs and patches", () => {
    const rustBase = extractRustProgram(["rent_vs_buy.rs"], ["PROGRAM"]);
    const tsBase = LOCAL_PROGRAMS["rent-vs-buy"]?.code ?? "";
    expect(rustBase.trim()).toBe(tsBase.trim());
    expect(tsBase).toContain(
      'years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))',
    );
    expect(tsBase).not.toContain("$years");
    const rustPatch = extractRustProgram(["patches.rs"], ["RENT_STRESS_PROGRAM"]);
    const tsPatch = LOCAL_PATCHES["rent-stress"] ?? "";
    expect(rustPatch.trim()).toBe(tsPatch.trim());
    expect(tsPatch).not.toContain("$years");
    const merged = mergeStatements(rustBase, rustPatch, "root");
    expect(merged).not.toContain("$years");
    assertCleanOpenUi(merged, "rust-rent-stress-live");
    expect(mergeStatements(merged, rustPatch, "root")).toBe(merged);
  });
});
