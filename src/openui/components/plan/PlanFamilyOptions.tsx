import { CircleCheck, MoveVertical } from "lucide-react";
import { monthLabel } from "@/plan/planDates";
import type { PlanView } from "@/plan/planTypes";
import { VIEW_ICONS } from "./planIcons";
import type { ViewProps } from "./PlanStage";

/** Family-specific head element: the exact Diagramme / Planning switch, the block legend or the done counter. */
export function PlanFamilyOptions({ family, view, setView, labels, model, lang }: ViewProps & { family: PlanView }) {
  if (family === "diagram") {
    const choices: PlanView[] = ["diagram", "planning"];
    return (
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
    );
  }
  if (family === "blocks") {
    return (
      <span className="fp-mini">
        <MoveVertical aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
        {labels.blockLegend}
      </span>
    );
  }
  if (family === "kanban") {
    const done = model.schedule?.tasks.filter((task) => task.status === "done").length ?? 0;
    return (
      <span className="fp-mini" aria-live="polite">
        <CircleCheck aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
        <span>{labels.doneCount(done)}</span>
      </span>
    );
  }
  if (family === "calendar" && model.schedule) {
    return <span className="fp-mini">{monthLabel(model.schedule.start, lang)}</span>;
  }
  return null;
}
