import { describe, expect, it } from "vitest";
import { deriveChainedState } from "./chainState";
import { buildMarkdownExport, downloadTextFile } from "./exportSurface";
import { extractOpenUiProgram } from "./liveShared";
import { parseImportedOpenUiSnapshot } from "./openuiImport";
import { deriveWorkspaceVerdict, formatSignedDelta } from "./workspaceVerdict";
import { LOCAL_PATCHES, LOCAL_PROGRAMS, resolveLocalScenario } from "./scenarios";
import { diffOpenUiStatements } from "./statementDiff";
import type { SavedWorkspace } from "./workspaceStore";

const sampleWorkspace: SavedWorkspace = {
  id: "ws-savings",
  scenarioId: "savings",
  title: "Savings & Runway Simulator",
  code: LOCAL_PROGRAMS.savings?.code ?? "",
  state: { $income: 5200, $rate: 24, $s1: true, $s2: false },
  patchCount: 2,
  updatedAt: Date.UTC(2026, 11, 11, 10, 30, 0),
};

function workspaceFor(scenarioId: string, code: string, state: Record<string, unknown>, title = "Test decision"): SavedWorkspace {
  return { id: `ws-${scenarioId}`, scenarioId, title, code, state, patchCount: 0, updatedAt: Date.UTC(2026, 11, 11) };
}
function programFor(id: string): string { return LOCAL_PROGRAMS[id]?.code ?? ""; }

describe("diffOpenUiStatements", () => {
  it("reports changed blocks and exact line indices, skipping $state symbols", () => {
    const base = LOCAL_PROGRAMS.savings?.code ?? "";
    const diff = diffOpenUiStatements(base, `${base}\nmStress = MetricTile("At $3,900 monthly spend", @FormatCurrency(1))`);
    expect(diff.symbols).toEqual(["mStress"]);
    expect(diff.changedLines).toEqual([base.split("\n").length]);
  });

  it("reports no changes for identical programs", () => {
    const base = LOCAL_PROGRAMS.travel?.code ?? "";
    expect(diffOpenUiStatements(base, base)).toEqual({ symbols: [], changedLines: [] });
  });
});

describe("buildMarkdownExport (Decision Brief)", () => {
  it("includes status, verdict, live assumptions and next steps", () => {
    const markdown = buildMarkdownExport(sampleWorkspace);
    expect(markdown).toContain("# Savings & Runway Simulator");
    expect(markdown).toContain("_Status: Exploring · Exported 2026-12-11T10:30:00.000Z · 2 live patches_");
    expect(markdown).toContain("> **Verdict:** $49,460 in 36 mo ($1,248/mo)");
    expect(markdown).toContain("## Live assumptions");
    expect(markdown).toContain("| Income | 5200 |");
    expect(markdown).toContain("| Rate | 24 |");
    expect(markdown).not.toContain("`$income`");
    expect(markdown).not.toContain("## Checklist");
    expect(markdown).toContain("## Next steps");
    expect(markdown).toContain("Open allocation breakdown");
    expect(markdown).toContain("Built with Forma · The Living Decision Studio (OpenUI Lang)");
  });

  it("exports the projection as hypothetical, without made-up cancellations", () => {
    const state = { $monthlyBurn: 500, $cap: 380, $cutPct: 20 };
    const markdown = buildMarkdownExport(workspaceFor("subscriptions", programFor("subscriptions"), state));
    expect(markdown).toContain("Projected $400/mo · $380 cap");
    expect(markdown).not.toContain("## Checklist");
    expect(markdown).not.toContain("Route savings");
  });

  it("still exports the live checklist state of older subscriptions workspaces", () => {
    const saved = [
      'cuts = ChecklistBoard("Trim and downgrade", [k1, k2, k3])',
      'k1 = CheckItem("cancel", "Cancel duplicate cloud storage", $k1, "Single provider")',
      'k2 = CheckItem("downgrade", "Downgrade unused work tools", $k2, "Annual tier")',
      'k3 = CheckItem("pause", "Pause one streaming service", $k3, "Rotate monthly")',
    ].join("\n");
    const subscriptions = workspaceFor("subscriptions", saved, { $k1: false, $k2: true, $k3: false }, "Recurring Burn & Subscription Audit");
    const markdown = buildMarkdownExport(subscriptions);
    expect(markdown).toContain("## Checklist (1/3)");
    expect(markdown).toContain("- [x] Downgrade unused work tools");
    expect(markdown).toContain("- [ ] Cancel duplicate cloud storage");
  });

  it("shows Locked status and skips internal state keys", () => {
    const locked = { ...sampleWorkspace, status: "locked" as const, state: { ...sampleWorkspace.state, __openui_secret: "hidden", "__openui_selected": "root" } };
    const markdown = buildMarkdownExport(locked);
    expect(markdown).toContain("_Status: Locked ·");
    expect(markdown).not.toContain("__openui");
    expect(markdown).not.toContain("hidden");
  });

  it("handles an empty state without an assumptions table", () => {
    const markdown = buildMarkdownExport({ ...sampleWorkspace, state: {}, patchCount: 0 });
    expect(markdown).not.toContain("## Live assumptions");
    expect(markdown).not.toContain("## Live parameters");
    expect(markdown).toContain("0 live patches");
    expect(markdown).toContain("## Next steps");
  });

  it("exports the rent-vs-buy verdict at the selected horizon, not stale $years", () => {
    const rent = workspaceFor("rent-vs-buy", programFor("rent-vs-buy"), { $horizon: "5 yr", $years: 10 }, "Rent vs Buy Home Simulator");
    expect(buildMarkdownExport(rent)).toContain("> **Verdict:** Rent leads by +$4,304 over 5 yr");
  });

  it("never throws when no document exists", () => {
    expect(() => downloadTextFile("plan.md", "# plan")).not.toThrow();
  });
});

