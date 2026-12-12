import { describe, expect, it } from "vitest";
import { deriveChainedState } from "./chainState";
import { expectClean, renderTree, storeFor } from "./rentTestUtils";
import { streamOpenUiPatch } from "./patchClient";
import { parseFormaProgram } from "./openuiParser";
import { resolveLocalScenario } from "./scenarios";
import { markBackendProbe, resetBackendProbe } from "./transport";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

describe("Rent vs Buy from a home-screen prompt", () => {
  it.each([
    ["Louer ou acheter sur 12 ans", 12, 2400],
    ["Acheter ou louer sur 9 années", 9, 2400],
    ["Louer vs acheter sur 12 annees", 12, 2400],
    ["Rent vs Buy over a 144-month horizon", 12, 2400],
    ["Rent vs Buy, rent 1800/month for 12 yrs", 12, 1800],
    ["Rent vs Buy, rent 1800 per month", 10, 1800],
    ["Louer ou acheter, loyer 1 800 par mois sur 12 ans", 12, 1800],
    ["Louer 1\u202f800 € vs acheter 480\u202f000 € sur 12 ans", 12, 1800],
    ["Louer ou acheter, loyer 1,8k €/mois sur 10,5 ans", 11, 1800],
    ["Rent vs Buy for 10.5 years", 11, 2400],
  ])("separates the rent from the duration in %s", (prompt, years, rent) => {
    const { id, code } = resolveLocalScenario({ prompt });
    expect(id).toBe("rent-vs-buy");
    expect(code).toContain(`$horizon = "${years} yr"`);
    expect(code).toContain(`$rent = ${rent}\n`);
    expect(code).toContain("$price = 480000");
  });

  it("uses the actual program before the user has touched any inputs", () => {
    const { id, code } = resolveLocalScenario({ prompt: "Rent vs Buy for 4 years" });
    expect(deriveChainedState(id, "savings", {}, code)).toEqual({ $months: 48, $rate: 60 });
  });

  it("keeps a large price and a low rent inside usable slider ranges", () => {
    const { code } = resolveLocalScenario({ prompt: "Rent vs Buy, $600/month, $1,500,000 home for 12 years" });
    expect(code).toContain("$rent = 600\n");
    expect(code).toContain("$price = 1500000\n");
    expect(code).toContain("$rent, 300, 6000, 100");
    expect(code).toContain("$price, 150000, 1500000, 10000");
  });

  it.each(["€", "£"])("keeps %s in the tab, comparison and stress patch", async (symbol) => {
    const { id, title, code } = resolveLocalScenario({ prompt: `Rent vs Buy, ${symbol}2400/month for 5 years` });
    const workspace = { id, title, scenarioId: id, code, state: {}, patchCount: 0, updatedAt: 0 };
    expect(deriveWorkspaceVerdict(workspace)).toMatchObject({ pill: `Rent +${symbol}4.3k`, unit: symbol });
    markBackendProbe(false);
    try {
      const { mergedCode, stateChanges } = await streamOpenUiPatch({
        currentCode: code, liveState: { $rateMode: "6.5%" }, patchId: "rent-stress", signal: new AbortController().signal, delayMs: 0,
      });
      expect(stateChanges).toEqual({ $rateMode: "8.0%" });
      expect(parseFormaProgram(mergedCode).meta.errors).toEqual([]);
      expect(mergedCode).not.toContain('"$"');
      expect(mergedCode).toContain(`@FormatCurrency(cash, "${symbol}")`);
      expect(deriveWorkspaceVerdict({ ...workspace, code: mergedCode })).toMatchObject({
        headline: `Rent leads by +${symbol}8,354 over 5 yr`, unit: symbol,
      });
    } finally {
      resetBackendProbe();
    }
  });

  it("restores a saved stress action as a reversible rate without overwriting the chosen currency", async () => {
    const currentCode = [
      "root = Surface([header, slRent, rateChoice, chart, metrics, actions])",
      '$rent = 2400',
      '$price = 480000',
      '$rateMode = "6.5%"',
      "years = 10",
      'header = SurfaceHeader("My saved example")',
      'slRent = SliderControl("rent", "Monthly rent", $rent, 800, 6000, 100, "£", "/ mo")',
      'rateChoice = ChoiceBar("rateMode", "Mortgage rate", $rateMode, ["5.5%", "6.5%", "7.5%"])',
      'chart = ProjectionChart("Compare", @CompoundSeries($rent, 4.8, years * 12), "10 years")',
      'metrics = MetricStrip([mEquity])',
      'mEquity = MetricTile("Buy net equity", @FormatCurrency($price, "£"))',
      'actions = ActionStrip([aStress])',
      'aStress = ActionButton("Stress-test at 8.0%", "secondary", @PatchSurface("rent-stress", "Stress-test at 8.0%"))',
    ].join("\n");
    const liveState = { $rateMode: "6.5%" };
    const patch = await streamOpenUiPatch({
      currentCode, liveState, patchId: "rent-stress", delayMs: 0, signal: new AbortController().signal,
    });
    expectClean(patch.mergedCode, "legacy rent-stress");
    expect(patch.mergedCode).toContain("My saved example");
    expect(patch.mergedCode).not.toContain('"$"');
    const store = storeFor(patch.mergedCode, { ...liveState, ...patch.stateChanges });
    const equity = () => renderTree(patch.mergedCode, store).find(n => n.typeName === "MetricTile")?.props.value;
    expect(equity()).toBe("£163,812");
    store.set("$rateMode", "6.5%");
    expect(equity()).toBe("£182,481");
  });

  it("does not mistake the word stress in a title for a patched interest rate", () => {
    const { id, title, code } = resolveLocalScenario({ prompt: "Rent vs Buy" });
    const renamed = code.replace("Illustrative comparison", "Housing stress comparison");
    const verdict = deriveWorkspaceVerdict({ id, title, scenarioId: id, code: renamed, state: {}, patchCount: 0, updatedAt: 0 });
    expect(verdict.numericValue).toBe(12731);
  });

  it("merges partial changes over customized defaults for the savings handoff", () => {
    const { id, code } = resolveLocalScenario({ prompt: "Rent vs Buy for 4 years at $200k, 10% down" });
    expect(deriveChainedState(id, "savings", { $horizon: "3 yr" }, code)).toEqual({ $months: 36, $rate: 35 });
    expect(deriveChainedState(id, "savings", { $price: 250000 }, code)).toEqual({ $months: 48, $rate: 34 });
  });
});
