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
  it("offers three unique flagship scenarios that all resolve locally", () => {
    expect(SCENARIO_CATALOG).toHaveLength(3);
    const ids = SCENARIO_CATALOG.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(3);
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
  it("maps every patch to an existing base program", () => {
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

  it("routes chained screens from natural language prompts", () => {
    expect(resolveLocalScenario({ prompt: "Build my laptop pre-purchase checklist" }).id).toBe(
      "laptop-checklist",
    );
    expect(resolveLocalScenario({ prompt: "Stress-test my savings allocation" }).id).toBe(
      "allocation",
    );
    expect(resolveLocalScenario({ prompt: "Open my savings simulator" }).id).toBe("savings");
    expect(resolveLocalScenario({ prompt: "Compare laptops under budget" }).id).toBe("laptop");
    expect(resolveLocalScenario({ prompt: "Plan my next two-week sprint" }).id).toBe("sprint");
    expect(resolveLocalScenario({ prompt: "Fix the patio door" }).id).toBe("planner");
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