describe("deriveChainedState", () => {
  it("derives the monthly contribution from savings income and rate", () => {
    expect(deriveChainedState("savings", "allocation", { $income: 5200, $rate: 24 })).toEqual({
      $contribution: 1248,
    });
  });

  it("carries the selected laptop into the checklist and back to the matrix", () => {
    expect(deriveChainedState("laptop", "laptop-checklist", { $selected: "x1-carbon" })).toEqual({
      $selected: "x1-carbon",
    });
    expect(deriveChainedState("laptop-checklist", "laptop", { $selected: "framework-13" })).toEqual({
      $selected: "framework-13",
    });
  });

  it("never counts a cap gap or simulated reduction as achieved savings", () => {
    const amounts = { $monthlyBurn: 420, $cap: 300 };
    expect(deriveChainedState("subscriptions", "savings", amounts)).toEqual({});
    const withIncome = { ...amounts, $income: 5200, $rate: 24, $cutPct: 20 };
    expect(deriveChainedState("subscriptions", "savings", withIncome)).toEqual({});
  });

  it("funds a trip from the savings runway over 12 months", () => {
    // 4500 over 12 months on a 5200 income needs ~7 points over the 24% base.
    expect(deriveChainedState("travel", "savings", { $budget: 4500, $days: 10 })).toEqual({
      $rate: 31,
      $months: 12,
    });
  });

  it("models saving the down payment from rent-vs-buy", () => {
    // 20% of 480000 over the clamped 60-month horizon needs ~31 extra points.
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000, $downPct: 20, $years: 10 })).toEqual({
      $months: 60,
      $rate: 55,
    });
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000, $downPct: 20, $years: 4 })).toEqual({
      $months: 48,
      $rate: 60,
    });
    // The selected $horizon label drives the handoff and overrides stale $years.
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000, $downPct: 20, $horizon: "4 yr", $years: 10 })).toEqual({ $months: 48, $rate: 60 });
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000, $downPct: 20, $horizon: "4 yr" })).toEqual({ $months: 48, $rate: 60 });
    // A malformed horizon keeps the 10-year default (120 months clamped to 60).
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000, $downPct: 20, $horizon: "soon" })).toEqual({ $months: 60, $rate: 55 });
  });

  it("flows a changed allocation contribution back to the savings rate", () => {
    expect(deriveChainedState("allocation", "savings", { $contribution: 2600 })).toEqual({ $rate: 50 });
    expect(deriveChainedState("allocation", "savings", { $contribution: 1250 })).toEqual({});
  });

  it("returns no overrides for unrelated pairs or missing numbers", () => {
    expect(deriveChainedState("savings", "travel", { $income: 5200, $rate: 24 })).toEqual({});
    expect(deriveChainedState("savings", "allocation", { $income: "high" })).toEqual({});
    expect(deriveChainedState("subscriptions", "savings", { $monthlyBurn: 300, $cap: 420 })).toEqual({});
    expect(deriveChainedState("travel", "savings", { $budget: 4500 })).toEqual({});
    expect(deriveChainedState("rent-vs-buy", "savings", { $price: 480000 })).toEqual({});
  });
});

