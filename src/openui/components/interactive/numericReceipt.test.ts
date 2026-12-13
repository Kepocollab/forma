import { describe, expect, it } from "vitest";
import { prepareNumericPickup, readNumericReceipt } from "./numericReceipt";

const program = [
  '$dose = 12', '$batches = 3', 'root = Surface([panel, metrics])',
  'panel = ControlPanel("Réglages", [dose, batches])',
  'dose = SliderControl("volume-input", "Volume", $dose, 0, 100, 1, null, "mL")',
  'batches = SliderControl("batch-input", "Volume", $batches, 1, 9, 1)',
  'metrics = MetricStrip([total, next])',
  'total = MetricTile("Total", @Round($dose * $batches, 0) + " mL")',
  'next = MetricTile("Avec réserve", @Round($dose * $batches + 5, 0) + " mL")',
].join("\n");
const change = (before: string, after: string, code = program) => code.replace(before, after);

describe("an exact mounted numeric owner", () => {
  it("uses the named control, the user's live value and its literal constraints; reads in formulas do not create writers", () => {
    const state = { $dose: 20, $batches: 3, $secret: "not part of the receipt" };
    const receipt = readNumericReceipt(program, state, "dose");
    expect(receipt).toMatchObject({ statementId: "dose", field: "$dose", name: "volume-input", label: "Volume",
      unit: "mL", min: 0, max: 100, step: 1, initial: 12, before: 20 });
    expect(JSON.stringify(receipt)).not.toMatch(/\$secret|not part|\$batches|MetricTile/u);
    expect(readNumericReceipt(program, {}, "dose")?.before).toBe(12);
    expect(readNumericReceipt(program, state, "Volume")).toBeNull();
    expect(readNumericReceipt(program, state, "batches")).toBeNull();
  });

  it.each([
    ["hidden in disclosure", change("ControlPanel", "Disclosure")],
    ["hidden in an invalid section", change('ControlPanel("Réglages"', 'SectionGrid("8"')],
    ["orphan", change("Surface([panel, metrics])", "Surface([metrics])")],
    ["duplicate mount through a shared parent", change("Surface([panel, metrics])", "Surface([panel, panel, metrics])")],
    ["duplicate declaration", program + '\n$dose = 21'],
    ["nonliteral initializer", change("$dose = 12", "$dose = 6 + 6")],
    ["computed binding", change('"Volume", $dose, 0', '"Volume", $dose * 2, 0')],
    ["dynamic bound", change('$dose, 0, 100, 1', '$dose, 0, $batches, 1')],
    ["invalid bounds", change('$dose, 0, 100, 1', '$dose, 100, 0, 1')],
    ["invalid step", change('$dose, 0, 100, 1', '$dose, 0, 100, 0')],
    ["nonliteral unit reference", change('null, "mL")', 'null, unit)') + '\nunit = "mL"'],
    ["label is not a unit", change('"Volume", $dose, 0, 100, 1, null, "mL")', '"Volume (mL)", $dose, 0, 100, 1)')],
    ["milli vs mega casing", change('null, "mL")', 'null, "ML")')],
    ["financial control", change('null, "mL")', 'null, "EUR")')],
    ["two displayed units", change('null, "mL")', '"L", "mL")')],
    ["a second slider writes", change('"batch-input", "Volume", $batches', '"batch-input", "Volume", $dose')],
    ["a day column writes", change("Surface([panel, metrics])", "Surface([panel, metrics, days])") +
      '\ndays = DayMeasure("Drying days", $dose, 100, "en")'],
    ["a sculpted result writes", change("Surface([panel, metrics])", "Surface([panel, metrics, chart])") +
      '\nchart = ProjectionChart("Chart", [1, 2], null, null, null, null, null, null, $dose, 0, 100)'],
    ["an action writes", change("Surface([panel, metrics])", "Surface([panel, metrics, actions])") +
      '\nactions = ActionStrip([ActionButton("Mettre à 20", "primary", @Set($dose, 20))])'],
  ])("does not prove a target that is %s", (_label, code) => {
    expect(readNumericReceipt(code, {}, "dose")).toBeNull();
  });

  it.each([NaN, Infinity, "12", null, undefined, 101, 12.1])("does not treat %s as the current valid value", live => {
    expect(readNumericReceipt(program, { $dose: live }, "dose")).toBeNull();
  });
});

describe("one precise local write", () => {
  it("converts 0,025 L to 25 mL and produces only the variable change, never an altered program or other state", () => {
    const state = Object.freeze({ $dose: 12, $batches: 3, $extra: "not copied" });
    const receipt = readNumericReceipt(program, state, "dose")!;
    expect(prepareNumericPickup(program, state, receipt, "0,025 L", "fr")).toEqual({
      ok: true, value: 25, display: "25 mL", converted: true, stateChanges: { $dose: 25 },
    });
    expect(state).toEqual({ $dose: 12, $batches: 3, $extra: "not copied" });
    expect(prepareNumericPickup(program, { ...state, $batches: 5 }, receipt, "25 mL", "fr")).toMatchObject({
      ok: true, converted: false, stateChanges: { $dose: 25 },
    });
  });

  it.each([
    ["12 mL", "same"], ["25", "unclear"], ["1,234 mL", "unclear"], ["12 ML", "unclear"],
    ["25 kg", "incompatible"], ["0,0255 L", "step"], ["101 mL", "bounds"], ["-1 mL", "bounds"],
  ])("refuses the false or inexact replacement %s", (source, reason) => {
    const receipt = readNumericReceipt(program, {}, "dose")!;
    expect(prepareNumericPickup(program, {}, receipt, source, "fr")).toEqual({ ok: false, reason });
  });

  it("uses an exact decimal step anchored at min, and refuses misleading displayed precision", () => {
    const grid = change('$dose, 0, 100, 1', '$dose, 0.01, 100, 0.02', change("$dose = 12", "$dose = 0.03"));
    const receipt = readNumericReceipt(grid, {}, "dose")!;
    expect(prepareNumericPickup(grid, {}, receipt, "0,07 mL", "fr")).toMatchObject({ ok: true, value: 0.07 });
    expect(prepareNumericPickup(grid, {}, receipt, "0,08 mL", "fr")).toEqual({ ok: false, reason: "step" });
    const decimal = change('$dose, 0, 100, 1, null, "mL"', '$dose, 0, 1, 0.001, null, "L"', change("$dose = 12", "$dose = 0.2"));
    expect(prepareNumericPickup(decimal, {}, readNumericReceipt(decimal, {}, "dose")!, "25 mL", "fr"))
      .toEqual({ ok: false, reason: "rounded" });
    expect(readNumericReceipt(decimal, { $dose: 0.025 }, "dose")).toBeNull();
  });

  it("cannot replay a stale, altered or serialized preview against current code and field state", () => {
    const receipt = readNumericReceipt(program, {}, "dose")!;
    for (const [code, state, witness] of [
      [program, { $dose: 13 }, receipt],
      [change("+ 5", "+ 6"), {}, receipt],
      [program, {}, { ...receipt, field: "$batches" }],
      [program, {}, JSON.parse(JSON.stringify(receipt)) as typeof receipt],
    ] as const) expect(prepareNumericPickup(code, state, witness, "25 mL", "fr")).toEqual({ ok: false, reason: "stale" });
  });
});
