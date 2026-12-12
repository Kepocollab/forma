import { mergeStatements } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { parseImportedOpenUiSnapshot } from "../openuiImport";
import { compareWorkspaces } from "../workspaceComparison";
import { deriveChainedState } from "../chainState";
import { streamOpenUiPatch } from "../patchClient";
import { expectClean, renderTree, storeFor } from "../rentTestUtils";
import { LOCAL_PATCHES, resolveLocalScenario } from "../scenarios";
import { markBackendProbe, resetBackendProbe } from "../transport";
import { deriveWorkspaceVerdict, formatSignedDelta } from "../workspaceVerdict";

function audit(prompt: string) {
  const { id, title, code } = resolveLocalScenario({ prompt });
  expect(id).toBe("subscriptions");
  const next = mergeStatements(code, LOCAL_PATCHES["sub-trim"]!, "root");
  expectClean(next, "subscription reduction");
  const store = storeFor(next);
  const fields = () => renderTree(next, store);
  const metric = (label: string) => fields().find(n => n.typeName === "MetricTile" && n.props.label === label)?.props.value;
  const verdict = (state: Record<string, unknown> = {}) => deriveWorkspaceVerdict({
    id: "example", title, code: next, state, scenarioId: id, updatedAt: 0, patchCount: 1,
  });
  return { code, next, store, fields, metric, verdict };
}