describe("extractOpenUiProgram", () => {
  it("strips Markdown fences and surrounding prose from live LLM output", () => {
    const raw = `Sure! Here is your interactive budget tool:\n\`\`\`openui\nroot = Surface([h])\nh = SurfaceHeader("Trip", "Live")\n\`\`\`\nHope this helps!`;
    expect(extractOpenUiProgram(raw)).toBe(`root = Surface([h])\nh = SurfaceHeader("Trip", "Live")`);
  });

  it("handles bare prose lines without fences during streaming", () => {
    const raw = `Here is the surface:\n$x = 10\nroot = Surface([h])\nh = SurfaceHeader("Budget", "Live")\nEnjoy!`;
    expect(extractOpenUiProgram(raw)).toBe(`$x = 10\nroot = Surface([h])\nh = SurfaceHeader("Budget", "Live")`);
  });
});

describe("deriveWorkspaceVerdict", () => {
  it("computes savings from code defaults, live state and the stress patch", () => {
    expect(deriveWorkspaceVerdict(workspaceFor("savings", programFor("savings"), {}))).toEqual({ pill: "$49.5k", headline: "$49,460 in 36 mo ($1,248/mo)", numericValue: 49460, unit: "$" });
    expect(deriveWorkspaceVerdict(workspaceFor("savings", programFor("savings"), { $risk: "Conservative" })).numericValue).toBe(48006);
    expect(deriveWorkspaceVerdict(workspaceFor("savings", programFor("savings"), { $risk: "Aggressive" })).numericValue).toBe(50972);
    const stressed = `${programFor("savings")}\n${LOCAL_PATCHES["savings-stress"] ?? ""}`;
    expect(deriveWorkspaceVerdict(workspaceFor("savings", stressed, { $income: 5200, $rate: 40 }))).toEqual({ pill: "$85.0k", headline: "$84,953 in 36 mo ($2,080/mo)", numericValue: 84953, unit: "$" });
  });

  it("computes rent-vs-buy including rate modes and stress", () => {
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", programFor("rent-vs-buy"), {}))).toEqual({ pill: "Buy +$12.7k", headline: "Buy leads by +$12,731 over 10 yr", numericValue: 12731, unit: "$" });
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", programFor("rent-vs-buy"), { $rateMode: "7.5%" }))).toEqual({ pill: "Rent +$4.0k", headline: "Rent leads by +$3,973 over 10 yr", numericValue: -3973, unit: "$" });
    const stressed = `${programFor("rent-vs-buy")}\n${LOCAL_PATCHES["rent-stress"] ?? ""}`;
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", stressed, {})).numericValue).toBe(-5938);
  });

  it("rent-vs-buy verdict follows the selected horizon, custom defaults and legacy $years", () => {
    // Changed $horizon with stale $years: Buy $66,935 vs Renter $71,239 at 5 yr.
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", programFor("rent-vs-buy"), { $horizon: "5 yr", $years: 10 }))).toEqual({ pill: "Rent +$4.3k", headline: "Rent leads by +$4,304 over 5 yr", numericValue: -4304, unit: "$" });
    // Custom 12-year program with empty saved state: Buy $237,027 vs Renter $219,009.
    const custom12 = resolveLocalScenario({ prompt: "Rent vs Buy for 12 years" }).code;
    expect(custom12).toContain('$horizon = "12 yr"');
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", custom12, {}))).toEqual({ pill: "Buy +$18.0k", headline: "Buy leads by +$18,018 over 12 yr", numericValue: 18018, unit: "$" });
    // Legacy numeric-only workspace: no $horizon anywhere, $years carries the horizon.
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", `$rent = 2400\n$price = 480000\n$years = 15`, {}))).toEqual({ pill: "Buy +$23.3k", headline: "Buy leads by +$23,326 over 15 yr", numericValue: 23326, unit: "$" });
    // Malformed saved horizon falls back to the 10-year default verdict.
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", programFor("rent-vs-buy"), { $horizon: "soon" }))).toEqual({ pill: "Buy +$12.7k", headline: "Buy leads by +$12,731 over 10 yr", numericValue: 12731, unit: "$" });
  });

  it("keeps the saved horizon selection after the stress patch", () => {
    const stressed = `${programFor("rent-vs-buy")}\n${LOCAL_PATCHES["rent-stress"] ?? ""}`;
    expect(deriveWorkspaceVerdict(workspaceFor("rent-vs-buy", stressed, { $horizon: "5 yr", $years: 10 }))).toEqual({ pill: "Rent +$8.4k", headline: "Rent leads by +$8,354 over 5 yr", numericValue: -8354, unit: "$" });
  });

  it("ranks laptops by normalized weights, $w1-$w3 aliases and custom candidates", () => {
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", programFor("laptop"), {}))).toEqual({ pill: "MacBook #1", headline: "MacBook Air 14 leads (92/100)", numericValue: 92, unit: "pts" });
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", programFor("laptop"), { $wBattery: 10, $wValue: 10, $wPortability: 80 }))).toEqual({ pill: "ThinkPad #1", headline: "ThinkPad X1 Carbon leads (92/100)", numericValue: 92, unit: "pts" });
    const synthetic = `$w1 = 34\n$w2 = 33\n$w3 = 33\na = MatrixCandidate("alpha", "Alpha One", "$100", [90, 90, 90], "x", "y")\nb = MatrixCandidate("beta", "Beta Pro Max", "$100", [80, 80, 95], "x", "y")`;
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", synthetic, { $w1: 0, $w2: 0, $w3: 10 }))).toEqual({ pill: "Beta #1", headline: "Beta Pro Max leads (95/100)", numericValue: 95, unit: "pts" });
    const customState = { "weightedMatrix.customCandidates": [{ id: "zephyr", name: "Zephyr 14 Ultra", scores: [100, 100, 100] }] };
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", programFor("laptop"), customState))).toEqual({ pill: "Zephyr #1", headline: "Zephyr 14 Ultra leads (100/100)", numericValue: 100, unit: "pts" });
    const nestedState = { WeightedMatrix: { "weightedMatrix.customCandidates": [{ id: "nova", name: "Nova Air 13", scores: [99, 99, 99] }] } };
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", programFor("laptop"), nestedState)).pill).toBe("Nova #1");
    expect(deriveWorkspaceVerdict(workspaceFor("laptop", programFor("laptop"), { $w1: 0, $w2: 0, $w3: 10 }))).toEqual({ pill: "ThinkPad #1", headline: "ThinkPad X1 Carbon leads (95/100)", numericValue: 95, unit: "pts" });
  });

  it("covers sprint, travel (with currency detection) and subscriptions", () => {
    expect(deriveWorkspaceVerdict(workspaceFor("sprint", programFor("sprint"), {}))).toEqual({ pill: "22/32h", headline: "22h deep work · Maker mode", numericValue: 22, unit: "h" });
    expect(deriveWorkspaceVerdict(workspaceFor("sprint", programFor("sprint"), { $focus: 28, $mode: "Manager" })).headline).toBe("28h deep work · Manager mode");
    expect(deriveWorkspaceVerdict(workspaceFor("travel", programFor("travel"), {}))).toEqual({ pill: "$360/day", headline: "$3,600 total · $360/day for 2", numericValue: 3600, unit: "$" });
    const euroCode = `$budget = 4500\n$days = 10\n$travelers = 2\nnote = "Trip €4500"`;
    expect(deriveWorkspaceVerdict(workspaceFor("travel", euroCode, {}))).toEqual({ pill: "€450/day", headline: "€4,500 total · €450/day for 2", numericValue: 4500, unit: "€" });
    expect(deriveWorkspaceVerdict(workspaceFor("subscriptions", programFor("subscriptions"), {}))).toEqual({ pill: "$420/mo", headline: "$420/mo · $300 cap", numericValue: 420, unit: "$/mo" });
    expect(deriveWorkspaceVerdict(workspaceFor("subscriptions", programFor("subscriptions"), { $total: 184, $limit: 200 }))).toEqual({ pill: "$184/mo", headline: "$184/mo · under $200 cap", numericValue: 184, unit: "$/mo" });
  });

  it("covers allocation, checklist fallback and plain fallback", () => {
    expect(deriveWorkspaceVerdict(workspaceFor("allocation", programFor("allocation"), { $contribution: 2080 }))).toEqual({ pill: "$2,080/mo", headline: "$2,080/mo allocation plan", numericValue: 2080, unit: "$/mo" });
    expect(deriveWorkspaceVerdict(workspaceFor("allocation", `$monthly = 1248`, {}))).toEqual({ pill: "$1,248/mo", headline: "$1,248/mo allocation plan", numericValue: 1248, unit: "$/mo" });
    expect(deriveWorkspaceVerdict(workspaceFor("allocation", programFor("allocation"), {})).numericValue).toBe(1250);
    expect(deriveWorkspaceVerdict(workspaceFor("allocation", programFor("allocation"), { $income: 5200, $rate: 40 })).numericValue).toBe(2080);
    expect(deriveWorkspaceVerdict(workspaceFor("laptop-checklist", programFor("laptop-checklist"), {}))).toEqual({ pill: "1/4 done", headline: "1/4 done", numericValue: 1, unit: "" });
    expect(deriveWorkspaceVerdict(workspaceFor("laptop-checklist", programFor("laptop-checklist"), { $v2: true, $v3: true })).pill).toBe("3/4 done");
    expect(deriveWorkspaceVerdict(workspaceFor("planner", programFor("planner"), {}, "Daily planner"))).toEqual({ pill: "", headline: "Daily planner", numericValue: null, unit: "" });
  });
});

