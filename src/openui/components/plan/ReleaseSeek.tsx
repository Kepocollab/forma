import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import { dayDiff, formatDay, isoForDay } from "@/plan/planDates";
import { earlierOptions, previewCut, releaseCuts, shiftedStarts } from "@/plan/releaseSeek";
import type { PlanLang, PlanSchedule } from "@/plan/planTypes";
import { useFormaHost } from "@/openui/hostContext";
import type { PlanModel } from "./usePlanModel";

interface Goal { source: PlanSchedule; day: number; first: number; choice: string }

/** A speculative schedule is local to this view: no OpenUI binding, undo entry
 * or save until acceptance. A different live schedule invalidates it. */
export function useReleaseSeek(model: PlanModel, baseline: string) {
  const [goal, set] = useState<Goal | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const source = model.schedule;
  const running = useFormaHost()?.run?.status === "running";
  const enabled = !!source && !running && !model.readOnly && !model.issues && source.releaseDay > 1
    && source.tasks.some(t => !t.fixed && t.status === "todo" && t.days > 1);
  const active = enabled && goal && source === goal.source ? goal : null;
  const day = active?.day;
  const trial = active?.source;
  const cuts = useMemo(() => trial ? releaseCuts(trial) : [], [trial]);
  const best = cuts.reduce((limit, cut) => Math.max(limit, cut.max), 0);
  const options = useMemo(() => trial && day ? earlierOptions(trial, trial.releaseDay - day, cuts) : [], [trial, day, cuts]);
  const choice = options.find(o => o.id === active?.choice) ?? options[0];
  const preview = useMemo(() => trial ? previewCut(trial, choice) : null, [trial, choice]);
  const option = preview ? choice : undefined;
  const open = () => {
    if (!enabled || !source || model.draft) return;
    const gain = Math.max(1, dayDiff(baseline, source.release));
    const target = Math.max(1, source.releaseDay - gain);
    set({ source, day: target, first: target, choice: "" });
  };
  const cancel = () => {
    set(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const apply = () => {
    if (!option || !active) return;
    model.setDays(option.id, option.to);
    cancel();
  };
  const shown = option ? { ...model, schedule: preview, selected: option.id } : model;
  return { enabled, active, options, option, preview, best, shown, trigger, open, apply, cancel, set };
}

type Seek = ReturnType<typeof useReleaseSeek>;

export function SeekActions({ seek, fr }: { seek: Seek; fr: boolean }) {
  return <div className="fp-seek-actions">
    <button type="button" onClick={seek.cancel}>{fr ? "Annuler" : "Cancel"}</button>
    <button type="button" onClick={seek.apply} data-testid="seek-apply" disabled={!seek.option}>
      {fr ? "Appliquer" : "Apply"}
    </button>
  </div>;
}

export function SeekPanel({ seek, lang }: { seek: Seek; lang: PlanLang }) {
  const slider = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { slider.current?.focus({ preventScroll: true }); }, []);
  const { active, option, options, set, preview, best } = seek;
  if (!active) return null;
  const { source, day } = active;
  const fr = lang === "fr";
  const date = (d: string) => formatDay(d, lang, false);
  const target = isoForDay(source.start, day);
  const shifts = preview ? shiftedStarts(source, preview) : [];
  const feasible = best ? source.releaseDay - best : null;
  const minDay = feasible ? Math.max(1, feasible - 1) : 1;
  const label = fr ? "Date visée" : "Target date";
  const failure = fr ? "Impossible en raccourcissant une seule tâche à faire." : "Cannot reach this date by shortening just one unstarted task.";
  const unit = fr ? "j" : "d";
  const colon = fr ? " : " : ": ";
  const effects = shifts.map(m => m.name + colon + date(m.from) + " → " + date(m.to));
  return <div className="fp-seek">
    <label>
      <span>{label}{colon}<strong>{date(target)} {target.slice(0, 4)}</strong></span>
      <input ref={slider} type="range" min={Math.min(active.first, minDay)} max={source.releaseDay - 1} step={1} value={day}
        aria-label={label} aria-valuetext={date(target) + " " + target.slice(0, 4)} data-testid="seek-slider"
        onChange={event => set({ ...active, day: event.target.valueAsNumber })} />
    </label>
    {option ? <label className="fp-assume">
      <span>{fr ? "Si possible" : "If feasible"}</span>
      <AtelierSelect testId="seek-option" ariaLabel={fr ? "Tâche à raccourcir" : "Task to shorten"} align="start"
        className="flex-1" value={option.id}
        options={options.map(o => ({ value: o.id, label: `${o.name}${colon}${o.from} → ${o.to} ${unit}` }))}
        onChange={next => set({ ...active, choice: next })} />
    </label> : feasible && <button className="fp-alternate" type="button" onClick={() => {
      // This button disappears when the alternative is selected; keep the date operable by keyboard.
      slider.current?.focus({ preventScroll: true });
      set({ ...active, day: feasible });
    }}>
      {fr ? "Viser le " : "Try "}{date(isoForDay(source.start, feasible))}
    </button>}
    <div role="status" data-testid="seek-effects">
      {preview ? <>
        {fr ? "Fin" : "Finish"}{colon}{date(source.release)} → {date(preview.release)}.{" "}
        {!effects.length ? fr ? "Aucun autre début décalé." : "No other start dates change."
          : effects.length === 1 ? effects[0] : <details>
            <summary>{effects.length} {fr ? "débuts décalés" : "start dates change"}</summary>
            {effects.map((effect, index) => <p key={index}>{effect}</p>)}
          </details>}
      </> : failure}
    </div>
  </div>;
}