describe("Subscription projection (never a cancellation)", () => {
  it.each([
    ["Monthly subscriptions $500, cap $380", 500, 380],
    ["Monthly subscriptions 500 with a 380 cap", 500, 380],
    ["Abonnements 35 € par mois, plafond 28 €", 35, 28],
    ["Abonnements 1 500 €, plafond 1 250 €", 1500, 1250],
    ["Abonnements 0 €, plafond 0 €", 0, 0],
    ["Abonnements avec plafond 380 €", 420, 380],
    ["Reduce monthly subscriptions of 500 by 20%", 500, 400],
    ["Abonnements : 3 abonnements à 65 € au total, plafond 40 €", 65, 40],
  ] as const)("preserves the amount and cap from %s", (prompt, total, cap) => {
    const { code } = resolveLocalScenario({ scenarioId: "subscriptions", prompt });
    expectClean(code, prompt);
    expect(code).toContain("$monthlyBurn = " + total + "\n");
    expect(code).toContain("$cap = " + cap + "\n");
    expect(code).toContain("$monthlyBurn, 0, " + Math.max(total, 1000) + ", 0.01,");
    expect(code).toContain("$cap, 0, " + Math.max(cap, 1000) + ", 0.01,");
  });

  it("uses the current amount, never overwrites it, and keeps the remaining gap distinct", () => {
    const { code, store, fields, metric, verdict, next } = audit("Monthly subscriptions $420");
    expect(code).not.toContain("CheckItem(");
    expect(code).not.toContain("Annual savings");
    expect(next).not.toContain("$monthlyBurn = 336");
    expect(metric("Projected / mo")).toBe("$336");
    expect(metric("Still to cut")).toBe("$36");
    expect(verdict().numericValue).toBe(336);
    store.set("$monthlyBurn", 500);
    store.set("$cap", 380);
    expect(metric("Projected / mo")).toBe("$400");
    expect(metric("Still to cut")).toBe("$20");
    expect(fields().find(n => n.props.label === "Projected / mo")?.props.delta).toBe("Simulated cut $100");
    expect(verdict({ $monthlyBurn: 500, $cap: 380 }).numericValue).toBe(400);
    expect(store.get("$monthlyBurn")).toBe(500);
    store.set("$cap", 410);
    expect(metric("Room left")).toBe("$10");
    store.set("$cap", 400);
    expect(metric("On budget")).toBe("$0");
    store.set("$cutPct", 0);
    expect(metric("Projected / mo")).toBe("$500");
  });

  it("can model a cut on just one category and follow an edited share", () => {
    const { code, store, fields, metric, verdict } = audit("Monthly subscriptions €500");
    const initial = storeFor(code, { $cutScope: "Tools" });
    expect(renderTree(code, initial).find(n => n.props.label === "Projected / mo")?.props.delta).toBe("Tools: €150");
    store.set("$cutScope", "Tools");
    expect(metric("Projected / mo")).toBe("€470");
    expect(fields().find(n => n.props.label === "Projected / mo")?.props.delta).toBe("Simulated cut €30");
    store.set("$sTools", 40);
    store.set("$sCloud", 25);
    expect(metric("Projected / mo")).toBe("€460");
    expect(verdict({ $cutScope: "Tools", $sTools: 40, $sCloud: 25 }).numericValue).toBe(460);
    store.set("$cutPct", 100);
    expect(metric("Projected / mo")).toBe("€300");
    expect(deriveChainedState("subscriptions", "savings", { $monthlyBurn: 500, $cap: 380 })).toEqual({});
  });

  it("recognizes the audit without checklist rows on re-import, including a changed simulation", () => {
    const { code, next } = audit("Monthly subscriptions €500");
    expect(parseImportedOpenUiSnapshot(code)).toMatchObject({ ok: true, scenarioId: "subscriptions" });
    const saved = applyStateOverridesToCode(next, { $cap: 380, $cutScope: "Tools", $cutPct: 20 });
    const restored = parseImportedOpenUiSnapshot(saved);
    if (!restored.ok) throw new Error(restored.error);
    expect(restored.scenarioId).toBe("subscriptions");
    const a = { id: "original", title: restored.title, code, scenarioId: "subscriptions", state: {}, patchCount: 0, updatedAt: 0 };
    const b = { ...a, id: "restored", scenarioId: restored.scenarioId, code: restored.code, patchCount: 1 };
    const { rows, rightVerdict, delta } = compareWorkspaces(a, b);
    expect(rightVerdict.pill).toBe("€470/mo");
    expect(delta).toBe(-30);
    expect(rows).toContainEqual({ label: "Simulated reduction", left: "0%", right: "20%", differs: true });
    expect(rows).toContainEqual({ label: "Apply reduction to", left: "All", right: "Tools", differs: true });
    expect(rows).toContainEqual({ label: "Work tools share", left: "30%", right: "30%", differs: false });
  });

  it("preserves an earlier euro audit and its custom rows while replacing the false savings claim", async () => {
    const currentCode = [
      "root = Surface([header, slBurn, metrics, actions])",
      '$monthlyBurn = 420',
      '$cap = 380',
      'header = SurfaceHeader("Custom audit")',
      'slBurn = SliderControl("monthlyBurn", "Monthly subscriptions", $monthlyBurn, 100, 1000, 10, "€", "/ mo")',
      'metrics = MetricStrip([mAnnual, mSave])',
      'mAnnual = MetricTile("Annual burn", @FormatCurrency($monthlyBurn * 12, "€"))',
      'mSave = MetricTile("Annual savings", @FormatCurrency(($monthlyBurn - $cap) * 12, "€"))',
      'actions = ActionStrip([aSavings, aTrim])',
      'aSavings = ActionButton("Route savings to runway", "primary", @ToAssistant("Route", { scenario: "savings" }))',
      'aTrim = ActionButton("Apply 20% trim plan", "secondary", @PatchSurface("sub-trim", "Apply 20% trim plan"))',
    ].join("\n");
    const liveState = { $monthlyBurn: 500 };
    const patch = await streamOpenUiPatch({
      currentCode, liveState, patchId: "sub-trim", delayMs: 0, signal: new AbortController().signal,
    });
    expectClean(patch.mergedCode, "legacy sub-trim");
    expect(patch.mergedCode).toContain("Custom audit");
    expect(patch.mergedCode).not.toContain("Annual savings");
    const store = storeFor(patch.mergedCode, { ...liveState, ...patch.stateChanges });
    const values = () => renderTree(patch.mergedCode, store).filter(n => n.typeName === "MetricTile").map(n => n.props.value);
    expect(values()).toEqual(["€400", "€20"]);
    store.set("$cutPct", 0);
    expect(values()).toEqual(["€500", "€120"]);

    const modern = resolveLocalScenario({ prompt: "Monthly subscriptions: $135.49, cap $108.20" }).code;
    const inputs = { $monthlyBurn: 135.49, $cap: 108.2 };
    for (const before of [currentCode.replaceAll("€", "$"), modern]) {
      const result = await streamOpenUiPatch({
        currentCode: before, liveState: inputs, patchId: "sub-trim", delayMs: 0, signal: new AbortController().signal,
      });
      const code = result.mergedCode;
      expectClean(code, "same cents in old and new workspaces");
      const state = { ...inputs, ...result.stateChanges };
      const metrics = renderTree(code, storeFor(code, state)).filter(n => n.typeName === "MetricTile");
      expect(metrics.map(n => [n.props.label, n.props.value])).toEqual([["Projected / mo", "$108.39"], ["Still to cut", "$0.19"]]);
      const verdict = deriveWorkspaceVerdict({ id: "saved", title: "Test", scenarioId: "subscriptions", code, state, patchCount: 1, updatedAt: 0 });
      expect(verdict.pill).toBe("$108.39/mo");
      expect(verdict.numericValue).toBe(108.39);
    }
  });

  it("the actual local patch carries the change into a store already hydrated at 0%", async () => {
    const { code } = audit("Monthly subscriptions €420");
    markBackendProbe(false);
    try {
      const current = { $monthlyBurn: 500, $cap: 380, $cutPct: 0 };
      const patch = await streamOpenUiPatch({
        currentCode: code, liveState: current, patchId: "sub-trim", delayMs: 0, signal: new AbortController().signal,
      });
      expect(patch.stateChanges).toEqual({ $cutPct: 20 });
      const state = { ...current, ...patch.stateChanges };
      const restored = storeFor(patch.mergedCode, state);
      const values = renderTree(patch.mergedCode, restored).filter(n => n.typeName === "MetricTile").map(n => n.props.value);
      expect(values).toEqual(["€400", "€20"]);
      expect(storeFor(code, current).get("$cutPct")).toBe(0);
    } finally { resetBackendProbe(); }
  });
});

