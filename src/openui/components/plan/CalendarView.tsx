import { useMemo } from "react";
import { addDays, dayDiff, durationLabel, parseIsoDay, weekdayIndex } from "@/plan/planDates";
import type { PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import { PlanCheckButton } from "./PlanCheckButton";
import type { ViewProps } from "./PlanStage";

const FR_DAYS_SHORT = ["L", "M", "M", "J", "V", "S", "D"];
const EN_DAYS_SHORT = ["M", "T", "W", "T", "F", "S", "S"];
const FR_DAYS_FULL = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const EN_DAYS_FULL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface Segment {
  task: ScheduledTask;
  from: number;
  to: number;
  lane: number;
}

/** Real calendar weeks (Monday first) with 1-click completion checkboxes on every segment. */
export function CalendarView({ model, labels, lang, mobile }: ViewProps) {
  const schedule = model.schedule as PlanSchedule;
  const weeks = useMemo(() => {
    const first = addDays(schedule.start, -weekdayIndex(schedule.start));
    const last = addDays(schedule.release, 6 - weekdayIndex(schedule.release));
    const count = Math.round((dayDiff(first, last) + 1) / 7);
    return Array.from({ length: count }, (_unused, w) => {
      const weekStart = addDays(first, w * 7);
      const segments: Segment[] = [];
      const laneEnds: number[] = [];
      for (const task of schedule.tasks) {
        const a = Math.max(0, dayDiff(weekStart, task.start));
        const b = Math.min(6, dayDiff(weekStart, task.end));
        if (b < 0 || a > 6 || a > b) continue;
        let lane = laneEnds.findIndex((end) => end < a);
        if (lane < 0) lane = laneEnds.push(-1) - 1;
        laneEnds[lane] = b;
        segments.push({ task, from: a, to: b, lane });
      }
      return { weekStart, segments, lanes: laneEnds.length };
    });
  }, [schedule]);
  const dayNames = lang === "fr"
    ? (mobile ? FR_DAYS_SHORT : FR_DAYS_FULL)
    : (mobile ? EN_DAYS_SHORT : EN_DAYS_FULL);
  const months = lang === "fr" ? FR_SHORT : EN_SHORT;

  return (
    <div className="fp-scene fp-calendar fp-swap-in" role="grid" aria-label={labels.views.calendar}>
      <div className="fp-cal-row fp-cal-names" role="row">
        {dayNames.map((name, index) => <span key={index} role="columnheader">{name}</span>)}
      </div>
      {weeks.map(({ weekStart, segments, lanes }) => (
        <div key={weekStart} className="fp-cal-week" role="row" style={{ ["--lanes" as string]: Math.max(1, lanes) }}>
          {Array.from({ length: 7 }, (_unused, d) => {
            const iso = addDays(weekStart, d);
            const date = parseIsoDay(iso);
            const outside = dayDiff(schedule.start, iso) < 0 || dayDiff(iso, schedule.release) < 0;
            const label = date && (date.day === 1 || iso === schedule.start) && !mobile ? `${date.day} ${months[date.month - 1]}` : String(date?.day ?? "");
            return <span key={iso} role="gridcell" className={`fp-cal-day${outside ? " fp-out" : ""}`} style={{ gridColumn: d + 1 }}>{label}</span>;
          })}
          {segments.map(({ task, from, to, lane }) => {
            const short = mobile && from === to;
            const selected = task.id === model.selected;
            const done = task.status === "done";
            return (
              <div
                key={task.id}
                className="fp-cal-task"
                data-short={short}
                data-selected={selected ? "true" : undefined}
                data-done={done ? "true" : undefined}
                style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane + 2 }}
              >
                <button
                  type="button"
                  className="fp-cal-body"
                  title={task.name}
                  aria-pressed={selected}
                  aria-label={`${task.name}, ${labels.days(task.days)}, ${labels.lanes[task.status]}`}
                  onClick={() => !task.fixed && model.select(task.id)}
                  onKeyDown={(event) => {
                    const dir = ({ ArrowUp: 1, ArrowRight: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[event.key];
                    if (!dir || task.fixed) return;
                    event.preventDefault();
                    model.setDays(task.id, task.days + dir);
                  }}
                >
                  <span className="fp-cal-name forma-strike-text" data-done={done ? "true" : "false"}>
                    {short ? Array.from(task.name).slice(0, 2).join("") : task.name}
                  </span>
                  {!short && !task.fixed ? (
                    <small className="fp-cal-dur">{durationLabel(task.days, lang)}</small>
                  ) : null}
                </button>
                <PlanCheckButton
                  task={task}
                  lang={lang}
                  readOnly={model.readOnly}
                  compact
                  onToggle={(next) => model.setStatus(task.id, next)}
                  className="fp-cal-check"
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
