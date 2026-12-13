import { describe, expect, it } from "vitest";
import { validateOpenUiProgram } from "./liveRepair";
import { resolveProgramState } from "./openuiParser";
import { applyInstantRefine, streamOpenUiPatch } from "./patchClient";
import { resolveLocalScenario } from "./scenarios";

const income = resolveLocalScenario({ scenarioId: "income" }).code;
const running = resolveLocalScenario({ scenarioId: "running" }).code;

function refine(currentCode: string, instruction: string, liveState: Record<string, unknown>) {
  return streamOpenUiPatch({
    currentCode, instruction, liveState, patchId: "refine-in-place",
    mode: "instant", delayMs: 0, signal: new AbortController().signal,
  });
}

describe("Instant numeric refinements after dragging a slider", () => {
  it.each(["150", "$150", "150 dollars"])("applies the requested hourly rate of %s to code and hydrated state", async amount => {
    const state = { $rate: 125, $billable: 33, $taxReserve: 25 };
    const result = await refine(income, `Set my hourly rate to ${amount}`, state);
    expect(result.stateChanges).toEqual({ $rate: 150 });
    expect(result.patchCode).toContain("$rate = 150");
    expect(resolveProgramState(result.mergedCode, {})).toMatchObject({ $rate: 150, $billable: 33, $taxReserve: 25 });
    expect(state.$rate).toBe(125);
    expect(validateOpenUiProgram(result.mergedCode).ok).toBe(true);
  });

  it("preserves checked steps and the selected day while moving from 34 to 40 km", async () => {
    const result = await refine(running, "Set my weekly distance to 40 km", { $weeklyKm: 34, $longDay: "Saturday", $t2: true });
    expect(result.stateChanges).toEqual({ $weeklyKm: 40 });
    expect(resolveProgramState(result.mergedCode, {})).toMatchObject({ $weeklyKm: 40, $longDay: "Saturday", $t2: true });
    expect(validateOpenUiProgram(result.mergedCode).ok).toBe(true);
  });

  it("can return to the original code value after a drag", async () => {
    const result = await refine(running, "Set $weeklyKm to 32", { $weeklyKm: 34 });
    expect(result.stateChanges).toEqual({ $weeklyKm: 32 });
    expect(result.patchCode).toContain("$weeklyKm = 32");
  });

  it.each([400, 20, 148, 149.99])("rejects %s instead of silently clamping or rounding the rate", async value => {
    const instruction = `Set my hourly rate to ${value}`;
    expect(applyInstantRefine(income, instruction, { $rate: 125 })).toBeNull();
    await expect(refine(income, instruction, { $rate: 125 })).rejects.toThrow(/25.*300.*5/);
  });

  it("rejects an off-grid distance without touching the old plan", () => {
    expect(applyInstantRefine(running, "Set weekly distance to 39 km", { $weeklyKm: 34 })).toBeNull();
  });

  it("does not mistake an incompatible amount for a currency conversion", () => {
    expect(applyInstantRefine(income, "Set hourly rate to €150", { $rate: 125 })).toBeNull();
    const euros = applyInstantRefine(income, "Relabel all amounts in euros without converting", { $rate: 125 });
    expect(euros?.mergedCode).toContain('5, "€", null)');
    expect(euros?.mergedCode).toContain("$rate = 125");
    expect(euros?.mergedCode).toContain('@FormatCurrency($billable * $rate * $weeks * $taxReserve / 100, "€")');
  });

  it("uses the bound variable rather than the display name for a fractional slider", () => {
    const code = `root = Surface([sl])
$factor = 0.1
sl = SliderControl("scale", "Scale factor", $factor, 0.1, 0.9, 0.2)`;
    expect(applyInstantRefine(code, "Set scale factor to 0.3")?.stateChanges).toEqual({ $factor: 0.3 });
    expect(applyInstantRefine(code, "Set scale factor to 0.4")).toBeNull();
  });

  it("still refines a standalone numeric state without slider constraints", () => {
    const code = 'root = Surface([metrics])\n$teamSize = 3\nmetrics = MetricStrip([MetricTile("People", $teamSize + " people")])';
    const next = applyInstantRefine(code, "Set $teamSize to 17", { $teamSize: 5 });
    expect(next?.mergedCode).toContain("$teamSize = 17");
    expect(next?.stateChanges).toEqual({ $teamSize: 17 });
  });

  it("rejects ambiguous requests with multiple amounts or targets", () => {
    expect(applyInstantRefine(income, "Set my hourly rate to 150 and billable hours to 30", { $rate: 125 })).toBeNull();
  });
});
// A numeric suffix must never be silently discarded by the Instant parser.
it("does not turn a six-figure amount into a three-digit rate", () => {
  const { code } = resolveLocalScenario({ scenarioId: "income" });
  expect(applyInstantRefine(code, "Set my hourly rate to 150k")).toBeNull();
});

describe("Instant patches respect the unit the user actually wrote", () => {
  const scale = 'root = Surface([sl])\n$weight = 2\nsl = SliderControl("weight", "Supply weight", $weight, 0, 48, 0.1, "", "kg")';
  it("converts an absolute value in another compatible unit, without relabelling the control", async () => {
    const result = await refine(scale, "Set Supply weight to 1500 g.", { $weight: 3 });
    expect(result.stateChanges).toEqual({ $weight: 1.5 });
    expect(result.mergedCode).toContain('0.1, "", "kg"');
  });
  it("refuses a different dimension or an unknown suffix rather than discarding it", async () => {
    for (const amount of ["10 min", "10 bananas"]) {
      await expect(refine(scale, "Set Supply weight to " + amount, { $weight: 3 })).rejects.toThrow(/kg/i);
    }
  });
  it("keeps amounts in their existing currency until the user supplies a rate or explicitly relabels", async () => {
    for (const request of ["Switch to euros", "Convert all amounts to euros"]) {
      await expect(refine(income, request, { $rate: 125 })).rejects.toThrow(/exchange rate.*without converting/i);
    }
  });
});
