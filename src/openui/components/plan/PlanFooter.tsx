import { ArrowLeft, ArrowRight, Minus, Plus } from "lucide-react";
import { taskFloat } from "@/plan/taskFloat";
import { formatRange } from "@/plan/planDates";
import { TASK_STATUSES, type TaskStatus } from "@/plan/planTypes";
import { TaskIcon } from "./planIcons";
import { DurationEntry } from "./DurationEntry";
import type { ViewProps } from "./PlanStage";

/** Selected task: glyph, name and dates, with a duration stepper (or a lane stepper on the Kanban). */
export function PlanFooter({ model, view, labels, lang, scale, ticket, openTrial, mobile }: ViewProps) {
  const schedule = model.schedule;
  if (!schedule) return null;
  const id = view === "kanban" ? ticket : model.selected;
  const task = schedule.byId.get(id) ?? schedule.tasks.find((item) => !item.fixed) ?? schedule.tasks[0];
  if (!task) return null;
  const range = formatRange(task.start, task.end, lang);
  const slack = taskFloat(schedule, task.id);
  const margin = slack === null ? "" : lang === "fr"
    ? slack ? `${slack} j de marge` : "Aucune marge"
    : slack ? `${labels.days(slack)} spare` : "No slack";
  const lane = TASK_STATUSES.indexOf(task.status);
  const moveLane = (offset: number) => {
    const next = TASK_STATUSES[Math.max(0, Math.min(2, lane + offset))] as TaskStatus;
    model.setStatus(task.id, next);
  };
  const kanban = view === "kanban";

  return (
    <footer className="fp-bottom">
      <div className="fp-task">
        <span className="fp-glyph" aria-hidden="true">
          <TaskIcon name={task.icon} size={19} />
        </span>
        <div className="fp-task-text">
          <span className="fp-title">{task.name}</span>
          <span className="fp-range" title={openTrial ? range : margin}>{openTrial ? margin : range}</span>
        </div>
      </div>
      {margin && !openTrial && !mobile && view !== "kanban" && <span className="fp-float">{margin}</span>}
      <div className="fp-edit">
        {kanban ? (
          <>
            <button type="button" className="fp-round" aria-label={labels.previousStep} disabled={lane <= 0} onClick={() => moveLane(-1)}>
              <ArrowLeft aria-hidden="true" width={17} height={17} strokeWidth={1.75} />
            </button>
            <span className="fp-duration" aria-live="polite">{labels.lanes[task.status]}</span>
            <button type="button" className="fp-round" aria-label={labels.nextStep} disabled={lane >= 2} onClick={() => moveLane(1)}>
              <ArrowRight aria-hidden="true" width={17} height={17} strokeWidth={1.75} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="fp-round" aria-label={labels.shorter} disabled={task.fixed || task.days <= 1} onClick={() => model.setDays(task.id, task.days - 1)}>
              <Minus aria-hidden="true" width={17} height={17} strokeWidth={1.75} />
            </button>
            {task.fixed || model.readOnly ? <span className="fp-duration">{labels.days(task.days)}</span> :
              <DurationEntry key={task.id} name={task.name} days={task.days} label={labels.days(task.days)}
                fr={lang === "fr"} limit={Math.max(scale, task.days)} onCommit={n => model.setDays(task.id, n)} />}
            <button type="button" className="fp-round" aria-label={labels.longer} disabled={task.fixed || task.days >= scale} onClick={() => model.setDays(task.id, task.days + 1)}>
              <Plus aria-hidden="true" width={17} height={17} strokeWidth={1.75} />
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
