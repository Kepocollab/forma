import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { CheckGlyph } from "@/openui/components/interactive/CheckGlyph";
import { timeLabel } from "./clock";
import { DayTrack } from "./DayTrack";
import { verdict } from "./program";
import type { DayPlan, DayResult, DayTask } from "./schedule";
import { toggleDayCheck } from "./taskInput";

interface TaskProps {
  day: DayPlan;
  result: DayResult;
  readOnly: boolean;
  dragging: number | null;
  onDrag: (span: number | null) => void;
  onChange: (tasks: DayTask[]) => void;
  onSplit: (value: boolean) => void;
}

const REORDER = "forma-press forma-focus-glow inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-[var(--fg-muted)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--fg)] disabled:opacity-30 [@media(pointer:coarse)]:min-h-11";
const REORDER_STYLE = { padding: 0 } as const;

export function DayTasks({ day, result, readOnly, dragging, onDrag, onChange, onSplit }: TaskProps) {
  const { tasks } = day;
  const fr = day.lang === "fr";
  const span = dragging ?? (result.ready ? Math.max(result.finish, result.deadline ?? result.finish) - result.start : 1);
  const wave = useOpticalWave();
  const done = tasks.filter((task) => task.completedOn?.includes(day.date)).length;
  const [removed, setRemoved] = useState<{ index: number; task: DayTask } | null>(null);
  const [last, setLast] = useState("");
  function update(index: number, patch: Partial<DayTask>) {
    onChange(tasks.map((task, i) => i === index ? { ...task, ...patch } : task));
  }
  /** One click moves a task up or down; the schedule below reflows in the same pass. */
  function reorder(from: number, to: number) {
    if (readOnly || to < 0 || to >= tasks.length || from === to) return;
    const next = [...tasks];
    const [held] = next.splice(from, 1);
    if (!held) return;
    next.splice(to, 0, held);
    setRemoved(null);
    onChange(next);
    setLast(fr ? "Ordre ajusté" : "Order changed");
  }
  function restore() {
    if (!removed) return;
    const next = [...tasks];
    next.splice(removed.index, 0, removed.task);
    onChange(next);
    setRemoved(null);
    setLast(fr ? "Tâche rétablie" : "Task restored");
  }
  const late = result.ready && result.deadline !== null && result.finish > result.deadline;
  const proof = last ? `${last} · ${result.ready ? `${fr ? "Fin à" : "Finish"} ${timeLabel(result.finish, fr)} · ${verdict(result, fr)}` : verdict(result, fr)}${late ? (fr ? " · retire ou décale une tâche" : " · trim or move one task") : ""}` : "";
  return (
    <section className="dy-tasks">
      {tasks.length > 0 && <div className="dy-task-head">
        <h3>{fr ? "Tâches du jour" : "Today's tasks"}
          <span className="dy-count" role="status" aria-atomic="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" strokeWidth="2" aria-hidden="true">
              <circle cx="8" cy="8" r="6" stroke="var(--line-strong)" />
              <circle cx="8" cy="8" r="6" stroke="var(--fg)" pathLength="1" strokeDasharray="1"
                strokeDashoffset={1 - done / tasks.length} transform="rotate(-90 8 8)" />
            </svg>
            <span className="forma-mask-clip"><span className="forma-mask-roll" key={done}>{done}/{tasks.length}</span></span>
          </span>
        </h3>
        <label className="dy-switch">
          <input type="checkbox" checked={day.split} onChange={(e) => onSplit(e.target.checked)} />
          {fr ? "Couper autour des réunions" : "Split around meetings"}
        </label>
      </div>}
      {(tasks.length > 0 || proof) && <p className="dy-eval" role="status" aria-live="polite" aria-atomic="true" data-testid="day-eval-proof">{proof}</p>}
      <div data-dragging={dragging !== null}>
        {tasks.map((task, i) => {
          const slots = result.ready ? result.slots.filter((slot) => slot.task === i) : [];
          const times = slots.map((s) => `${timeLabel(s.start)}–${timeLabel(s.end)}`).join(" · ");
          const label = `${fr ? "Tâche" : "Task"} ${i + 1}`;
          const name = task.label || label;
          const checked = Boolean(task.completedOn?.includes(day.date));
          const setDuration = (minutes: number | null) => {
            update(i, { minutes, previous: undefined });
            setLast(fr ? "Durée ajustée" : "Duration changed");
          };
          return (
            <div className="dy-row" key={i} data-done={checked}>
              <button type="button" className="dy-check forma-wave-host" role="checkbox" aria-checked={checked}
                aria-label={fr ? `Terminer ${name}` : `Complete ${name}`} disabled={readOnly || !day.date || !task.label.trim() || !task.minutes}
                onPointerDown={wave.onPointerDown} onClick={(event) => {
                  update(i, toggleDayCheck(task, day.date));
                  setLast(checked ? (fr ? "Rouvert" : "Reopened") : (fr ? "Terminé" : "Done"));
                  if (!checked) wave.trigger(event);
                }}>
                <CheckGlyph checked={checked} shape="circle" />
              </button>
              <div className="dy-task">
                <div className="flex min-w-0 items-center gap-1">
                  <input className="dy-task-label min-w-0 flex-1" aria-label={label} value={task.label} placeholder={label} maxLength={100}
                    onChange={(e) => update(i, { label: e.target.value })} />
                  <span className="inline-flex shrink-0 items-center gap-0.5">
                    <button type="button" className={REORDER} style={REORDER_STYLE} disabled={readOnly || i === 0}
                      aria-label={fr ? `Monter ${name}` : `Move ${name} up`} title={fr ? "Monter" : "Move up"}
                      onClick={() => reorder(i, i - 1)}>
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button type="button" className={REORDER} style={REORDER_STYLE} disabled={readOnly || i === tasks.length - 1}
                      aria-label={fr ? `Descendre ${name}` : `Move ${name} down`} title={fr ? "Descendre" : "Move down"}
                      onClick={() => reorder(i, i + 1)}>
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                  </span>
                </div>
                <span>{times}</span>
              </div>
              {result.ready && task.minutes !== null ? (
                <DayTrack index={i} result={result} minutes={task.minutes} adjustable={!readOnly && !checked} span={span}
                  label={fr ? `Ajuster ${name}` : `Adjust ${name}`} split={day.split} onMinutes={setDuration} onDrag={onDrag} />
              ) : <div className="dy-track" />}
              <label className="dy-minutes">
                <input type="number" inputMode="numeric" min={1} max={1440} aria-label={fr ? `Durée de ${name} en minutes` : `${name} duration in minutes`}
                  title={fr ? "Cliquer pour modifier la durée" : "Click to edit duration"}
                  value={task.minutes ?? ""} placeholder="?" aria-invalid={!task.minutes}
                  onFocus={(event) => event.target.select()} onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    if (!event.target.value) setDuration(null);
                    else if (Number.isInteger(value) && value >= 1 && value <= 1440) setDuration(value);
                  }} />
                min
              </label>
              {!readOnly && <button className="dy-remove forma-press" type="button" aria-label={fr ? `Retirer ${name}` : `Remove ${name}`}
                onClick={() => {
                  setRemoved({ index: i, task });
                  onChange(tasks.filter((_, n) => n !== i));
                  setLast(fr ? "Tâche retirée" : "Task removed");
                }}>
                <X size={14} aria-hidden="true" />
              </button>}
            </div>
          );
        })}
      </div>
      {!readOnly && removed && tasks.length < 48 && (
        <div className="dy-add">
          <button className="forma-press" type="button" onClick={restore}>{fr ? "Annuler la suppression" : "Undo removal"}</button>
        </div>
      )}
    </section>
  );
}