describe("subscriptions: assignment of roles and cents", () => {
  it.each([
    "Abonnements : je paie 90 € tous les 3 mois, plafond mensuel 40 €",
    "Abonnements : 90 € / 3 mois, plafond mensuel 40 €",
    "Monthly subscriptions: £5 per day, cap £140",
    "Monthly subscriptions: 500 MXN vs 380 USD",
    "Monthly subscriptions: 500 MXN, cap 380 USD",
    "Monthly subscriptions: 500 XYZ, cap 380 XYZ",
    "Abonnements : 1 k€ par mois, plafond 900 €",
    "Abonnements : 1,2 k€, plafond 900 €",
    "Monthly subscriptions: $1 K, cap $900",
    "Abonnements : 35 € ou 50 €", "Monthly subscriptions: $70 cap, $35 cap",
    "Abonnements : 500 $, plafond 380 €", "Monthly subscriptions: $500, cap €380",
    "Abonnements : plafond de 40 €/mois, service 500 €/an",
    "Monthly subscriptions: $40/month cap, service $500/year",
    "Monthly subscriptions: cap $40, annual cost $500",
    "Abonnements : 500 euros, plafond 380 dollars",
  ])("does not invent a comparison: %s", prompt => {
    const { id, title, code } = resolveLocalScenario({ prompt });
    expectClean(code, prompt);
    expect(code).toMatch(/Précise|Specify/);
    expect(code).not.toContain("MetricTile(");
    expect(deriveWorkspaceVerdict({ id: "unclear", title, code, scenarioId: id, state: {}, patchCount: 0, updatedAt: 0 }).numericValue).toBeNull();
  });
  it.each([
    "Abonnements : 380 € max, je paie 500 € par mois",
    "Abonnements : plafond À 380 €, je paie 500 € par mois",
    "Abonnements : plafond de 380 €, je paie 500 € par mois",
    "Monthly subscriptions: $380 cap, currently $500",
    "Monthly subscriptions: cap of $380, currently $500",
    "Monthly subscriptions: $500, $380 cap",
    "Monthly subscriptions: $500, cap $380",
  ])("keeps the expense and the limit in the right roles: %s", prompt => {
    const { id, code } = resolveLocalScenario({ prompt });
    expect(id).toBe("subscriptions");
    expectClean(code, prompt);
    expect(code).toContain("$monthlyBurn = 500\n");
    expect(code).toContain("$cap = 380\n");
  });
  it.each([
    ["Abonnements 35,49 €, plafond 35,10 €", "35,49\xa0€", "0,39\xa0€"],
    ["Abonnements : 35,10 € max, je paie 35,49 €", "35,49\xa0€", "0,39\xa0€"],
    ["Monthly subscriptions: $35.10 cap, currently $35.49", "$35.49", "$0.39"],
    ["Monthly subscriptions: $35.49, cap $35.10", "$35.49", "$0.39"],
  ])("uses cents through comparison, reduction and saved verdict: %s", (prompt, total, gap) => {
    const { id, title, code } = resolveLocalScenario({ prompt });
    expect(id).toBe("subscriptions");
    expectClean(code, prompt);
    expect(code).toContain("$monthlyBurn = 35.49\n");
    expect(code).toContain("$cap = 35.1\n");
    const s = storeFor(code);
    const values = () => renderTree(code, s).filter(n => n.typeName === "MetricTile").map(n => [n.props.label, n.props.value]);
    expect(values()).toEqual([["Projected / mo", total], ["Still to cut", gap]]);
    const verdict = (pct: number) => deriveWorkspaceVerdict({
      id: "cents", code, title, updatedAt: 0, patchCount: 0, scenarioId: id, state: { $cutPct: pct },
    });
    expect(verdict(0).numericValue).toBe(35.49);
    expect(verdict(0).pill).toBe(total + "/mo");
    s.set("$cutPct", 20);
    expect(values()[1]).toEqual(["Room left", total.startsWith("$") ? "$6.71" : "6,71\xa0€"]);
    expect(verdict(20).numericValue).toBe(28.39);
    expect(formatSignedDelta(35.49 - 35.10, verdict(0).unit)).toBe(total.startsWith("$") ? "+$0.39/mo" : "+€0.39/mo");
    s.set("$cutPct", 0);
    s.set("$cap", 35.49);
    expect(values()[1]?.[0]).toBe("On budget");
  });
});
