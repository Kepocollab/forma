import { createParser } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { customizeProgramWithPrompt, parsePromptNumbers } from "./paramParser";
import { LOCAL_PROGRAMS, resolveLocalScenario } from "./scenarios";

const parser = createParser(formaLibrary.toJSONSchema(), "Surface");

function expectClean(code: string, label: string): void {
  const result = parser.parse(code);
  const diagnostics = JSON.stringify(
    {
      label,
      errors: result.meta.errors.map((error) => `${error.code} @ ${error.path}: ${error.message}`),
      unresolved: result.meta.unresolved,
      orphaned: result.meta.orphaned,
    },
    null,
    2,
  );
  expect(result.root?.typeName, diagnostics).toBe("Surface");
  expect(result.meta.errors, diagnostics).toEqual([]);
  expect(result.meta.unresolved, diagnostics).toEqual([]);
  expect(result.meta.orphaned, diagnostics).toEqual([]);
}

function customize(scenarioId: string, prompt: string): { title: string; code: string } {
  const base = LOCAL_PROGRAMS[scenarioId];
  if (!base) throw new Error(`Missing program: ${scenarioId}`);
  return customizeProgramWithPrompt(scenarioId, base.title, base.code, prompt);
}

describe("parsePromptNumbers", () => {
  it("reads an English trip prompt with destination, days, party and euros", () => {
    const parsed = parsePromptNumbers("Japan trip 10 days for 2, €4500");
    expect(parsed.amount).toBe(4500);
    expect(parsed.days).toBe(10);
    expect(parsed.people).toBe(2);
    expect(parsed.currency).toBe("€");
    expect(parsed.destination).toBe("Japan");
  });

  it("reads a French trip prompt with thousands separated by a space", () => {
    const parsed = parsePromptNumbers("voyage au Japon 12 jours pour 3 personnes avec 4 500 €");
    expect(parsed.amounts).toContain(4500);
    expect(parsed.days).toBe(12);
    expect(parsed.people).toBe(3);
    expect(parsed.currency).toBe("€");
    expect(parsed.destination).toBe("Japon");
  });

  it("expands k multipliers, thousands separators and decimal commas", () => {
    expect(parsePromptNumbers("£450k apartment").amount).toBe(450000);
    expect(parsePromptNumbers("budget 4,500 total").amount).toBe(4500);
    expect(parsePromptNumbers("€4,5k trip").amount).toBe(4500);
    expect(parsePromptNumbers("$1,234,567 estate").amount).toBe(1234567);
  });

  it("reads percentages, horizons, hours and party sizes independently", () => {
    const parsed = parsePromptNumbers("Save 30% over 4 years and 6 months with 32 hours for 3 travelers");
    expect(parsed.percent).toBe(30);
    expect(parsed.years).toBe(4);
    expect(parsed.months).toBe(6);
    expect(parsed.hours).toBe(32);
    expect(parsed.people).toBe(3);
  });

  it("reads hyphenated durations such as 10-day and 3-month", () => {
    const parsed = parsePromptNumbers("a 10-day trip for 2 with a 3-month runway");
    expect(parsed.days).toBe(10);
    expect(parsed.months).toBe(3);
    expect(parsed.people).toBe(2);
  });

  it("returns empty signals for blank or number-free prompts", () => {
    const blank = parsePromptNumbers("   ");
    expect(blank.amount).toBeNull();
    expect(blank.amounts).toEqual([]);
    expect(blank.percent).toBeNull();
    expect(blank.days).toBeNull();
    expect(blank.destination).toBeNull();
    expect(parsePromptNumbers("make it calmer").amount).toBeNull();
  });

  it("ignores ordinary words that look like prepositions", () => {
    expect(parsePromptNumbers("check in the details").destination).toBeNull();
    expect(parsePromptNumbers("save in my budget").destination).toBeNull();
  });
});

