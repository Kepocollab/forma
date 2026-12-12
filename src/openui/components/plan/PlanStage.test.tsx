import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanStage, type StageProps } from "./PlanStage";
import { planLabels } from "./planLabels";
import type { PlanModel } from "./usePlanModel";
import type { PlanLang } from "@/plan/planTypes";

function stubModel(issues: number): PlanModel {
  return {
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
