import { mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { baseCode, expectClean, renderTree, storeFor } from "./rentTestUtils";
import { LOCAL_PATCHES } from "./scenarios";
import { readRentBuyHorizonYears } from "./rentHorizon";
import { migrateLegacyRentWorkspace } from "./rentHorizonMigration";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";
import type { SavedWorkspace } from "./workspaceStore";

/** Reconstructs the pre-fix program shape frozen `$years` state and all. */
function legacyStarterCode(): string {
  return baseCode()
    .replace(/^years =/m, "$years =")
    .replaceAll(" + years + ", " + $years + ")
    .replaceAll("ControlPanel(years +", "ControlPanel($years +")
    .replaceAll(" years * 12", " $years * 12")
    .replace('years + " years",', '$years + " years",');
}

function legacyCustomCode(years: number): string {
  return legacyStarterCode().replace(/^\$years = .*$/m, `$years = ${years}`);
}

function legacyStressCode(): string {
  const patch = (LOCAL_PATCHES["rent-stress"] ?? "")
    .replaceAll(" years * 12", " $years * 12")
    .replace('years + " years",', '$years + " years",');
  return mergeStatements(legacyStarterCode(), patch, "root");
}

function workspace(code: string, state: Record<string, unknown>, overrides: Partial<SavedWorkspace> = {}): SavedWorkspace {
  return {
    id: "ws-rent",
    scenarioId: "rent-vs-buy",
    title: "Rent vs Buy Home Simulator",
    code,
    state,
    patchCount: 0,
    updatedAt: 1,
    ...overrides,
  };
}

function renderTiles(code: string, store: ReturnType<typeof storeFor>) {
  const nodes = renderTree(code, store);
  const tile = (label: string) => nodes.find((node) => node.typeName === "MetricTile" && node.props.label === label);
  const points = nodes.find(node => node.typeName === "ProjectionChart")?.props.points as number[] | undefined;
  return { buy: points?.at(-1), renter: tile("Renter portfolio")?.props.value };
}

function storeForMigrated({ code, state }: SavedWorkspace) {
  return storeFor(code, state);
}

describe("migrateLegacyRentWorkspace", () => {
  it("leaves an imported custom years control bound to its own state", () => {
    const code = legacyCustomCode(10)
      .replace('$horizon = "10 yr"\n', "")
      .replaceAll("horizonPick", "term")
      .replace(/^term = .*$/m, 'term = SliderControl("years", "My timeline", $years, 1, 25, 1, null, " years")');
    expectClean(code);
    const original = workspace(code, { $years: 8 });
    expect(migrateLegacyRentWorkspace(original)).toBe(original);
  });

  it("restores the saved slider value and keeps that control interactive", () => {
    const code = legacyCustomCode(10)
      .replace('$horizon = "10 yr"\n', "")
      .replaceAll("horizonPick", "slYears")
      .replace(/^slYears = .*$/m, 'slYears = SliderControl("years", "Horizon", $years, 3, 20, 1, null, " years")');
    const restored = migrateLegacyRentWorkspace(workspace(code, { $years: 15 }));
    expectClean(restored.code);
    expect(restored.state).toEqual({ $horizon: "15 yr" });
    expect(restored.code).toContain('slYears = ChoiceBar("horizon", "Horizon", $horizon');
    const store = storeForMigrated(restored);
    store.set("$horizon", "5 yr");
    expect(renderTiles(restored.code, store)).toEqual({ buy: 66935, renter: "$71,239" });
  });

  it("prioritizes the exported selection over the frozen number and keeps the prompt choice", () => {
    const code = legacyCustomCode(12).replace('$horizon = "10 yr"', '$horizon = "5 yr"');
    const restored = migrateLegacyRentWorkspace(workspace(code, {}));
    expect(restored.state.$horizon).toBe("5 yr");
    const store = storeForMigrated(restored);
    store.set("$horizon", "12 yr");
    expect(renderTiles(restored.code, store)).toEqual({ buy: 237027, renter: "$219,009" });
  });

  it("preserves quoted text including assignment-like strings", () => {
    const label = "Example $years = 16";
    const current = workspace(baseCode().replace("Housing inputs", label), {});
    expect(migrateLegacyRentWorkspace(current)).toBe(current);
    const old = workspace(legacyStarterCode().replace("Housing inputs", label), {});
    const restored = migrateLegacyRentWorkspace(old);
    expect(restored.code).toContain(label);
    expect(restored.state.$horizon).toBe("10 yr");
  });

  it("canonicalizes bare saved labels for the renderer", () => {
    const restored = migrateLegacyRentWorkspace(workspace(baseCode(), { horizon: "5 yr" }));
    expect(restored.state).toEqual({ $horizon: "5 yr" });
    expect(renderTiles(restored.code, storeForMigrated(restored))).toEqual({ buy: 66935, renter: "$71,239" });
  });

  it("migrates an untouched legacy starter to a live 10-year program", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyStarterCode(), { $horizon: "10 yr", $years: 10, $rent: 2400 }));
    expectClean(migrated.code);
    expect(migrated.code).not.toContain("$years");
    expect(migrated.code).toContain('years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))');
    expect(migrated.state.$horizon).toBe("10 yr");
    expect(migrated.state).not.toHaveProperty("$years");
    expect(migrated.state.$rent).toBe(2400);
    expect(readRentBuyHorizonYears(migrated)).toBe(10);
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(12731);
    expect(renderTiles(migrated.code, storeForMigrated(migrated))).toEqual({ buy: 182481, renter: "$169,750" });
  });

  it("honors the selector choice a user made in the legacy app over stale $years", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyStarterCode(), { $horizon: "5 yr", $years: 10 }));
    expect(migrated.state.$horizon).toBe("5 yr");
    expect(migrated.code).toContain('$horizon = "5 yr"');
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(-4304);
    const store = storeForMigrated(migrated);
    expect(renderTiles(migrated.code, store)).toEqual({ buy: 66935, renter: "$71,239" });
    store.set("$horizon", "10 yr");
    expect(renderTiles(migrated.code, store)).toEqual({ buy: 182481, renter: "$169,750" });
  });

  it("carries a custom 12-year prompt choice into code, choices and saved state", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyCustomCode(12), { $horizon: "10 yr", $years: 12 }));
    expectClean(migrated.code);
    expect(migrated.code).not.toContain("$years");
    expect(migrated.code).toContain('$horizon = "12 yr"');
    expect(migrated.code).toContain('$horizon == "12 yr" ? 12');
    const pick = migrated.code.split("\n").find((line) => line.startsWith("horizonPick =")) ?? "";
    expect(pick.match(/"12 yr"/g)).toHaveLength(1);
    expect(pick).toContain('"5 yr", "10 yr", "12 yr", "15 yr", "20 yr"');
    expect(migrated.state.$horizon).toBe("12 yr");
    expect(migrated.state).not.toHaveProperty("$years");
    expect(readRentBuyHorizonYears(migrated)).toBe(12);
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(18018);
    const store = storeForMigrated(migrated);
    expect(renderTiles(migrated.code, store)).toEqual({ buy: 237027, renter: "$219,009" });
    store.set("$horizon", "5 yr");
    expect(renderTiles(migrated.code, store)).toEqual({ buy: 66935, renter: "$71,239" });
  });

  it("reads the baked numeric choice when saved state never recorded a selection", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyCustomCode(12), { $rent: 2400 }));
    expect(migrated.state.$horizon).toBe("12 yr");
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(18018);
  });

  it("keeps a later legacy selection over the baked numeric choice", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyCustomCode(12), { $horizon: "15 yr", $years: 12 }));
    expect(migrated.state.$horizon).toBe("15 yr");
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(23326);
  });

  it("migrates a stress-patched legacy program and keeps the saved 5-year verdict", () => {
    const migrated = migrateLegacyRentWorkspace(workspace(legacyStressCode(), { $horizon: "5 yr", $years: 10 }, { patchCount: 1 }));
    expectClean(migrated.code);
    expect(migrated.code).not.toContain("$years");
    expect(migrated.patchCount).toBe(1);
    expect(deriveWorkspaceVerdict(migrated).numericValue).toBe(-8354);
    expect(renderTiles(migrated.code, storeForMigrated(migrated))).toEqual({ buy: 62885, renter: "$71,239" });
  });

  it("declares $horizon for a numeric-only legacy program", () => {
    const code = "$rent = 2400\n$years = 15\nm = MetricTile(\"Plan\", $years * 12)";
    const migrated = migrateLegacyRentWorkspace(workspace(code, {}));
    expect(migrated.code).toContain('$horizon = "15 yr"');
    expect(migrated.code).toContain("years = $horizon ==");
    expect(migrated.code).not.toContain("$years");
    expect(migrated.state.$horizon).toBe("15 yr");
    expect(readRentBuyHorizonYears(migrated)).toBe(15);
  });

  it("is idempotent and preserves identity for already-current workspaces", () => {
    const legacy = workspace(legacyCustomCode(12), { $horizon: "10 yr", $years: 12 });
    const migrated = migrateLegacyRentWorkspace(legacy);
    expect(migrated).not.toBe(legacy);
    expect(migrateLegacyRentWorkspace(migrated)).toBe(migrated);

    const current = workspace(baseCode(), { $horizon: "5 yr" });
    expect(migrateLegacyRentWorkspace(current)).toBe(current);

    const other = workspace(legacyStarterCode(), { $years: 10 }, { scenarioId: "savings" });
    expect(migrateLegacyRentWorkspace(other)).toBe(other);
  });

  it("preserves unrelated workspace fields and state untouched", () => {
    const migrated = migrateLegacyRentWorkspace(
      workspace(legacyStarterCode(), { $horizon: "5 yr", $years: 10, $rateMode: "7.5%", $custom: "keep" }, { id: "ws-keep", title: "My plan", status: "locked", note: "because", updatedAt: 42 }),
    );
    expect(migrated.id).toBe("ws-keep");
    expect(migrated.title).toBe("My plan");
    expect(migrated.status).toBe("locked");
    expect(migrated.note).toBe("because");
    expect(migrated.updatedAt).toBe(42);
    expect(migrated.state.$rateMode).toBe("7.5%");
    expect(migrated.state.$custom).toBe("keep");
  });

  it("keeps Plan A at 10 years and Plan B at 5 years signed difference at -17035", () => {
    const planA = migrateLegacyRentWorkspace(workspace(legacyStarterCode(), { $horizon: "10 yr", $years: 10 }, { id: "plan-a" }));
    const planB = migrateLegacyRentWorkspace(workspace(legacyStarterCode(), { $horizon: "5 yr", $years: 10 }, { id: "plan-b" }));
    const verdictA = deriveWorkspaceVerdict(planA).numericValue;
    const verdictB = deriveWorkspaceVerdict(planB).numericValue;
    expect(verdictA).toBe(12731);
    expect(verdictB).toBe(-4304);
    expect((verdictB ?? 0) - (verdictA ?? 0)).toBe(-17035);
  });
});