describe("customizeProgramWithPrompt", () => {
  it("turns a Japan prompt into a €4,500 budget with a widened slider", () => {
    const result = customize("travel", "Japan trip 12 days for 3 travelers, €9500");
    expect(result.title).toBe("Japan Trip Budget");
    expect(result.code).toContain("$budget = 9500");
    expect(result.code).toContain("$days = 12");
    expect(result.code).toContain("$travelers = 3");
    expect(result.code).toContain('"€"');
    expect(result.code).toContain('SliderControl("budget", "Trip budget", $budget, 500, 9500');
    expect(result.code).toContain('SurfaceHeader("Japan Trip Budget"');
    expectClean(result.code, "travel");
  });

  it("rewrites savings income, rate, horizon and currency", () => {
    const result = customize("savings", "Save 30% of my €6000 income over 4 years");
    expect(result.code).toContain("$income = 6000");
    expect(result.code).toContain("$rate = 30");
    expect(result.code).toContain("$months = 48");
    expect(result.code).toContain('@FormatCurrency($income, "€")');
    expect(result.code).toContain('SliderControl("income", "Monthly income", $income, 2000, 12000, 100, "€"');
    expectClean(result.code, "savings");
  });

  it("widens the savings sliders when the prompt exceeds both defaults", () => {
    const result = customize("savings", "income 20000 over 120 months at 18%");
    expect(result.code).toContain("$income = 20000");
    expect(result.code).toContain("$months = 120");
    expect(result.code).toContain("2000, 20000, 100");
    expect(result.code).toContain("6, 120, 6");
    expectClean(result.code, "savings-wide");
  });

  it("reweights the laptop matrix and rewrites the budget badge", () => {
    const result = customize("laptop", "Battery matters most under $2,200");
    expect(result.code).toContain("$wBattery = 60");
    expect(result.code).toContain("$wValue = 25");
    expect(result.code).toContain("$wPortability = 15");
    expect(result.code).toContain('"Under $2,200"');
    expectClean(result.code, "laptop");
  });

  it("switches sprint mode and hours", () => {
    const result = customize("sprint", "Manager mode with 35 hours");
    expect(result.code).toContain("$focus = 35");
    expect(result.code).toContain('$mode = "Manager"');
    expectClean(result.code, "sprint");
  });

  it("maps rent, price, down payment and horizon for rent-vs-buy", () => {
    const result = customize("rent-vs-buy", "rent 1800, buy a €450k apartment with 15% down for 12 years");
    expect(result.code).toContain("$rent = 1800");
    expect(result.code).toContain("$price = 450000");
    expect(result.code).toContain("$downPct = 15");
    expect(result.code).toContain('$horizon = "12 yr"');
    expect(result.code).not.toContain("$years");
    expect(result.code).toContain('["5 yr", "10 yr", "12 yr", "15 yr", "20 yr"]');
    expect(result.code).toContain('years = $horizon == "5 yr" ? 5 : ($horizon == "12 yr" ? 12 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10)))');
    expect(result.code).toContain('"€"');
    expectClean(result.code, "rent");
  });

  it("selects preset horizons without duplicating choices, in English and French", () => {
    const presets = '["5 yr", "10 yr", "15 yr", "20 yr"]';
    const baseExpr = 'years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))';
    for (const [prompt, label] of [
      ["Rent vs Buy for 15 years", "15 yr"], ["Rent vs Buy for 10 years", "10 yr"],
      ["Rent vs Buy for 5 years", "5 yr"], ["Louer ou acheter sur 15 ans", "15 yr"],
      ["Louer ou acheter sur 20 années", "20 yr"],
    ] as Array<[string, string]>) {
      const result = customize("rent-vs-buy", prompt);
      expect(result.code, prompt).toContain(`$horizon = "${label}"`);
      expect(result.code, prompt).toContain(presets);
      expect(result.code, prompt).toContain(baseExpr);
      expect(result.code, prompt).not.toContain("$years");
      expectClean(result.code, `rent-preset-${label}`);
    }
  });

  it("adds one sorted custom choice for non-preset horizons, in English and French", () => {
    for (const prompt of ["Rent vs Buy for 12 years", "Louer ou acheter sur 12 ans", "sur 12 années"]) {
      const result = customize("rent-vs-buy", prompt);
      expect(result.code, prompt).toContain('$horizon = "12 yr"');
      expect(result.code.match(/"12 yr"/g), prompt).toHaveLength(3); // $horizon init + option + branch
      expect(result.code, prompt).toContain('["5 yr", "10 yr", "12 yr", "15 yr", "20 yr"]');
      expect(result.code, prompt).not.toContain("$years");
      expectClean(result.code, "rent-custom-12");
    }
    const seven = customize("rent-vs-buy", "Rent vs Buy for 7 years");
    expect(seven.code).toContain('["5 yr", "7 yr", "10 yr", "15 yr", "20 yr"]');
    expect(seven.code).toContain('$horizon == "7 yr" ? 7');
    expectClean(seven.code, "rent-custom-7");
  });

  it("preserves the wider supported year range and derives years from months", () => {
    const thirty = customize("rent-vs-buy", "Rent vs Buy for 30 years");
    expect(thirty.code).toContain('$horizon = "30 yr"');
    expect(thirty.code).toContain('["5 yr", "10 yr", "15 yr", "20 yr", "30 yr"]');
    expectClean(thirty.code, "rent-custom-30");
    const months = customize("rent-vs-buy", "rent 2400 over 120 months");
    expect(months.code).toContain('$horizon = "10 yr"');
    expect(months.code).toContain('["5 yr", "10 yr", "15 yr", "20 yr"]');
    expectClean(months.code, "rent-months-120");
  });

  it("maps burn and cap for the subscription audit", () => {
    const result = customize("subscriptions", "burn is 420 with a cap of 300");
    expect(result.code).toContain("$monthlyBurn = 420");
    expect(result.code).toContain("$cap = 300");
    expectClean(result.code, "subscriptions");
  });

  it("returns the untouched program for an empty prompt", () => {
    for (const [id, program] of Object.entries(LOCAL_PROGRAMS)) {
      const result = customizeProgramWithPrompt(id, program.title, program.code, "  ");
      expect(result.title, id).toBe(program.title);
      expect(result.code, id).toBe(program.code);
    }
  });

  it("keeps every customized flagship program at zero OpenUI errors", () => {
    const prompts: Array<[string, string]> = [
      ["savings", "Save 30% of my €6000 income over 4 years"],
      ["laptop", "Portability matters most under £1800"],
      ["sprint", "Deep work 30 hours this week"],
      ["travel", "Japan trip 12 days for 3 travelers, €9500"],
      ["rent-vs-buy", "rent 1800, buy a €450k apartment with 15% down for 12 years"],
      ["subscriptions", "burn is 420 with a cap of 300"],
    ];
    for (const [id, prompt] of prompts) {
      const result = customize(id, prompt);
      expectClean(result.code, id);
    }
  });
});

