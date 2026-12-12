import { describe, expect, it } from "vitest";
import { resumeWorkspace } from "@/hooks/sessionHelpers";
import { resolveLocalScenario } from "./scenarios";
import { compareWorkspaces } from "./workspaceComparison";
import type { SavedWorkspace } from "./workspaceStore";

function plan(prompt: string): SavedWorkspace {
  const { id, title, code } = resolveLocalScenario({ prompt });
  return { id: prompt, scenarioId: id, title, code, state: {}, patchCount: 0, updatedAt: 0 };
}

describe("Rent vs Buy plan comparison", () => {
  it("compares the actual input values even if only one plan was edited", () => {
    const a = plan("Rent vs Buy");
    const b = { ...a, id: "fork", state: { $horizon: "5 yr" } };
    const { rows, delta } = compareWorkspaces(a, b);
    expect(delta).toBe(-17035);
    expect(rows.filter((row) => row.differs)).toEqual([
      { label: "Horizon", left: "10 yr", right: "5 yr", differs: true },
    ]);
  });

  it("shows each currency without inventing a conversion rate", () => {
    const { rows, delta } = compareWorkspaces(plan("Rent vs Buy"), plan("Rent vs Buy €2400 for 5 years"));
    expect(delta).toBeNull();
    expect(rows).toContainEqual({ label: "Monthly rent", left: "$2,400", right: "€2,400", differs: true });
    expect(rows).toContainEqual({ label: "Home price", left: "$480,000", right: "€480,000", differs: true });
  });
});

it("forks a locked Savings decision when carrying a down payment into it", () => {
  const saved: SavedWorkspace = {
    ...plan("Savings"), id: "ws-savings", status: "locked", state: { $rate: 18, $months: 24 },
  };
  const copy = resumeWorkspace(saved, { $rate: 55, $months: 60 }, [saved]);
  expect(copy.id).not.toBe(saved.id);
  expect(copy.status).toBe("exploring");
  expect(copy.title).toContain("(Plan B)");
  expect(copy.state).toEqual({ $rate: 55, $months: 60 });
  expect(copy.code).toContain("$months = 60");
  expect(saved.state).toEqual({ $rate: 18, $months: 24 });
  expect(resumeWorkspace(saved, undefined, [saved]).id).toBe(saved.id);
});
