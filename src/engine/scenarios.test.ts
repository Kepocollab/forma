import { createParser, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import {
  LOCAL_PATCHES,
  LOCAL_PROGRAMS,
  PATCH_TARGETS,
  SCENARIO_CATALOG,
  estimateJsonChars,
  estimateTokenSavings,
  resolveLocalScenario,
} from "./scenarios";

const parser = createParser(formaLibrary.toJSONSchema(), "Surface");

function programFor(id: string): { title: string; code: string } {
  const program = LOCAL_PROGRAMS[id];
  if (!program) throw new Error(`Missing local program: ${id}`);
  return program;
}

function expectCleanProgram(code: string, label: string): void {
  const result = parser.parse(code);
  const diagnostics = JSON.stringify(
    {
      label,
      incomplete: result.meta.incomplete,
      errors: result.meta.errors.map((error) => `${error.code} @ ${error.path}: ${error.message}`),
      unresolved: result.meta.unresolved,
      orphaned: result.meta.orphaned,
    },
    null,
    2,
  );

  expect(result.root, diagnostics).not.toBeNull();
  expect(result.root?.typeName, diagnostics).toBe("Surface");
  expect(result.meta.incomplete, diagnostics).toBe(false);
  expect(
    result.meta.errors.map((error) => `${error.code} @ ${error.path}: ${error.message}`),
    diagnostics,
  ).toEqual([]);
  expect(result.meta.unresolved, diagnostics).toEqual([]);
  expect(result.meta.orphaned, diagnostics).toEqual([]);
}

describe("scenario catalog", () => {
  it("offers six unique flagship scenarios that all resolve locally", () => {
    expect(SCENARIO_CATALOG).toHaveLength(6);
    const ids = SCENARIO_CATALOG.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(6);
    expect(ids).toEqual(["savings", "laptop", "sprint", "travel", "rent-vs-buy", "subscriptions"]);
    for (const scenario of SCENARIO_CATALOG) {
      expect(scenario.title.length).toBeGreaterThan(0);
      expect(scenario.shortLabel.length).toBeGreaterThan(0);
      expect(scenario.prompt.length).toBeGreaterThan(0);
      expect(scenario.tag.length).toBeGreaterThan(0);
      expect(programFor(scenario.id).title.length).toBeGreaterThan(0);
      expect(resolveLocalScenario({ prompt: scenario.prompt }).id, scenario.id).toBe(scenario.id);
    }
  });
});

describe("local OpenUI programs", () => {
  it("starts every program with the Surface root statement", () => {
    for (const [id, program] of Object.entries(LOCAL_PROGRAMS)) {
      expect(program.code.split("\n")[0], id).toMatch(/^root = Surface\(\[/);
    }
  });

  for (const [id, program] of Object.entries(LOCAL_PROGRAMS)) {
    it(`${id} parses with zero errors, unresolved references or orphans`, () => {
      expectCleanProgram(program.code, id);
    });
  }
});

describe("local mergeStatements patches", () => {
  it("maps all six patches to existing base programs", () => {
    expect(Object.keys(LOCAL_PATCHES)).toHaveLength(6);
    for (const patchId of Object.keys(LOCAL_PATCHES)) {
      const target = PATCH_TARGETS[patchId];
      expect(target, patchId).toBeDefined();
      expect(LOCAL_PROGRAMS[target ?? ""], patchId).toBeDefined();
    }
    for (const patchId of Object.keys(PATCH_TARGETS)) {
      expect(LOCAL_PATCHES[patchId], patchId).toBeDefined();
    }
  });

  for (const [patchId, patchCode] of Object.entries(LOCAL_PATCHES)) {
    it(`${patchId} merges onto its base with zero errors, unresolved references or orphans`, () => {
      const base = programFor(PATCH_TARGETS[patchId] ?? "");
      const merged = mergeStatements(base.code, patchCode, "root");
      expect(merged).not.toBe(base.code);
      expectCleanProgram(merged, patchId);

      const reapplied = mergeStatements(merged, patchCode, "root");
      expect(reapplied).toBe(merged);
      expectCleanProgram(reapplied, `${patchId} reapplied`);
    });
  }

  it("savings stress updates balance, runway and chart without orphaning text", () => {
    const merged = mergeStatements(programFor("savings").code, LOCAL_PATCHES["savings-stress"] ?? "", "root");
    expect(merged).toContain("At $3,900 monthly spend");
    expect(merged).toContain("8.5% stress yield");
    expect(merged).toContain("Stress-test (8.5% yield) vs 6.5% base");
    expect(merged).toContain("mBalance = MetricTile");
    expect(merged).toContain("mRunway = MetricTile");
    expect(merged).toContain("chart = ProjectionChart");
  });

  it("laptop budget keeps the refurbished finalist under the cap", () => {
    const merged = mergeStatements(programFor("laptop").code, LOCAL_PATCHES["laptop-budget"] ?? "", "root");
    expect(merged).toContain("ThinkPad X1 (Refurb)");
    expect(merged).toContain("@FormatCurrency(1389)");
    expect(merged).toContain("Finalists under $1,500");
  });
});

describe("token savings estimate", () => {
  it("beats the JSON equivalent by more than 45% on every program", () => {
    for (const [id, program] of Object.entries(LOCAL_PROGRAMS)) {
      const savings = estimateTokenSavings(program.code);
      expect(savings, id).toBeGreaterThan(45);
      expect(savings, id).toBeLessThanOrEqual(100);
      expect(estimateJsonChars(program.code), id).toBeGreaterThan(program.code.length);
    }
  });

  it("returns zero for an empty program", () => {
    expect(estimateTokenSavings("")).toBe(0);
  });
});

describe("resolveLocalScenario", () => {
  it("returns every catalog and chained program for an explicit id", () => {
    for (const id of Object.keys(LOCAL_PROGRAMS)) {
      const resolved = resolveLocalScenario({ scenarioId: id });
      expect(resolved.id).toBe(id);
      expect(resolved.code).toBe(programFor(id).code);
    }
  });

  it("routes chained screens and flagship prompts from natural language", () => {
    expect(resolveLocalScenario({ prompt: "Build my laptop pre-purchase checklist" }).id).toBe(
      "laptop-checklist",
    );
    expect(resolveLocalScenario({ prompt: "Stress-test my savings allocation" }).id).toBe(
      "allocation",
    );
    expect(resolveLocalScenario({ prompt: "Open my savings simulator" }).id).toBe("savings");
    expect(resolveLocalScenario({ prompt: "Compare laptops under budget" }).id).toBe("laptop");
    expect(resolveLocalScenario({ prompt: "Plan my next two-week sprint" }).id).toBe("sprint");
    expect(resolveLocalScenario({ prompt: "Plan a 10-day trip to Japan" }).id).toBe("travel");
    expect(resolveLocalScenario({ prompt: "Compare renting and buying a home" }).id).toBe("rent-vs-buy");
    expect(resolveLocalScenario({ prompt: "Audit my recurring subscriptions" }).id).toBe("subscriptions");
    expect(resolveLocalScenario({ prompt: "Fix the patio door" }).id).toBe("planner");
  });

  it("routes flagship free prompts to the right screen with the right numbers", () => {
    const saveK = resolveLocalScenario({ prompt: "Save $8k at 30% for 48 months" });
    expect(saveK.id).toBe("savings");
    expect(saveK.code).toContain("$income = 8000");
    expect(saveK.code).toContain("$rate = 30");
    expect(saveK.code).toContain("$months = 48");
    expectCleanProgram(saveK.code, "save-8k");

    const saveFull = resolveLocalScenario({ prompt: "Save $8,500 at 30% for 48 months" });
    expect(saveFull.id).toBe("savings");
    expect(saveFull.code).toContain("$income = 8500");
    expect(saveFull.code).toContain("$rate = 30");
    expect(saveFull.code).toContain("$months = 48");
    expectCleanProgram(saveFull.code, "save-8500");

    const travel = resolveLocalScenario({ prompt: "10-day Japan trip for 2, €4500" });
    expect(travel.id).toBe("travel");
    expect(travel.title).toBe("Japan Trip Budget");
    expect(travel.code).toContain("$budget = 4500");
    expect(travel.code).toContain("$days = 10");
    expect(travel.code).toContain("$travelers = 2");
    expect(travel.code).toContain('"€"');
    expectCleanProgram(travel.code, "travel-4500");

    const rent = resolveLocalScenario({ prompt: "Rent, buy, or invest $2,400/mo?" });
    expect(rent.id).toBe("rent-vs-buy");
    expect(rent.code).toContain("$rent = 2400");
    expectCleanProgram(rent.code, "rent-2400");

    // Word-boundary safety: substrings inside other words never mean "rent".
    expect(resolveLocalScenario({ prompt: "Ask my parent about a different plan" }).id).toBe("planner");
    expect(resolveLocalScenario({ prompt: "Compare different laptops for my parent" }).id).toBe("laptop");

    // French flagship vocabulary routes like the English prompts.
    expect(resolveLocalScenario({ prompt: "Épargner 30% de mes revenus chaque mois" }).id).toBe("savings");
    expect(resolveLocalScenario({ prompt: "Préparer un voyage au Japon" }).id).toBe("travel");
    expect(resolveLocalScenario({ prompt: "Organiser des vacances en Italie" }).id).toBe("travel");
    expect(resolveLocalScenario({ prompt: "Choisir un pc portable" }).id).toBe("laptop");
    expect(resolveLocalScenario({ prompt: "Comparer les ordinateurs portables" }).id).toBe("laptop");
    expect(resolveLocalScenario({ prompt: "Une semaine de concentration" }).id).toBe("sprint");
    expect(resolveLocalScenario({ prompt: "Auditer mes abonnements et mes dépenses" }).id).toBe("subscriptions");
  });

  it("customizes a travel prompt into a clean Japan budget", () => {
    const resolved = resolveLocalScenario({ prompt: "Japan trip 10 days for 2, €4500" });
    expect(resolved.id).toBe("travel");
    expect(resolved.title).toBe("Japan Trip Budget");
    expect(resolved.code).toContain("$budget = 4500");
    expect(resolved.code).toContain("$days = 10");
    expect(resolved.code).toContain("$travelers = 2");
    expect(resolved.code).toContain('"€"');
    expectCleanProgram(resolved.code, "custom-travel");
  });

  it("falls back to the interactive planner for unknown ids and empty input", () => {
    expect(resolveLocalScenario({ scenarioId: "missing", prompt: "" }).id).toBe("planner");
    expect(resolveLocalScenario({}).id).toBe("planner");
  });

  it("lets an explicit id win over a conflicting prompt", () => {
    expect(resolveLocalScenario({ scenarioId: "savings", prompt: "compare laptops" }).id).toBe(
      "savings",
    );
  });
});