describe("universal instant prompts", () => {
  it("turns Lisbon vs Tokyo vs Berlin into a clean WeightedMatrix", () => {
    const result = resolveLocalScenario({ prompt: "Compare Lisbon vs Tokyo vs Berlin" });
    expect(result.id).toBe("universal-compare");
    expect(result.code).toContain("WeightedMatrix(");
    expect(result.code).toContain('MatrixCandidate("lisbon", "Lisbon"');
    expect(result.code).toContain('"Tokyo"');
    expect(result.code).toContain('"Berlin"');
    expect(result.code).toContain('MatrixCriterion("w-quality", "Quality"');
    expect(result.code).toContain('MatrixCriterion("w-cost", "Cost"');
    expect(result.code).toContain('MatrixCriterion("w-fit", "Fit"');
    expectClean(result.code, "universal-cities");
  });

  it("handles Postgres vs SQLite vs DuckDB and generic product comparisons", () => {
    const databases = resolveLocalScenario({ prompt: "Postgres vs SQLite vs DuckDB" });
    expect(databases.id).toBe("universal-compare");
    expect(databases.code).toContain('"Postgres"');
    expect(databases.code).toContain('"SQLite"');
    expect(databases.code).toContain('"DuckDB"');
    expectClean(databases.code, "universal-databases");
    const laptops = resolveLocalScenario({ prompt: "MacBook vs ThinkPad vs Dell" });
    expect(laptops.id).toBe("universal-compare");
    expect(laptops.code).toContain('"MacBook"');
    expectClean(laptops.code, "universal-laptops");
  });

  it("strips a trailing for-phrase from the last candidate", () => {
    const result = resolveLocalScenario({ prompt: "Lisbon vs Tokyo vs Berlin for remote work" });
    expect(result.id).toBe("universal-compare");
    expect(result.code).toContain('"Berlin"');
    expect(result.code).not.toContain("Berlin for remote work");
    expectClean(result.code, "universal-remote-work");
  });

  it("keeps the rent-vs-buy flagship prompt on rent-vs-buy", () => {
    const result = resolveLocalScenario({ prompt: "Rent $2,400 vs buy $480k" });
    expect(result.id).toBe("rent-vs-buy");
    expectClean(result.code, "rent-flagship-guard");
  });

  it("turns a 12-week marathon prompt into a clean TimelineBoard plan", () => {
    const result = resolveLocalScenario({ prompt: "12-week marathon training" });
    expect(result.id).toBe("universal-plan");
    expect(result.title).toBe("Marathon Training");
    expect(result.code).toContain("$horizon = 12");
    expect(result.code).toContain('TimelineBoard("12-week milestones"');
    expect(result.code).toContain('"Weeks 1-3"');
    expect(result.code).toContain('"Weeks 10-12"');
    expect(result.code).toContain("SliderControl(");
    expect(result.code).toContain("SparkBar(");
    expect(result.code).toContain("MetricStrip(");
    expectClean(result.code, "universal-marathon");
  });

  it("turns a 5-day product launch prompt into a day plan", () => {
    const result = resolveLocalScenario({ prompt: "5-day product launch plan" });
    expect(result.id).toBe("universal-plan");
    expect(result.title).toBe("Product Launch");
    expect(result.code).toContain("$horizon = 5");
    expect(result.code).toContain('TimelineBoard("5-day milestones"');
    expect(result.code).toContain('"Day 1"');
    expect(result.code).toContain('"Days 4-5"');
    expectClean(result.code, "universal-launch");
  });

  it("keeps travel and savings flagship prompts on their scenarios", () => {
    expect(resolveLocalScenario({ prompt: "10-day Japan trip for 2, €4500" }).id).toBe("travel");
    const savings = resolveLocalScenario({ prompt: "Save $8k at 30% for 48 months" });
    expect(savings.id).toBe("savings");
    expectClean(savings.code, "savings-flagship-guard");
  });
});
