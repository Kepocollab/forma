import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { addDays } from "@/plan/planDates";
import { asMinutes, clock, localToday } from "./clock";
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

export function DayConstraints({ day, readOnly, onBusy, onDate, startRef, onStart, onDeadline }: Props) {
  const fr = day.lang === "fr";
  const today = useLocalDate();
  const reuseToday = day.date !== today;
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  const [removed, setRemoved] = useState<BusyTime | null>(null);
  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelectorAll<HTMLInputElement>(".dy-block input:first-of-type")[day.busy.length - 1]?.focus();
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
        <label>{fr ? "Limite" : "Deadline"}
          <input type="time" aria-invalid={day.deadline === null || (day.deadline !== 0 && day.deadline <= (day.start ?? -1))}
            value={clock(day.deadline)} onChange={(e) => onDeadline(e.target.value)} />
        </label>
      </div>
      <div className="dy-blocks" ref={list}>
        {day.busy.map((span, i) => {
          const label = span.label || (fr ? "Indisponible" : "Busy");
          return (
            <div className="dy-block" key={i}>
              <span className="dy-hatched">{label}</span>
              <div>
                <input type="time" aria-label={fr ? `Début de ${label}` : `${label} starts`}
                  value={clock(span.start)} aria-invalid={span.start === null}
                  onChange={(e) => update(i, { start: asMinutes(e.target.value) })} />
                <span aria-hidden="true">–</span>
                <input type="time" aria-label={fr ? `Fin de ${label}` : `${label} ends`}
                  value={clock(span.end)} aria-invalid={span.end === null || (span.end !== 0 && span.end <= (span.start ?? -1))}
                  onChange={(e) => update(i, { end: asMinutes(e.target.value) })} />
                {!readOnly && <button className="dy-remove forma-press" type="button" aria-label={fr ? `Retirer ${label}` : `Remove ${label}`}
                  onClick={() => { setRemoved(span); onBusy(day.busy.filter((_, n) => n !== i)); }}>
                  <X size={14} aria-hidden="true" />
                </button>}
              </div>
            </div>
          );
        })}
        {!readOnly && day.busy.length < 24 && <div className="dy-add-block">
          <button type="button" className="forma-press" onClick={() => {
            added.current = true;
            onBusy([...day.busy, { label: fr ? "Indisponible" : "Busy", start: null, end: null }]);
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
