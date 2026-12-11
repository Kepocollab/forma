import { describe, expect, it } from "vitest";
import { deriveChainedState } from "./chainState";
import { buildMarkdownExport, downloadTextFile } from "./exportSurface";
import { extractOpenUiProgram } from "./liveShared";
import { LOCAL_PROGRAMS } from "./scenarios";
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

describe("buildMarkdownExport", () => {
  it("includes title, timestamp, live state, checklist and next steps", () => {
    const markdown = buildMarkdownExport(sampleWorkspace);
    expect(markdown).toContain("# Savings & Runway Simulator");
    expect(markdown).toContain("2026-12-11T10:30:00.000Z");
    expect(markdown).toContain("2 live patches");
    expect(markdown).toContain("| `$income` | 5200 |");
    expect(markdown).toContain("| `$rate` | 24 |");
    expect(markdown).toContain("- [x] Three months of expenses in cash");
    expect(markdown).toContain("- [ ] Automate transfers on payday");
    expect(markdown).toContain("## Next steps");
    expect(markdown).toContain("Open allocation breakdown");
    expect(markdown).toContain("Built with Forma");
  });

  it("handles an empty state without a parameters table", () => {
    const markdown = buildMarkdownExport({ ...sampleWorkspace, state: {}, patchCount: 0 });
    expect(markdown).not.toContain("## Live parameters");
    expect(markdown).toContain("0 live patches");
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

  it("adds cancelled subscription burn to the savings rate using savings defaults", () => {
    // Real subscriptions state has no $income/$rate; defaults 5200 / 24 apply
    // and only the real $rate symbol is emitted (never a fake $savedBurn).
    const realistic = deriveChainedState("subscriptions", "savings", { $monthlyBurn: 420, $cap: 300 });
    expect(realistic).toEqual({ $rate: 26 });
    expect(realistic).not.toHaveProperty("$savedBurn");
    const withIncome = { $income: 5200, $rate: 24, $monthlyBurn: 420, $cap: 300 };
    expect(deriveChainedState("subscriptions", "savings", withIncome)).toEqual({ $rate: 26 });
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
