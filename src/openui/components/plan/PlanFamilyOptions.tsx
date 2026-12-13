import { CheckCircle2 } from "lucide-react";
import { monthLabel } from "@/plan/planDates";
import type { PlanView } from "@/plan/planTypes";
import { VIEW_ICONS } from "./planIcons";
import type { ViewProps } from "./PlanStage";

/** Family-specific options + calm live completion progress (`1 / 4 done`) cleanly separated. */
export function PlanFamilyOptions({ family, view, setView, labels, model, lang, manual }: ViewProps & { family: PlanView }) {
  const tasks = model.schedule?.tasks ?? [];
  const done = tasks.filter((task) => task.status === "done").length;
  const total = tasks.length;

  const progressPill = total > 0 ? (
    <span className="fp-mini fp-progress-pill" aria-live="polite" data-complete={done === total ? "true" : undefined}>
      <CheckCircle2 aria-hidden="true" width={15} height={15} strokeWidth={1.85} />
      <span>{labels.doneCount(done, total)}</span>
    </span>
  ) : null;

  if (family === "diagram") {
    const choices: PlanView[] = ["diagram", "planning"];
    return (
      <>
        {!manual ? (
          <div className="fp-switch" role="group" aria-label={labels.sceneLabel} style={{ ["--pos" as string]: view === "planning" ? "100%" : "0%" }}>
            {choices.map((choice) => {
              const Icon = VIEW_ICONS[choice];
              return (
                <button key={choice} type="button" aria-pressed={view === choice} onClick={() => view !== choice && setView(choice)}>
                  <Icon aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
                  {labels.views[choice]}
                </button>
              );
            })}
          </div>
        ) : null}
        {progressPill}
      </>
    );
  }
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
