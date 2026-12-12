import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanStage, type StageProps } from "./PlanStage";
import { schedulePlan } from "@/plan/planSchedule";
import { planLabels } from "./planLabels";
import type { PlanModel } from "./usePlanModel";
import type { PlanLang } from "@/plan/planTypes";

function stubModel(issues: number): PlanModel {
  return {
    readOnly: false,
    registry: { register: () => undefined, remove: () => undefined },
    entries: [],
    schedule: null,
    issues,
    selected: "",
    order: [],
    draft: null,
    preview: () => undefined,
    commit: () => undefined,
    cancel: () => undefined,
    setDays: () => undefined,
    setStatus: () => undefined,
    select: () => undefined,
  };
}

function renderStage(lang: PlanLang, issues: number): string {
  const props: StageProps = {
    title: "Lancement",
    manual: false,
    model: stubModel(issues),
    view: "diagram",
    setView: () => undefined,
    labels: planLabels(lang),
    lang,
    baseline: "",
    scale: 1,
    width: 1024,
  };
  return renderToStaticMarkup(<PlanStage {...props} />);
}

it("keeps view navigation outside the disabled editor when a schedule is locked", () => {
  const result = schedulePlan("2027-05-01", [
    { id: "a", name: "Test", days: 2, after: [], fixed: false, icon: "scan", status: "todo" },
  ]);
  if (!result.ok) throw new Error("Missing test schedule");
  const model = { ...stubModel(0), schedule: result.schedule, readOnly: true };
  const markup = renderToStaticMarkup(<PlanStage model={model} title="Test" view="blocks" lang="en"
    labels={planLabels("en")} setView={() => undefined} width={1024} baseline="" scale={8} />);
  expect(markup).toMatch(/fp-view-trigger.*<fieldset disabled="" class="fp-body">.*fp-edit.*<\/fieldset>/s);
});

it("offers an exact day entry wherever duration can change, not on a locked plan or status board", () => {
  const result = schedulePlan("2027-05-01", [
    { id: "a", name: "Essai", days: 2, after: [], fixed: false, icon: "scan", status: "todo" },
  ]);
  if (!result.ok) throw new Error("Missing test schedule");
  const render = (view: StageProps["view"], readOnly = false) => renderToStaticMarkup(
    <PlanStage model={{ ...stubModel(0), selected: "a", schedule: result.schedule, readOnly }} title="Test" view={view}
      lang="fr" labels={planLabels("fr")} setView={() => undefined} width={320} baseline="" scale={8} />,
  );
  expect(render("blocks")).toContain('data-testid="plan-enter-days"');
  expect(render("planning")).toContain("2 jours");
  expect(render("blocks", true)).not.toContain('data-testid="plan-enter-days"');
  expect(render("kanban")).not.toContain('data-testid="plan-enter-days"');
});

describe("PlanStage invalid plan", () => {
  it("announces an invalid plan instead of rendering nothing (fr)", () => {
    const markup = renderStage("fr", 1);
    expect(markup).toContain('data-testid="plan-invalid-notice"');
    expect(markup).toContain("Planning invalide");
  });

  it("announces an invalid plan instead of rendering nothing (en)", () => {
    const markup = renderStage("en", 2);
    expect(markup).toContain('data-testid="plan-invalid-notice"');
    expect(markup).toContain("Invalid plan");
  });

  it("renders nothing only when there is no plan and no issue", () => {
    expect(renderStage("fr", 0)).toBe("");
  });
});
