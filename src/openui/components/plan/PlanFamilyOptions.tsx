import { CheckCircle2 } from "lucide-react";
import { monthLabel } from "@/plan/planDates";
import type { PlanView } from "@/plan/planTypes";
import type { ViewProps } from "./PlanStage";

/** Family-specific metadata + calm live completion progress (`1 / 4 done`), with zero duplicate view switchers. */
export function PlanFamilyOptions({ family, labels, model, lang }: ViewProps & { family: PlanView }) {
  const tasks = model.schedule?.tasks ?? [];
  const done = tasks.filter((task) => task.status === "done").length;
  const total = tasks.length;

  const progressPill = total > 0 ? (
    <span className="fp-mini fp-progress-pill" aria-live="polite" data-complete={done === total ? "true" : undefined}>
      <CheckCircle2 aria-hidden="true" width={15} height={15} strokeWidth={1.85} />
      <span>{labels.doneCount(done, total)}</span>
    </span>
  ) : null;

  if (family === "calendar" && model.schedule) {
    return (
      <>
        <span className="fp-mini fp-month-pill">{monthLabel(model.schedule.start, lang)}</span>
        {progressPill}
      </>
    );
  }
  return progressPill;
}
