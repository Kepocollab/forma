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
  CompoundSeries,
  CompoundTotal,
  FormatCurrency,
  HoursPerDay,
  LinearSeries,
  MonthlyAmount, OffsetSeries,
  Percent,
} from "./functions";
import { formaLibrary, formaPromptOptions } from "./library";
import { runwayExample } from "./promptExamples";
import { PLOT_B, PLOT_T, buildProjectionGeometry, computeDomain } from "./components/blocks/projectionMath";
import { rankCandidates, type WeightedCandidate } from "./components/interactive/weightedContext";
import { PatchHighlightProvider, patchAttrs, usePatchHighlight } from "./patchHighlight";
function PatchProbe({ symbol }: { symbol: string }) { const { bind, isPatched, pulseKey } = usePatchHighlight(() => ({ "data-openui-source": symbol })); return createElement("div", { ...bind, ...patchAttrs(isPatched, pulseKey) }); }
const candidate = (id: string, scores: number[]): WeightedCandidate => ({ id, name: id, meta: "", scores, highlight: "", tradeoff: "" });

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

  it("generates aligned CompoundSeries and LinearSeries curves", () => {
    const compound = CompoundSeries.fn({ monthly: 1000, annualRatePct: 12, months: 12 });
    const linear = LinearSeries.fn({ monthly: 1000, months: 12 });
    expect(compound.length).toBe(linear.length);
    expect(compound[0]).toBe(0);
    expect(linear[0]).toBe(0);
    expect(compound[compound.length - 1]).toBe(CompoundTotal.fn({ monthly: 1000, annualRatePct: 12, months: 12 }));
    expect(linear[linear.length - 1]).toBe(12000);
    expect(CompoundSeries.fn({ monthly: 500, annualRatePct: 6.5, months: 36 }).length).toBe(25);
    expect(OffsetSeries.fn({ points: [0, 10.4, 20.6], offset: -24000 })).toEqual([-24000, -23990, -23979]);
    expect(OffsetSeries.fn({ points: [100, 200], offset: Number.NaN })).toEqual([100, 200]);
    expect(OffsetSeries.fn({ points: [], offset: 5000 })).toEqual([]);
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
      "ProjectionChart",
      "SparkBar",
      "SliderControl",
      "ChoiceBar",
      "ComparisonBoard",
      "OptionRow",
      "WeightedMatrix",
      "MatrixCriterion",
      "MatrixCandidate",
      "BudgetSplit",
      "BudgetSlice",
      "TimelineBoard",
      "TimelineItem",
      "ChecklistBoard",
      "CheckItem",
      "ActionStrip",
      "ActionButton",
      "ControlPanel",
      "SectionGrid",
      "FormatCurrency",
      "Percent",
      "CompoundTotal",
      "CompoundSeries",
      "LinearSeries",
      "MonthlyAmount", "OffsetSeries",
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
    "parses and renders shipped example %i cleanly",
    (_index, example) => {
      const result = createParser(schema, "Surface").parse(example);
      expect(result.meta.errors).toEqual([]);
      expect(result.meta.unresolved).toEqual([]);
      expect(result.meta.orphaned).toEqual([]);
      expect(result.root?.typeName).toBe("Surface");
      const html = renderToStaticMarkup(
        createElement(Renderer, { response: example, library: formaLibrary, isStreaming: false }),
      );
      expect(html).toContain("forma-reveal");
      if (example.includes("EvidenceGrid(")) expect(html).toContain('data-evidence-status="missing"');
      else expect(html).toContain("tabular-nums");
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
    const program = runwayExample;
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

  it("evaluates and renders ProjectionChart with reactive $state curves, baseline and target line", () => {
    const reactiveProgram = [
      "$monthly = 1200", "$months = 24", "root = Surface([head, chart])", 'head = SurfaceHeader("Growth", "Live")',
      'chart = ProjectionChart("Projected balance", @CompoundSeries($monthly, 6.5, $months), $months + " months", 30000, @LinearSeries($monthly, $months), "$")',
    ].join("\n");
    const parsed = createParser(schema, "Surface").parse(reactiveProgram);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);

    const store = createStore();
    store.initialize({ $monthly: 1200, $months: 24 }, {});
    let nodes = renderTree(reactiveProgram, store);
    let chart = nodes.find((node) => node.typeName === "ProjectionChart");
    const initialPoints = chart?.props.points as number[];
    expect(initialPoints).toHaveLength(25);
    expect(initialPoints[24]).toBe(CompoundTotal.fn({ monthly: 1200, annualRatePct: 6.5, months: 24 }));

    store.set("$monthly", 2400);
    nodes = renderTree(reactiveProgram, store);
    chart = nodes.find((node) => node.typeName === "ProjectionChart");
    expect((chart?.props.points as number[])[24]).toBe(CompoundTotal.fn({ monthly: 2400, annualRatePct: 6.5, months: 24 }));

    const staticProgram = ["root = Surface([head, chart])", 'head = SurfaceHeader("Growth", "Live")', 'chart = ProjectionChart("Projected balance", @CompoundSeries(1200, 6.5, 24), "24 months", 30000, @LinearSeries(1200, 24), "$")'].join("\n");
    const html = renderToStaticMarkup(
      createElement(Renderer, { response: staticProgram, library: formaLibrary, isStreaming: false }),
    );
    expect(html).toContain("<svg");
    expect(html).toContain("Projected balance");
    expect(html).toContain("24 mo");
    expect(html).toContain("Target $30,000");
    expect(html).toContain("vs base");
    expect(html).not.toContain("#ffffff");
    const crossProgram = ["root = Surface([head, chart])", 'head = SurfaceHeader("Rent vs buy", "Live")', 'chart = ProjectionChart("Buy net wealth", @OffsetSeries([0, 8000, 16000, 28000, 36000], -24000), "10 years", null, [0, 0, 0, 0, 0], "$")'].join("\n");
    const crossHtml = renderToStaticMarkup(createElement(Renderer, { response: crossProgram, library: formaLibrary, isStreaming: false }));
    expect(crossHtml).toContain('data-testid="forma-breakeven"'); expect(crossHtml).toContain("Break-even · Yr 6.7");
  });

  it("parses and renders WeightedMatrix, BudgetSplit and TimelineBoard cleanly", () => {
    const signatureProgram = [
      '$pick = "alpha"', "$w1 = 60", "$w2 = 40", "$s1 = 65", "$s2 = 35",
      '$phase = "All"', "$t1 = true", "$t2 = false", "root = Surface([head, matrix, split, timeline])", 'head = SurfaceHeader("Signatures", "3 blocks")',
      'matrix = WeightedMatrix("Pick one", $pick, [c1, c2], [cand1, cand2])', 'c1 = MatrixCriterion("c1", "Speed", $w1)', 'c2 = MatrixCriterion("c2", "Cost", $w2)',
      'cand1 = MatrixCandidate("alpha", "Alpha", "$100", [92, 80], "Fast", "Higher cost", "Best")', 'cand2 = MatrixCandidate("beta", "Beta", "$70", [74, 95], "Affordable", "Slower")',
      'split = BudgetSplit("Monthly split", 2000, " / mo", [sl1, sl2], "$")', 'sl1 = BudgetSlice("sl1", "Core", $s1, 60, "signal")', 'sl2 = BudgetSlice("sl2", "Buffer", $s2, 40, "positive")',
      'timeline = TimelineBoard("Milestones", $phase, [ti1, ti2])', 'ti1 = TimelineItem("ti1", "Phase 1", "Draft spec", "Mon", $t1, "Morning block")', 'ti2 = TimelineItem("ti2", "Phase 2", "Ship slice", "Fri", $t2)',
    ].join("\n");
    const parsed = createParser(schema, "Surface").parse(signatureProgram);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
    const html = renderToStaticMarkup(
      createElement(Renderer, { response: signatureProgram, library: formaLibrary, isStreaming: false }),
    );
    expect(html).toContain("Pick one");
    expect(html).toContain("Monthly split");
    expect(html).toContain("$2,000 / mo");
    expect(html).toContain("Draft spec");
    expect(html).toContain("Ship slice");
    expect(html).toContain("tabular-nums");
    expect(html).not.toContain("#ffffff");
  });
});
describe("Slow Burn craft math", () => {
  it("keeps dynamic chart ticks tight without jumping to 100k", () => {
    const domain = computeDomain([0, 82434]);
    expect(domain.max).toBeLessThanOrEqual(90000);
    expect(computeDomain([0, 84953]).max).toBeLessThanOrEqual(95000);
    expect(computeDomain([0, 49460]).yTicks).toEqual([0, 20000, 40000, 60000]);
    expect(domain.max).toBeGreaterThanOrEqual(82434);
    expect(domain.yTicks.length).toBeGreaterThanOrEqual(3); expect(domain.yTicks[0]).toBe(domain.min);
    expect(domain.yTicks.at(-1)).toBe(domain.max);
  });
  it("detects exact interpolated break-even and shifts it earlier as the primary rises", () => {
    const zeros = [0, 0, 0, 0, 0];
    const early = buildProjectionGeometry({ rawPoints: [-24000, -16000, -8000, 4000, 12000], rawBaseline: zeros });
    expect(early.breakEven?.index).toBeCloseTo(2 + 2 / 3, 10);
    expect(early.breakEven?.fraction).toBeCloseTo(2 / 3, 10);
    expect(early.breakEven?.value).toBeCloseTo(0, 8);
    expect(early.zeroY).not.toBeNull(); expect(early.zeroY!).toBeGreaterThanOrEqual(PLOT_T); expect(early.zeroY!).toBeLessThanOrEqual(PLOT_B);
    expect(computeDomain([-24000, 48000]).zeroY).not.toBeNull();
    const risen = buildProjectionGeometry({ rawPoints: [-24000, -8000, 8000, 16000, 24000], rawBaseline: zeros });
    expect(risen.breakEven?.fraction).toBeCloseTo(0.375, 10); expect(risen.breakEven!.fraction).toBeLessThan(early.breakEven!.fraction);
    expect(buildProjectionGeometry({ rawPoints: [1, 2, 3] }).breakEven).toBeNull();
  });
  it("reorders candidates live as weights shift", () => {
    const list = [candidate("alpha", [90, 40]), candidate("beta", [40, 95])];
    expect(rankCandidates(list, [0.7, 0.3]).map((entry) => entry.id)).toEqual(["alpha", "beta"]);
    expect(rankCandidates(list, [0.2, 0.8]).map((entry) => entry.id)).toEqual(["beta", "alpha"]);
  });
  it("marks only patched symbols through the provider", () => {
    const html = renderToStaticMarkup(
      createElement(PatchHighlightProvider, {
        patchedSymbols: new Set(["chart"]), pulseKey: 3,
        children: ["chart", "idle"].map((symbol) => createElement(PatchProbe, { key: symbol, symbol })),
      }),
    );
    expect(html).toContain('data-openui-source="chart"');
    expect(html).toContain('data-forma-patched="true"');
    expect(html).toContain('data-patch-key="3"');
    expect(html).not.toMatch(/data-openui-source="idle"[^>]*data-forma-patched/);
  });
});
