import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { schedulePlan } from "@/plan/planSchedule";
import type { PlanTaskSpec } from "@/plan/planTypes";
import { dependencyMoved, planningDates, PlanningTicks } from "./diagramParts";
import { graphLayout, planningBoxes, planningGrid, stageHeight } from "./planLayout";

function project(days: number) {
  const task = (id: string, days: number, after: string[] = []): PlanTaskSpec =>
    ({ id, name: id, days, after, status: "todo", fixed: false, icon: "scan" });
  const result = schedulePlan("2027-01-15", [task("Copy", days), task("Design", 5), task("Print", 1, ["Copy", "Design"])]);
  if (!result.ok) throw new Error("Missing test schedule");
  return result.schedule;
}

describe("planning consequences", () => {
  it("uses a compact stage for a short schedule without squeezing mobile controls", () => {
    const plan = project(3), layout = graphLayout(plan);
    const height = stageHeight("planning",layout,3,true);
    expect(height).toBeLessThan(250);
    expect(planningGrid(plan.releaseDay,320,height,3).row).toBeGreaterThanOrEqual(52);
    expect(stageHeight("planning",layout,10,true)).toBeGreaterThanOrEqual(560);
    expect(stageHeight("diagram",layout,3,true)).toBeGreaterThanOrEqual(84 + layout.depth * 80);
  });
  it("only signals a moved dependency, never a delay absorbed by slack", () => {
    const start = project(2), same = project(4), moved = project(7);
    expect(dependencyMoved(start, same, "Copy", "Print")).toBe(false);
    expect(dependencyMoved(start, moved, "Copy", "Print")).toBe(true);
    expect(dependencyMoved(start, moved, "Design", "Print")).toBe(false);
    const grid = planningGrid(8, 320, 320, 3);
    const markup = renderToStaticMarkup(<PlanningTicks before={start} schedule={moved} grid={grid} selected="Copy" lang="fr" />);
    expect(markup).toContain("+2 j");
    expect(markup).not.toContain("+5 j");
  });

  it.each([206, 320, 640, 1196])("keeps dates and final milestone inside %i px", width => {
    const plan = project(260);
    const grid = planningGrid(plan.releaseDay, width, 320, 3);
    const labels = planningDates(plan.start, grid, "fr");
    expect(labels.length).toBeGreaterThan(0);
    let reserved = 0;
    for (const tick of labels) {
      expect(tick.x).toBeGreaterThanOrEqual(reserved);
      reserved = tick.x + tick.label.length * 7 + 9;
      expect(reserved).toBeLessThanOrEqual(width);
    }
    const last = planningBoxes(plan, grid, true).get("Print")!;
    expect(last.x + last.w).toBeLessThanOrEqual(width + .001);
  });
});
