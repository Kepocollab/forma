import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { CompareModal } from "./CompareModal";
import { CompareSplitCanvas } from "./CompareSplitCanvas";

function buildPlanWorkspace(id: string, title: string, protoDays: number): SavedWorkspace {
  return {
    id,
    scenarioId: "manual-project",
    title,
    code: [
      "root = Surface([plan])",
      `plan = ProjectPlan(${JSON.stringify(title)}, "2027-05-15", [tBrief, tProto], $view, $selected, "2027-05-24", "en", 8, $order)`,
      '$view = "blocks"',
      '$selected = "proto"',
      '$order = "brief,proto"',
      '$sBrief = "done"',
      '$dBrief = 2',
      'tBrief = PlanTask("brief", "Brief", $dBrief, [], $sBrief, "scan")',
      '$sProto = "todo"',
      `$dProto = ${protoDays}`,
      'tProto = PlanTask("proto", "Prototype", $dProto, ["brief"], $sProto, "box")',
    ].join("\n"),
    state: { $dProto: protoDays },
    patchCount: 0,
    status: "exploring",
    updatedAt: 10,
  };
}

describe("CompareSplitCanvas", () => {
  it("renders >= 44px split chips and slider divider for compatible plans", () => {
    const left = buildPlanWorkspace("ws-1", "Launch A", 5);
    const right = buildPlanWorkspace("ws-2", "Launch B (Plan B)", 3);
    const html = renderToStaticMarkup(<CompareSplitCanvas left={left} right={right} lang="en" />);
    expect(html).toContain('data-testid="compare-split-canvas"');
    expect(html).toContain('data-testid="compare-split-0"');
    expect(html).toContain('data-testid="compare-split-50"');
    expect(html).toContain('data-testid="compare-split-100"');
    expect(html).toContain("min-h-11 min-w-11");
    expect(html).toContain('data-testid="compare-split-divider"');
    expect(html).toContain("w-11");
    expect(html).toContain('aria-valuenow="50"');
  });

  it("returns empty markup when workspaces are not compatible ProjectPlans", () => {
    const left = buildPlanWorkspace("ws-1", "Launch A", 5);
    const incompatible: SavedWorkspace = {
      ...left,
      id: "ws-other",
      code: 'root = Surface([h])\nh = SurfaceHeader("Other")',
      state: {},
    };
    expect(renderToStaticMarkup(<CompareSplitCanvas left={left} right={incompatible} lang="en" />)).toBe("");
  });
});

describe("CompareModal responsive layout & FR tu parity", () => {
  it("uses 320px-safe responsive grid, 16px mobile selects, and FR tu copy", () => {
    const left = buildPlanWorkspace("ws-1", "Lancement", 5);
    const right = buildPlanWorkspace("ws-2", "Lancement (Plan B)", 3);
    const pairHtml = renderToStaticMarkup(
      <CompareModal open workspaces={[left, right]} activeId={left.id} lang="fr" onClose={() => {}} />,
    );
    expect(pairHtml).toContain("grid-cols-1 min-[380px]:grid-cols-2");
    expect(pairHtml).toContain("max-sm:text-[16px]");
    expect(pairHtml).toContain("min-h-11");

    const singleHtml = renderToStaticMarkup(
      <CompareModal open workspaces={[left]} activeId={left.id} lang="fr" onClose={() => {}} onCreateVariant={() => {}} />,
    );
    expect(singleHtml).toContain("Crée un Plan B");
    expect(singleHtml).not.toContain("Créez");
  });
});
