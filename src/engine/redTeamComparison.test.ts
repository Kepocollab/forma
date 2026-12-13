import { mergeStatements } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { LOCAL_PATCHES, resolveLocalScenario } from "./scenarios";
import { areComparableWorkspaces, comparableWorkspaces, compareWorkspaces, comparisonPair } from "./workspaceComparison";
import type { SavedWorkspace } from "./workspaceStore";

function plan(prompt: string): SavedWorkspace {
  const { id, title, code } = resolveLocalScenario({ prompt });
  return { id: prompt, scenarioId: id, title, code, state: {}, patchCount: 0, updatedAt: 0 };
}

describe("Comparison of plan changes", () => {
  it.each([
    ["$t2", "Sunday", "Sunday long run"],
    ["$t4", "Saturday", "Rehearse race day on Saturday"],
  ] as const)("shows the evaluated milestone name for %s", (key, day, title) => {
    const a = { ...plan("Plan a half marathon"), state: { $longDay: day } };
    const b = { ...a, id: "fork", state: { ...a.state, [key]: true } };
    const { rows } = compareWorkspaces(a, b);
    expect(rows.filter(row => row.differs)).toEqual([
      { label: title, left: "Off", right: "On", differs: true },
    ]);
  });

  it("uses the rendered label of an inline checklist item with a calculated name", () => {
    const code = `root = Surface([tasks])
$count = 3
$x9 = false
tasks = ChecklistBoard("Errands", [CheckItem("shop", "Buy " + $count + " apples", $x9)])`;
    const a = { ...plan("Plan my week"), scenarioId: "live", code, state: { $count: 5 } };
    const { rows } = compareWorkspaces(a, { ...a, id: "fork", state: { $count: 5, $x9: true } });
    expect(rows.filter(row => row.differs).map(row => row.label)).toEqual(["Buy 5 apples"]);
  });

  it.each([
    ["Rent vs Buy", "rent-stress", -18_669],
    ["Savings", "savings-stress", 1_512],
  ] as const)("reports a change when only the %s projection is stress-tested", (prompt, patchId, expectedDelta) => {
    const a = plan(prompt);
    const code = mergeStatements(a.code, LOCAL_PATCHES[patchId]!, "root");
    const b = { ...a, id: "fork", code, patchCount: 1 };
    const { rows, delta } = compareWorkspaces(a, b);
    expect(delta).toBe(expectedDelta);
    expect(rows.some(row => row.differs && row.left !== row.right)).toBe(true);
    expect(compareWorkspaces(b, { ...b, patchCount: 2 }).rows.some(row => row.differs)).toBe(false);
  });
});

describe("Currency-safe plan comparisons", () => {
  it.each(["€", "£"])("keeps savings amounts in %s without reporting a dollar delta", symbol => {
    const { leftVerdict, rightVerdict, rows, delta } = compareWorkspaces(
      plan("Savings $5000 at 25%"), plan(`Savings ${symbol}6000 at 25%`),
    );
    expect(delta).toBeNull();
    expect(leftVerdict.unit).toBe("$");
    expect(rightVerdict.pill).toBe(`${symbol}59.4k`);
    expect(rightVerdict.headline).toContain(`${symbol}1,500/mo`);
    expect(rows).toContainEqual({ label: "Monthly income", left: "$5,000", right: `${symbol}6,000`, differs: true });
  });

  it("still computes a difference between two euro savings plans", () => {
    const { rightVerdict, delta } = compareWorkspaces(plan("Savings €5000 at 25%"), plan("Savings €6000 at 25%"));
    expect(rightVerdict.unit).toBe("€");
    expect(delta).toBe(9_908);
  });

  it("distinguishes subscriptions of the same magnitude in different currencies", () => {
    const { rows, rightVerdict, delta } = compareWorkspaces(plan("Monthly subscriptions $500"), plan("Monthly subscriptions €500"));
    expect(delta).toBeNull();
    expect(rightVerdict.pill).toBe("€500/mo");
    expect(rightVerdict.headline).toContain("€300 cap");
    expect(rows).toContainEqual({ label: "Monthly burn", left: "$500", right: "€500", differs: true });
  });

  it("preserves pounds in the trip budget row", () => {
    const { rows, delta } = compareWorkspaces(plan("Trip budget $3000"), plan("Trip budget £3000"));
    expect(delta).toBeNull();
    expect(rows).toContainEqual({ label: "Trip budget", left: "$3,000", right: "£3,000", differs: true });
  });

  it("reads explicit currency arguments in live metrics", () => {
    const code = `root = Surface([metrics])
$income = 100
metrics = MetricStrip([MetricTile("Annual income", @FormatCurrency($income * 12, "£"))])`;
    const a = { ...plan("Savings"), code, scenarioId: "live" };
    const { leftVerdict, rightVerdict, rows, delta } = compareWorkspaces(a, { ...a, id: "fork", code: code.replace("£", "€") });
    expect(leftVerdict.pill).toBe("£1,200");
    expect(rightVerdict.pill).toBe("€1,200");
    expect(delta).toBeNull();
    expect(rows).toContainEqual({ label: "Monthly income", left: "£100", right: "€100", differs: true });
  });
});

describe("Strict tool-compatibility gating in Compare", () => {
  it("never pairs unrelated tools (SpatialBoard vs ReviewDeck) and enables Plan B pairing", () => {
    const spatial: SavedWorkspace = {
      id: "ws-spatial", scenarioId: "live", title: "Creative studio loft",
      code: 'root = Surface([r])\nr = SpatialBoard("Creative studio loft", 6, 4.5, [], $l, "en")\n$l = "{}"',
      state: {}, patchCount: 0, updatedAt: 100,
    };
    const deck: SavedWorkspace = {
      id: "ws-deck", scenarioId: "live", title: "Tokyo street food",
      code: 'root = Surface([d])\nd = ReviewDeck("Tokyo street food", [], $d, "en")\n$d = "{}"',
      state: {}, patchCount: 0, updatedAt: 200,
    };
    const deckPlanB: SavedWorkspace = {
      ...deck, id: "ws-deck-b", title: "Tokyo street food (Plan B)", updatedAt: 300,
    };
    expect(areComparableWorkspaces(spatial, deck)).toBe(false);
    expect(comparableWorkspaces([spatial, deck], deck)).toEqual([]);
    expect(comparisonPair([spatial, deck], deck.id)).toEqual([deck, undefined]);
    expect(areComparableWorkspaces(deck, deckPlanB)).toBe(true);
    expect(comparisonPair([spatial, deck, deckPlanB], deckPlanB.id)).toEqual([deck, deckPlanB]);
  });
});
