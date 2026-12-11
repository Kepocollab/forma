import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Renderer } from "@openuidev/react-lang";
import {
  createParser,
  createStore,
  evaluateRoot,
  type ElementNode,
  type EvalContext,
  type EvaluationContext,
} from "@openuidev/lang-core";
import {
  CompoundTotal,
  FormatCurrency,
  HoursPerDay,
  MonthlyAmount,
  Percent,
} from "./functions";
import { formaLibrary, formaPromptOptions } from "./library";

const examples = formaPromptOptions.examples ?? [];
const schema = formaLibrary.toJSONSchema();

const functions = Object.fromEntries(
  Object.entries(schema.functions ?? {}).flatMap(([name, spec]) => {
    const fn = formaLibrary.functions?.[name]?.fn;
    return fn ? [[name, { ...spec, fn }]] : [];
  }),
);

function isElement(value: unknown): value is ElementNode {
  return typeof value === "object" && value !== null && (value as { type?: unknown }).type === "element";
}

function walk(node: ElementNode, visit: (element: ElementNode) => void): void {
  visit(node);
  for (const value of Object.values(node.props)) {
    if (isElement(value)) walk(value, visit);
    else if (Array.isArray(value)) value.filter(isElement).forEach((child) => walk(child, visit));
  }
}

function renderTree(program: string, store: ReturnType<typeof createStore>): ElementNode[] {
  const result = createParser(schema, formaLibrary.root).parse(program);
  const ctx: EvaluationContext = {
    getState: (name) => store.get(name),
    resolveRef: () => undefined,
    functions,
    actions: schema.actions,
  };
  const evalCtx: EvalContext = { ctx, library: formaLibrary, store };
  const root = evaluateRoot(result, evalCtx);
  const nodes: ElementNode[] = [];
  if (root) walk(root, (node) => nodes.push(node));
  return nodes;
}

describe("forma @Functions", () => {
  it("formats currency with grouping, custom symbols and negatives", () => {
    expect(FormatCurrency.fn({ amount: 18420, symbol: undefined })).toBe("$18,420");
    expect(FormatCurrency.fn({ amount: 1200, symbol: "€" })).toBe("€1,200");
    expect(FormatCurrency.fn({ amount: -1200, symbol: undefined })).toBe("-$1,200");
  });

  it("computes percentages, monthly amounts, compounding and hours", () => {
    expect(Percent.fn({ part: 7, total: 25 })).toBe("28%");
    expect(Percent.fn({ part: 0, total: 0 })).toBe("0%");
    expect(MonthlyAmount.fn({ income: 8200, pct: 16 })).toBe(1312);
    expect(CompoundTotal.fn({ monthly: 1000, annualRatePct: 0, months: 12 })).toBe(12000);
    expect(CompoundTotal.fn({ monthly: 1000, annualRatePct: 12, months: 12 })).toBe(12683);
    expect(HoursPerDay.fn({ weeklyHours: 22, days: 5 })).toBe("4.4 h/day");
    expect(HoursPerDay.fn({ weeklyHours: 22, days: 0 })).toBe("0 h/day");
  });
});

describe("forma library contract", () => {
  it("prompts every component, function and action", () => {
    const prompt = formaLibrary.prompt(formaPromptOptions);
    for (const name of [
      "Surface",
      "SurfaceHeader",
      "MetricStrip",
      "MetricTile",
      "SparkBar",
      "SliderControl",
      "ChoiceBar",
      "ComparisonBoard",
      "OptionRow",
      "ChecklistBoard",
      "CheckItem",
      "ActionStrip",
      "ActionButton",
      "ControlPanel",
      "SectionGrid",
      "FormatCurrency",
      "Percent",
      "CompoundTotal",
      "MonthlyAmount",
      "HoursPerDay",
      "CopySummary",
      "PatchSurface",
    ]) {
      expect(prompt).toContain(name);
    }
    expect(prompt).toContain("$binding<number>");
    expect(prompt).toContain("$binding<string>");
    expect(prompt).toContain("$binding<boolean>");
  });

  it.each(examples.map((example, index) => [index, example]))(
    "parses shipped example %i cleanly",
    (_index, example) => {
      const result = createParser(schema, "Surface").parse(example);
      expect(result.meta.errors).toEqual([]);
      expect(result.meta.unresolved).toEqual([]);
      expect(result.meta.orphaned).toEqual([]);
      expect(result.root?.typeName).toBe("Surface");
    },
  );

  it.each(examples.map((example, index) => [index, example]))(
    "renders shipped example %i to token-only HTML",
    (_index, example) => {
      const html = renderToStaticMarkup(
        createElement(Renderer, { response: example, library: formaLibrary, isStreaming: false }),
      );
      expect(html).toContain("forma-reveal");
      expect(html).toContain("tabular-nums");
      expect(html).toContain("var(--surface)");
      expect(html).not.toContain("#ffffff");
    },
  );

  it("parses nested SectionGrid and ControlPanel slots", () => {
    const program = [
      "root = Surface([grid])",
      'grid = SectionGrid("3", [metrics, panel])',
      'metrics = MetricStrip([MetricTile("Saved", "$1,200")])',
      'panel = ControlPanel("More controls", [spark])',
      'spark = SparkBar("Goal", 5, 10)',
    ].join("\n");
    const result = createParser(schema, "Surface").parse(program);
    expect(result.meta.errors).toEqual([]);
    expect(result.meta.unresolved).toEqual([]);
    expect(result.meta.orphaned).toEqual([]);
    expect(result.root?.typeName).toBe("Surface");
  });

  it("keeps state-bound values live as $variables change", () => {
    const program = examples[0] ?? "";
    const store = createStore();

    store.initialize({ $monthly: 9800, $plan: "hold" }, {});
    let nodes = renderTree(program, store);
    const tile = (label: string) => nodes.find((node) => node.typeName === "MetricTile" && node.props.label === label);

    expect(tile("Monthly burn")?.props.value).toBe("$9,800");
    expect(tile("Runway")?.props.value).toBe("18.8 mo");
    const slider = nodes.find((node) => node.typeName === "SliderControl");
    expect((slider?.props.value as { target?: string } | undefined)?.target).toBe("$monthly");

    store.set("$monthly", 12000);
    nodes = renderTree(program, store);
    expect(tile("Monthly burn")?.props.value).toBe("$12,000");
    const coverage = nodes.find((node) => node.typeName === "SparkBar");
    expect(typeof coverage?.props.current).toBe("number");
    expect(coverage?.props.target).toBe(24);
  });
});
