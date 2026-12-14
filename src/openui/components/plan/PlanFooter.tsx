import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, Minus, Plus } from "lucide-react";
import { copyToClipboard, planStatusUpdate } from "@/engine/exportSurface";
import { taskFloat } from "@/plan/taskFloat";
import { dayDiff, formatDay, formatRange } from "@/plan/planDates";
import { MAX_TASK_DAYS } from "@/plan/planSchedule";
import { TASK_STATUSES, type TaskStatus } from "@/plan/planTypes";
import { DurationEntry } from "./DurationEntry";
import { PlanCheckButton } from "./PlanCheckButton";
import type { ViewProps } from "./PlanStage";

/**
 * Selected task bar, split into two unmistakable chunks so no text ever collides:
 * left  — the 1-click Done checkbox, task title and date range;
 * right — the one-click status update, consequence badge, then the − N days + duration capsule.
 */
export function PlanFooter({ model, view, labels, lang, ticket, openTrial, title, baseline }: ViewProps) {
  const schedule = model.schedule;
  const fr = lang === "fr";
  const [copied, setCopied] = useState(false);
  const proofTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(proofTimer.current), []);
  if (!schedule) return null;
  const id = view === "kanban" ? ticket : model.selected;
  const task = schedule.byId.get(id) ?? schedule.tasks.find((item) => !item.fixed) ?? schedule.tasks[0];
  if (!task) return null;
  const range = formatRange(task.start, task.end, lang);
  const slack = taskFloat(schedule, task.id);
  const slackText = labels.slackText(slack);
  const slackTone = slack === null ? "milestone" : slack === 0 ? "critical" : "slack";
  const lane = TASK_STATUSES.indexOf(task.status);
  const moveLane = (offset: number) => {
    const next = TASK_STATUSES[Math.max(0, Math.min(2, lane + offset))] as TaskStatus;
    model.setStatus(task.id, next);
  };
  const kanban = view === "kanban";
  const done = task.status === "done";
  const copyStatus = () => {
    const text = planStatusUpdate({
      title, finish: `${formatDay(schedule.release, lang, false)} ${schedule.release.slice(0, 4)}`,
      deltaDays: baseline ? dayDiff(baseline, schedule.release) : null,
      done: schedule.tasks.filter((item) => item.status === "done").length,
      total: schedule.tasks.length,
      lang,
    });
    void copyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.clearTimeout(proofTimer.current);
      proofTimer.current = window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <footer className="fp-bottom" data-view={view}>
      <div className="fp-bottom-lead">
        <PlanCheckButton
          task={task}
          lang={lang}
          readOnly={model.readOnly}
          onToggle={(next) => model.setStatus(task.id, next)}
          label={done ? labels.markedDone : labels.markDone}
          className="fp-bottom-check"
        />
        <div className="fp-task">
          <div className="fp-task-text">
            <span className="fp-title forma-strike-text" data-done={done ? "true" : "false"}>{task.name}</span>
            <span className="fp-range" title={openTrial ? range : slackText}>{openTrial ? slackText : range}</span>
          </div>
        </div>
      </div>
      <div className="fp-bottom-actions">
        {/* A role=button stays live inside PlanStage's read-only fieldset: sharing status never edits the plan. */}
        <div
          role="button"
          tabIndex={0}
          data-testid="plan-copy-status"
          onClick={copyStatus}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); copyStatus(); }
          }}
          aria-label={fr ? "Copier le point projet" : "Copy status update"}
          className="forma-press inline-flex min-h-11 cursor-pointer select-none items-center gap-1.5 rounded-full border border-[color:var(--fp-hair)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--fg-muted)] transition-colors duration-150 hover:text-[var(--fg)]"
        >
          {copied ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.6} aria-hidden="true" />}
          <span role="status" aria-live="polite">
            {copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier le point projet" : "Copy status update")}
          </span>
        </div>
        {!openTrial ? (
          <span className="fp-float" data-tone={slackTone}>{slackText}</span>
        ) : null}
        {!openTrial ? <span className="fp-bottom-rule" aria-hidden="true" /> : null}
        <div className="fp-edit" role="group" aria-label={labels.durationGroup} data-testid="plan-duration">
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
              {task.fixed || model.readOnly ? <span className="fp-duration" aria-live="polite">{labels.days(task.days)}</span> : (
                <DurationEntry
                  key={task.id}
                  name={task.name}
                  days={task.days}
                  label={labels.days(task.days)}
                  fr={lang === "fr"}
                  limit={MAX_TASK_DAYS}
                  onCommit={(n) => model.setDays(task.id, n)}
                />
              )}
              <button type="button" className="fp-round" aria-label={labels.longer} disabled={task.fixed || task.days >= MAX_TASK_DAYS} onClick={() => model.setDays(task.id, task.days + 1)}>
                <Plus aria-hidden="true" width={17} height={17} strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
