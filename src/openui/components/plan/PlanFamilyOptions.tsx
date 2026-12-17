import { monthLabel } from "@/plan/planDates";
import type { PlanView } from "@/plan/planTypes";
import type { ViewProps } from "./PlanStage";

export function PlanFamilyOptions({ family, model, lang }: ViewProps & { family: PlanView }) {
  if (family === "calendar" && model.schedule) {
    return <span className="fp-mini fp-month-pill">{monthLabel(model.schedule.start, lang)}</span>;
  }
  return null;
}
