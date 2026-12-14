import { Flag, MoveHorizontal } from "lucide-react";
import { durationLabel, formatRange, isoForDay, parseIsoDay } from "@/plan/planDates";
import type { PlanLang, PlanSchedule, ScheduledTask, TaskStatus } from "@/plan/planTypes";
import { PlanCheckButton } from "./PlanCheckButton";
import type { PlanningGrid } from "./planLayout";

const FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dependencyMoved(before: PlanSchedule, after: PlanSchedule, from: string, to: string) {
  const prior = before.byId.get(from);
  const next = after.byId.get(from);
  const oldTarget = before.byId.get(to);
  const newTarget = after.byId.get(to);
  return !!prior && !!next && !!oldTarget && !!newTarget && prior.endDay !== next.endDay && oldTarget.startDay !== newTarget.startDay;
}

function tickLabel(start: string, j: number, grid: PlanningGrid, lang: PlanLang): string {
  const date = parseIsoDay(isoForDay(start, j + 1));
  if (!date) return String(j + 1);
  const month = (lang === "fr" ? FR_SHORT : EN_SHORT)[date.month - 1];
  if (grid.limit >= 365) return month + " " + date.year;
  if (grid.limit > 28 || ((j === 0 || date.day === 1) && grid.unit > 15)) {
    return lang === "fr" ? `${date.day} ${month}` : `${month} ${date.day}`;
  }
  return String(date.day);
}

/** Leave room for the entire date, including its month on long or dense projects. */
export function planningDates(start: string, grid: PlanningGrid, lang: PlanLang) {
  const ticks: { x: number; label: string }[] = [];
  if (grid.unit <= 0) return ticks;
  let reserved = 0;
  const stride = Math.max(grid.step, Math.ceil(26 / grid.unit));
  for (let j = 0; j < grid.limit; j += stride) {
    const x = j * grid.unit;
    if (x < reserved) continue;
    const label = tickLabel(start, j, grid, lang);
    const space = 9 + label.length * 7;
    if (x + space > grid.limit * grid.unit || ticks.at(-1)?.label === label) continue;
    ticks.push({ x: grid.left + x, label });
    reserved = x + space + 6;
  }
  return ticks;
}

export function PlanningTicks({
  schedule,
  before,
  grid,
  selected,
  lang,
  readOnly = false,
  onSelect,
  onToggle,
}: {
  schedule: PlanSchedule;
  before?: PlanSchedule;
  grid: PlanningGrid;
  selected: string;
  lang: PlanLang;
  readOnly?: boolean;
  onSelect?: (id: string) => void;
  onToggle?: (id: string, next: TaskStatus) => void;
}) {
  const ticks = planningDates(schedule.start, grid, lang);
  return (
    <div className="fp-ticks">
      {ticks.map(({ x, label }) => (
        <div key={x} aria-hidden="true" style={{ left: x }}>{label}</div>
      ))}
      {schedule.tasks.map((task, i) => {
        const shift = task.startDay - (before?.byId.get(task.id)?.startDay ?? task.startDay);
        const done = task.status === "done";
        const on = task.id === selected;
        return (
          <div
            key={task.id}
            className={`fp-tick-row${on ? " fp-on" : ""}`}
            style={{ top: 27 + grid.row * (i + 0.5), width: Math.max(60, grid.left - 8) }}
          >
            {onToggle ? (
              <PlanCheckButton
                task={task}
                lang={lang}
                readOnly={readOnly}
                compact
                onToggle={(next) => onToggle(task.id, next)}
                className="fp-tick-check"
              />
            ) : null}
            <span
              className={on ? "fp-on" : undefined}
              onClick={onSelect && !task.fixed ? () => onSelect(task.id) : undefined}
              title={task.name}
            >
              <b className="forma-strike-text" data-done={done ? "true" : "false"}>{task.name}</b>
              {shift !== 0 ? <em>{shift > 0 ? "+" : ""}{shift}{lang === "fr" ? " j" : " d"}</em> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function NodeContent({
  task,
  lang,
  hasIn,
  hasOut,
  barWidth,
  outsideLeft,
}: {
  task: ScheduledTask;
  lang: PlanLang;
  hasIn: boolean;
  hasOut: boolean;
  barWidth?: number;
  outsideLeft?: boolean;
}) {
  const done = task.status === "done";
  const dur = task.fixed ? (lang === "fr" ? "Jalon" : "Milestone") : durationLabel(task.days, lang);
  const range = formatRange(task.start, task.end, lang);
  const w = barWidth ?? 0;
  const milestoneFitsInside = task.fixed && w >= 104;
  const durFitsInside = !task.fixed && w >= 54;
  const showOutside = w > 0 && (task.fixed ? !milestoneFitsInside : !durFitsInside);
  const showBarRange = !task.fixed && w >= 142;

  return (
    <>
      <span className="fp-node-in">
        <span className="fp-node-top">
          {task.fixed ? <Flag aria-hidden="true" size={14} strokeWidth={1.85} className="fp-node-flag" /> : null}
          <span className="fp-node-dur">{dur}</span>
        </span>
        <b className="forma-strike-text" data-done={done ? "true" : "false"}>{task.name}</b>
        <small>{range}</small>
      </span>
      <span className="fp-time-label" aria-hidden="true">
        {task.fixed ? <Flag size={13} strokeWidth={2} className="fp-time-flag" /> : null}
        {(milestoneFitsInside || durFitsInside) ? <b>{dur}</b> : null}
        {showBarRange ? <small>{range}</small> : null}
      </span>
      {showOutside ? (
        <span className="fp-time-outside" data-side={outsideLeft ? "left" : "right"} aria-hidden="true">
          {dur}
        </span>
      ) : null}
      {hasIn ? <span className="fp-port fp-in" /> : null}
      {hasOut ? <span className="fp-port" /> : null}
      {!task.fixed ? <span className="fp-track" /> : null}
      {!task.fixed ? (
        <span className="fp-drag-hint">
          <MoveHorizontal aria-hidden="true" width={15} height={15} strokeWidth={1.75} />
        </span>
      ) : null}
    </>
  );
}
