import { MoveHorizontal } from "lucide-react";
import { formatRange, isoForDay, parseIsoDay } from "@/plan/planDates";
import type { PlanLang, PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import type { PlanningGrid } from "./planLayout";
import { TaskIcon } from "./planIcons";

const FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dependencyMoved(before: PlanSchedule, after: PlanSchedule, from: string, to: string) {
  const prior = before.byId.get(from), next = after.byId.get(from);
  const oldTarget = before.byId.get(to), newTarget = after.byId.get(to);
  return !!prior && !!next && !!oldTarget && !!newTarget
    && prior.endDay !== next.endDay && oldTarget.startDay !== newTarget.startDay;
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

export function PlanningTicks({ schedule, before, grid, selected, lang }: {
  schedule: PlanSchedule; before?: PlanSchedule; grid: PlanningGrid; selected: string; lang: PlanLang;
}) {
  const ticks = planningDates(schedule.start, grid, lang);
  return (
    <div className="fp-ticks" aria-hidden="true">
      {ticks.map(({ x, label }) => <div key={x} style={{ left: x }}>{label}</div>)}
      {schedule.tasks.map((task, i) => {
        const shift = task.startDay - (before?.byId.get(task.id)?.startDay ?? task.startDay);
        return (
          <span key={task.id} className={task.id === selected ? "fp-on" : undefined}
            style={{ top: 27 + grid.row * (i + 0.5), maxWidth: grid.left - 7 }}>
            <b>{task.name}</b>
            {shift !== 0 ? <em>{shift > 0 ? "+" : ""}{shift}{lang === "fr" ? " j" : " d"}</em> : null}
          </span>
        );
      })}
    </div>
  );
}

export function NodeContent({ task, lang, hasIn, hasOut }: { task: ScheduledTask; lang: PlanLang; hasIn: boolean; hasOut: boolean }) {
  return (
    <>
      <span className="fp-node-in">
        <TaskIcon name={task.icon} size={18} />
        <b>{task.name}</b>
        <small>{formatRange(task.start, task.end, lang)}</small>
      </span>
      {hasIn ? <span className="fp-port fp-in" /> : null}
      {hasOut ? <span className="fp-port" /> : null}
      {!task.fixed ? <span className="fp-track" /> : null}
      {!task.fixed ? (
        <span className="fp-drag-hint">
          <MoveHorizontal aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
        </span>
      ) : null}
    </>
  );
}
