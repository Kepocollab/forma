import { expect, it } from "vitest";
import { compareWorkspaces } from "./workspaceComparison";
import { trainingExample } from "@/openui/promptExamples";
import { applyInstantRefine } from "./patchClient";
import { resolveLocalScenario } from "./scenarios";
import { validateOpenUiProgram } from "./liveRepair";

it("recognizes the home examples when typed offline as well as clicked", () => {
  for (const [scenarioId, prompt] of [
    ["running", "Plan a half marathon"],
    ["running", "Plan my first half marathon in 10 weeks."],
    ["cities", "Compare cities"],
    ["income", "Simulate income"],
    ["sprint", "Plan my week"],
  ]) {
    expect(resolveLocalScenario({ prompt })).toEqual(resolveLocalScenario({ scenarioId }));
  }
});

it("compares changed values with the untouched original, including the long run day", () => {
  const base = { id: "a", scenarioId: "live", title: "Run", code: trainingExample, state: {}, updatedAt: 0, patchCount: 0 };
  const b = { ...base, id: "b", code: trainingExample.replaceAll("Sunday", "Saturday"), state: { $weeklyKm: 40, $t1: true } };
  const { rows, delta } = compareWorkspaces(base, b);
  expect(delta).toBe(8);
  expect(rows.filter(r => r.differs)).toHaveLength(2);
  expect(rows.some(r => r.left === "32 km" && r.right === "40 km")).toBe(true);
  expect(rows.some(r => r.left.includes("Sunday") && r.right.includes("Saturday"))).toBe(true);
});

it("opens a working 5-step plan and moves the long run in instant mode without resetting progress", () => {
  const { code } = resolveLocalScenario({ scenarioId: "running" });
  expect(code.match(/TimelineItem\(/g)).toHaveLength(5);
  const next = applyInstantRefine(code, "Move my long runs to Saturday.", { $weeklyKm: 40, $t1: true });
  expect(next?.mergedCode).toContain('$longDay = "Saturday"');
  expect(next?.mergedCode).not.toContain('$longDay = "Sunday"');
  expect(next?.mergedCode).toContain("$weeklyKm = 40");
  expect(next?.mergedCode).toContain("$t1 = true");
  expect(next?.mergedCode.match(/TimelineItem\(/g)).toHaveLength(5);
  expect(validateOpenUiProgram(next!.mergedCode).ok).toBe(true);
});
