import { mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { guardDestructivePatch, validateOpenUiProgram } from "./liveRepair";
import { readRefineProgram } from "./refineLists";
import { visibleEditErrors } from "./visibleEditContract";
import { applyInstantRefine } from "./patchClient";

const save = '$budget = 90\nroot = Surface([amount, metrics])\namount = SliderControl("budget", "Supply budget", $budget, 0, 500, 1, "€")\nmetrics = MetricStrip([MetricTile("Budget", @FormatCurrency($budget, "€"))])';
const converted = '$budget = 154\namount = SliderControl("budget", "Supply budget", $budget, 0, 550, 1.1, "$")\nmetrics = MetricStrip([MetricTile("Budget", @FormatCurrency($budget, "$"))])';
const currentState = { $budget: 140 };
const exchange = "Convert Supply budget from EUR to USD at 1 EUR = 1.1 USD.";

describe("currency changes have an explicit, local basis", () => {
  it("rejects a result calculated with a rate the person did not give", () => {
    const mergedCode = mergeStatements(save, converted, "root");
    expect(validateOpenUiProgram(mergedCode)).toEqual({ ok: true, errors: [] });
    const candidate = guardDestructivePatch({ currentCode: save, patchCode: converted, mergedCode, instruction: "Convert Supply budget from EUR to USD.", liveState: currentState });
    expect(candidate.shouldRepair).toBe(true);
    expect(candidate.errors.join(" ")).toContain("explicit exchange rate");
  });

  it("allows a named conversion at the supplied rate only when the amount and the live readout agree", () => {
    const options = { currentCode: save, patchCode: converted, instruction: exchange, liveState: currentState };
    const exact = guardDestructivePatch(options);
    const oldReadout = 'metrics = MetricStrip([MetricTile("Budget", @FormatCurrency($budget, "€"))])';
    expect(exact.shouldRepair).toBe(false);
    expect(guardDestructivePatch({ ...options, patchCode: converted.replace("$budget = 154", "$budget = 155") }).shouldRepair).toBe(true);
    expect(guardDestructivePatch({ ...options, patchCode: converted.split("\n").slice(0, 2).concat(oldReadout).join("\n") }).shouldRepair).toBe(true);
  });

  it("supports a supplied exchange rate in Instant without requiring any provider", () => {
    const result = applyInstantRefine(save, exchange, currentState);
    expect(result?.stateChanges).toEqual({ $budget: 154 });
    expect(result?.mergedCode).toContain('@FormatCurrency($budget, "$")');
    expect(result?.mergedCode).toContain('550, 1.1, "$"');
    expect(validateOpenUiProgram(result?.mergedCode ?? "").ok).toBe(true);
  });
});

describe("a calculated chart must remain tied to the right real inputs", () => {
  const source = '$rate = 90\n$other = 50\nroot = Surface([r, p, chart])\nr = SliderControl("r", "Current quote", $rate, 0, 500, 1, "€")\np = SliderControl("p", "Old quote", $other, 0, 500, 1, "€")\nchart = ProjectionChart("Cost after twelve months", series, "12 months", null, null, "€")\nseries = @LinearSeries($rate, 12)';
  const state = { $rate: 140, $other: 200 };
  it("rejects a frozen series or an unrelated reactive series on returning to a workspace", () => {
    const previous = readRefineProgram(source);
    for (const bad of ["series = @LinearSeries($other, 12)", "series = @LinearSeries(140, 12)"]) {
      const revised = mergeStatements(source, bad, "root");
      expect(validateOpenUiProgram(revised)).toEqual({ ok: true, errors: [] });
      expect(visibleEditErrors(previous, readRefineProgram(revised), { liveState: state, retainLabels: true })).not.toEqual([]);
    }
    const aliasOnly = source.replace(", series,", ", curve,").replace("series = ", "curve = ");
    expect(visibleEditErrors(previous, readRefineProgram(aliasOnly), { liveState: state, retainLabels: true })).toEqual([]);
  });
});

// An absolute setter must inspect the entered currency, not just its digits.
it("does not turn a dollar amount into euros just because the number parses", () => {
  const result = guardDestructivePatch({ currentCode: save, patchCode: "$budget = 200",
    instruction: "Set the Supply budget to $200.", liveState: currentState });
  expect(result.shouldRepair).toBe(true);
  expect(result.errors.join(" ")).toContain("EUR");
});

it("does not reinterpret a numerical observation as an Instant directive to edit a saved field", () => {
  const observed = applyInstantRefine(save, "Current supplier sent a sample for 50.", currentState);
  expect(observed).toBeNull();
});
