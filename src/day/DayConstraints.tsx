import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { addDays } from "@/plan/planDates";
import { asMinutes, clock, DAY_MINUTES, dayMinuteText, endMinute, localToday } from "./clock";
import { useLocalDate } from "./useLocalDate";
import type { BusyTime, DayPlan } from "./schedule";

interface Props {
  day: DayPlan;
  readOnly: boolean;
  onBusy: (spans: BusyTime[]) => void;
  onDate: (date: string) => void;
  startRef?: Ref<HTMLInputElement>;
  onStart: (time: string) => void;
  onDeadline: (time: string) => void;
}

function editedTime(raw: string, previous: number | null): number | null {
  const value = asMinutes(raw);
  return value === null || previous === null || previous < DAY_MINUTES ? value : value + DAY_MINUTES;
}

function NextDay({ value, label, onChange }: { value: number; label: string; onChange: (next: number) => void }) {
  const checked = value >= DAY_MINUTES;
  return <label className="dy-next-day">
    <input type="checkbox" checked={checked} onChange={() => onChange(value + (checked ? -DAY_MINUTES : DAY_MINUTES))} />
    {label}
  </label>;
}

/** A fresh block lands on the next clean half-hour that is still free, never invalid. */
function nextSlot(day: DayPlan): { start: number; end: number } {
  const taken = day.busy.flatMap((span) => span.start === null || span.end === null
    ? [] : [{ start: span.start, end: endMinute(span.end) }]);
  let start = Math.min(23 * 60, Math.max(0, Math.ceil((day.start ?? 9 * 60) / 30) * 30));
  for (let step = 0; step < 48 && start + 30 <= DAY_MINUTES; step += 1) {
    const end = start + 30;
    if (!taken.some((span) => start < span.end && end > span.start)) return { start, end };
    start += 30;
  }
  return { start: 14 * 60, end: 14 * 60 + 30 };
}

export function DayConstraints({ day, readOnly, onBusy, onDate, startRef, onStart, onDeadline }: Props) {
  const fr = day.lang === "fr";
  const today = useLocalDate();
  const reuseToday = day.date !== today;
  const limit = day.deadline;
  const inverted = limit !== null && endMinute(limit) <= (day.start ?? -1);
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  const [removed, setRemoved] = useState<BusyTime | null>(null);
  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelector<HTMLInputElement>(`.dy-block[data-block="${day.busy.length - 1}"] .dy-block-label`)?.focus();
  }, [day.busy.length]);
  function update(i: number, patch: Partial<BusyTime>) {
    onBusy(day.busy.map((span, j) => i === j ? { ...span, ...patch } : span));
  }

  return (
    <div className="dy-limits">
      <div className="dy-date">
        <label>{fr ? "Jour" : "Day"}
          <input aria-label={fr ? "Date du planning" : "Schedule date"} type="date" disabled={readOnly}
            min="0100-01-01" max="9999-12-31" value={day.date} onChange={(e) => onDate(e.target.value)} />
        </label>
        {!readOnly && <button type="button" className="forma-press" data-testid="day-reuse" onClick={() => onDate(addDays(localToday(), reuseToday ? 0 : 1))}>
          {reuseToday ? (fr ? "Aujourd’hui" : "Today") : (fr ? "Demain" : "Tomorrow")}
        </button>}
      </div>
      <div className="dy-window">
        <label>{fr ? "Début" : "Start"}
          <input ref={startRef} type="time" value={clock(day.start)} aria-invalid={day.start === null}
            onChange={(e) => onStart(e.target.value)} />
        </label>
        <div className="dy-time-group">
          <label>{fr ? "Limite" : "Deadline"}
            <input type="time" aria-invalid={day.deadlineInvalid || inverted}
              value={clock(limit)} onChange={(e) => onDeadline(dayMinuteText(editedTime(e.target.value, limit)))} />
          </label>
          {limit !== null && (inverted || limit >= DAY_MINUTES) && <NextDay value={limit}
            label={fr ? "Limite le lendemain" : "Deadline next day"}
            onChange={(next) => onDeadline(dayMinuteText(next))} />}
        </div>
      </div>
      <div className="dy-blocks" ref={list}>
        {day.busy.map((span, i) => {
          const label = span.label || (fr ? "Indisponible" : "Busy");
          const invertedBlock = span.end !== null && endMinute(span.end) <= (span.start ?? -1);
          return (
            <div className="dy-block" key={i} data-block={i}>
              <div>
                <span className="dy-hatched" aria-hidden="true" />
                <input className="dy-block-label min-w-0 flex-1 rounded-[11px] border border-[var(--line)] bg-[var(--surface-alt)] px-2 py-1.5 text-[12px] text-[var(--fg)] placeholder:text-[var(--fg-muted)] disabled:opacity-60 [@media(pointer:coarse)]:min-h-11"
                  aria-label={fr ? `Nom du créneau ${i + 1}` : `Name of block ${i + 1}`}
                  placeholder={fr ? "Réunion, rendez-vous…" : "Meeting, appointment…"}
                  maxLength={40} value={span.label} disabled={readOnly}
                  onChange={(e) => update(i, { label: e.currentTarget.value })} />
              </div>
              <div>
                <input type="time" aria-label={fr ? `Début de ${label}` : `${label} starts`}
                  value={clock(span.start)} aria-invalid={span.start === null}
                  onChange={(e) => update(i, { start: editedTime(e.target.value, span.start) })} />
                <span aria-hidden="true">–</span>
                <input type="time" aria-label={fr ? `Fin de ${label}` : `${label} ends`}
                  value={clock(span.end)} aria-invalid={span.end === null || invertedBlock}
                  onChange={(e) => update(i, { end: editedTime(e.target.value, span.end) })} />
                {!readOnly && <button className="dy-remove forma-press" type="button" aria-label={fr ? `Retirer ${label}` : `Remove ${label}`}
                  onClick={() => { setRemoved(span); onBusy(day.busy.filter((_, n) => n !== i)); }}>
                  <X size={14} aria-hidden="true" />
                </button>}
              </div>
              {span.start !== null && span.start >= DAY_MINUTES && <NextDay value={span.start}
                label={fr ? `Début de ${label} le lendemain` : `${label} starts next day`}
                onChange={(start) => update(i, { start })} />}
              {span.end !== null && (invertedBlock || span.end >= DAY_MINUTES) && <NextDay value={span.end}
                label={fr ? `Fin de ${label} le lendemain` : `${label} ends next day`}
                onChange={(end) => update(i, { end })} />}
            </div>
          );
        })}
        {!readOnly && day.busy.length < 24 && <div className="dy-add-block">
          <button type="button" className="forma-press" onClick={() => {
            added.current = true;
            const slot = nextSlot(day);
            onBusy([...day.busy, { label: "", start: slot.start, end: slot.end }]);
          }}><Plus size={14} aria-hidden="true" />{fr ? "Bloquer un créneau" : "Block time"}</button>
          {removed && <button className="forma-press" type="button" onClick={() => {
            onBusy([...day.busy, removed]);
            setRemoved(null);
          }}>{fr ? "Rétablir" : "Restore"}</button>}
        </div>}
      </div>
    </div>
  );
}