describe("formatSignedDelta", () => {
  it("formats signed currency and unit deltas crisply", () => {
    expect(formatSignedDelta(14200, "$")).toBe("+$14,200");
    expect(formatSignedDelta(-3, "pts")).toBe("-3 pts");
    expect(formatSignedDelta(6, "h")).toBe("+6 h");
    expect(formatSignedDelta(0, "$")).toBe("$0");
    expect(formatSignedDelta(0, "pts")).toBe("0 pts");
    expect(formatSignedDelta(-420, "$/mo")).toBe("-$420/mo");
  });
});

describe("parseImportedOpenUiSnapshot", () => {
  it("accepts a valid Forma Surface and extracts its header title", () => {
    const result = parseImportedOpenUiSnapshot(programFor("savings"));
    expect(result).toEqual(expect.objectContaining({ ok: true, title: "Savings & Runway Simulator", scenarioId: "savings" }));
    expect(result.ok && result.code.includes("SurfaceHeader")).toBe(true);
    const fenced = parseImportedOpenUiSnapshot(`Prose\n\`\`\`openui\n${programFor("travel")}\n\`\`\``);
    expect(fenced).toEqual(expect.objectContaining({ ok: true, title: "Trip & Travel Budget Planner" }));
  });

  it("keeps the exact living verdict pill for a tuned Savings snapshot", () => {
    const tuned = programFor("savings").replace("$rate = 24", "$rate = 40");
    const result = parseImportedOpenUiSnapshot(tuned, "tuned-savings.openui");
    expect(result).toEqual(expect.objectContaining({ ok: true, scenarioId: "savings" }));
    if (!result.ok) throw new Error(result.error);
    expect(deriveWorkspaceVerdict(workspaceFor(result.scenarioId, result.code, {}))).toEqual({ pill: "$82.4k", headline: "$82,434 in 36 mo ($2,080/mo)", numericValue: 82434, unit: "$" });
  });

  it("falls back to a cleaned filename stem, then to Imported Decision", () => {
    const bare = `root = Surface([])`;
    expect(parseImportedOpenUiSnapshot(bare, "my-trip-plan.openui")).toEqual(expect.objectContaining({ ok: true, title: "my trip plan" }));
    expect(parseImportedOpenUiSnapshot(bare)).toEqual(expect.objectContaining({ ok: true, title: "Imported Decision" }));
  });

  it("rejects empty, oversized and malformed snapshots", () => {
    expect(parseImportedOpenUiSnapshot("")).toEqual({ ok: false, error: "File is empty." });
    expect(parseImportedOpenUiSnapshot("  \n\t ")).toEqual({ ok: false, error: "File is empty." });
    expect(parseImportedOpenUiSnapshot("x".repeat(180_001))).toEqual({ ok: false, error: "File exceeds 180 KB limit." });
    expect(parseImportedOpenUiSnapshot("not a program at all").ok).toBe(false);
    const unknown = `root = Surface([h])\nh = SurfaceHeader("Bad", "x")\nbad = UnknownThing("x")`;
    const rejected = parseImportedOpenUiSnapshot(unknown);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.length).toBeGreaterThan(0);
    expect(parseImportedOpenUiSnapshot(`root = Surface([missing])`).ok).toBe(false);
  });
});
