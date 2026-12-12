import { MoveHorizontal } from "lucide-react";
import { formatRange, isoForDay, parseIsoDay } from "@/plan/planDates";
import type { PlanLang, PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import type { PlanningGrid } from "./planLayout";
import { TaskIcon } from "./planIcons";

const FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function tickLabel(start: string, j: number, unit: number, lang: PlanLang): string {
  const date = parseIsoDay(isoForDay(start, j + 1));
  if (!date) return String(j + 1);
  const month = (lang === "fr" ? FR_SHORT : EN_SHORT)[date.month - 1];
  if ((j === 0 || date.day === 1) && unit > 15) return lang === "fr" ? `${date.day} ${month}` : `${month} ${date.day}`;
  return String(date.day);
}

export function PlanningTicks({ schedule, grid, selected, lang }: { schedule: PlanSchedule; grid: PlanningGrid; selected: string; lang: PlanLang }) {
  const ticks: number[] = [];
  let lastX = -Infinity;
  const minGapPx = 26;
  for (let j = 0; j < grid.limit; j += grid.step) {
    const x = grid.left + j * grid.unit;
    if (x - lastX < minGapPx) continue;
    ticks.push(j);
    lastX = x;
  }
  return (
    <div className="fp-ticks" aria-hidden="true">
      {ticks.map((j) => (
        <div key={`t${j}`} style={{ left: `${grid.left + j * grid.unit}px` }}>{tickLabel(schedule.start, j, grid.unit, lang)}</div>
      ))}
      {schedule.tasks.map((task, i) => (
        <span key={task.id} className={task.id === selected ? "fp-on" : undefined} style={{ top: `${27 + grid.row * (i + 0.5)}px` }}>{task.name}</span>
      ))}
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
