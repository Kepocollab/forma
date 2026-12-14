import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { CalendarArrowDown, CalendarPlus, Copy, RotateCcw, Scissors } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { EmptyStatePlate } from "@/components/studio/EmptyStatePlate";
import { parseIcsBusy } from "@/context/sources/icsReader";
import { decodeLocalText } from "@/context/sources/limits";
import { downloadTextFile } from "@/engine/exportSurface";
import { useFormaHost } from "@/openui/hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "@/openui/patchHighlight";
import { dayCalendar } from "./calendar";
import { clock, localToday, timeLabel } from "./clock";
import { DayComposer } from "./DayComposer";
import { DayConstraints } from "./DayConstraints";
import { DayFocusBar } from "./DayFocusBar";
import { DayTasks } from "./DayTasks";
import { DayWindow } from "./DayWindow";
import { latestStart } from "./latestStart";
import { busyText, dayProgress, readDay, tasksText, verdict } from "./program";
import { scheduleDay, trimOption, type DayTask } from "./schedule";
import { proposedTask, toggleDayCheck } from "./taskInput";

const DURATION_PRESETS = [
  { minutes: 15, label: "15m" },
  { minutes: 30, label: "30m" },
  { minutes: 60, label: "1h" },
] as const;

export const DayPlanner = defineComponent({
  name: "DayPlanner",
  description: 'Timed task list anchored to an ISO date. Only child of Surface. Bind lang, ISO date, start (HH:mm), optional deadline (HH:mm), tasks ("90 Edit|15 Send"), blocked periods ("16:00-16:30 Meeting"), allowSplits. Use "" for absent times, ? for an unknown duration, and suffix +1 on a clock explicitly on the next day only.',
  props: z.object({
    lang: reactive(z.string()), date: reactive(z.string()), start: reactive(z.string()),
    deadline: reactive(z.string()), tasks: reactive(z.string()), busy: reactive(z.string()),
    allowSplits: reactive(z.boolean()),
  }),
  component: ({ props, bindSource }) => {
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly || streaming);
    const lang = useStateField("dayLang", props.lang);
    const date = useStateField("dayDate", props.date);
    const start = useStateField("dayStart", props.start);
    const deadline = useStateField("dayDeadline", props.deadline);
    const tasks = useStateField("dayTasks", props.tasks);
    const busy = useStateField("dayBusy", props.busy);
    const split = useStateField("daySplit", props.allowSplits);
    const [drag, setDrag] = useState<number | null>(null);
    const startInput = useRef<HTMLInputElement>(null);
    const day = useMemo(() => readDay({
      $dayLang: lang.value, $dayDate: date.value, $dayStart: start.value, $dayDeadline: deadline.value,
      $dayTasks: tasks.value, $dayBusy: busy.value, $daySplit: split.value,
    }), [lang.value, date.value, start.value, deadline.value, tasks.value, busy.value, split.value]);
    const fr = day.lang === "fr";
    const result = useMemo(() => scheduleDay(day), [day]);
    const empty = !day.tasks.length;
    const progress = dayProgress(day);
    const previous = day.tasks.findIndex((task) => Boolean(task.previous) && !task.completedOn?.includes(day.date));
    const undo = previous >= 0 ? day.tasks[previous] : undefined;
    const trim = !readOnly && !undo ? trimOption(day, result) : null;
    const selected = trim ? day.tasks[trim.task] : undefined;
    const missingStart = start.value === "";
    const canSuggest = !readOnly && !undo && (missingStart || (result.ready && result.deadline !== null && result.finish < result.deadline));
    const option = useMemo(() => canSuggest ? latestStart(day) : null, [canSuggest, day]);
    const latest = option && option !== "impossible" && option.start !== day.start ? option : null;
    const title = option === "impossible" ? (fr ? "Aucun début possible" : "No start time fits")
      : result.ready && progress.count ? progress.summary : verdict(result, fr);
    const draftMinutes = proposedTask(day.draft ?? { label: "", minutes: 30 }).minutes;
    const nextTaskIdx = day.tasks.findIndex((task) => !task.completedOn?.includes(day.date));
    const nextTask = nextTaskIdx >= 0 ? day.tasks[nextTaskIdx] : undefined;
    const canMarkNextDone = !readOnly && Boolean(nextTask && day.date && nextTask.label.trim() && nextTask.minutes);
    function setTasks(next: DayTask[]) {
      if (!readOnly) tasks.setValue(tasksText(next, day.draft));
    }
    function markNextDone() {
      if (!canMarkNextDone || nextTaskIdx < 0 || !nextTask) return;
      setTasks(day.tasks.map((task, i) => (i === nextTaskIdx ? toggleDayCheck(task, day.date) : task)));
    }
    function applyPreset(minutes: number) {
      if (readOnly) return;
      const label = day.draft ? proposedTask(day.draft).label : "";
      tasks.setValue(tasksText(day.tasks, { label, minutes }));
    }
    function addStarter() {
      if (readOnly) return;
      setTasks([...day.tasks, { label: fr ? "Concentration" : "Focus block", minutes: 30 }]);
    }
    const icsInput = useRef<HTMLInputElement>(null);
    const [notice, setNotice] = useState("");
    useEffect(() => {
      if (!notice) return;
      const id = window.setTimeout(() => setNotice(""), 3200);
      return () => window.clearTimeout(id);
    }, [notice]);
    function importIcs(file: File) {
      const target = day.date || localToday();
      void file.arrayBuffer().then((buffer) => {
        if (readOnly) return;
        const slots = parseIcsBusy(decodeLocalText(new Uint8Array(buffer)), target);
        if (!slots.length) { setNotice(fr ? `Aucun créneau le ${target}.` : `No busy slot on ${target}.`); return; }
        const known = new Set(day.busy.map((span) => `${span.start}-${span.end}-${span.label}`));
        const added = slots.filter((slot) => !known.has(`${slot.start}-${slot.end}-${slot.label}`));
        if (!added.length) { setNotice(fr ? "Agenda déjà intégré." : "Calendar already imported."); return; }
        const room = Math.max(0, 24 - day.busy.length);
        if (!room) { setNotice(fr ? "24 créneaux maximum." : "24 busy slots maximum."); return; }
        const next = added.slice(0, room);
        busy.setValue(busyText([...day.busy, ...next]));
        setNotice(fr ? `${next.length} créneau${next.length > 1 ? "x" : ""} importé${next.length > 1 ? "s" : ""}`
          : `${next.length} busy slot${next.length > 1 ? "s" : ""} imported`);
      }).catch(() => setNotice(fr ? "Fichier .ics illisible." : "Unreadable .ics file."));
    }
    function copyStandUp() {
      const planned = result.ready
        ? result.slots.filter(({ task }) => !day.tasks[task]?.completedOn?.includes(day.date))
          .map(({ task, start, end }) => `${clock(start)}-${clock(end)} ${day.tasks[task]?.label ?? ""}`.trim()) : [];
      const text = [`${fr ? "Mon stand-up" : "My stand-up"} · ${day.date}`, ...planned,
        result.ready ? `${fr ? "Fin" : "Finish"} ${timeLabel(result.finish, fr)}` : ""].filter(Boolean).join("\n");
      const done = () => setNotice(fr ? "Stand-up copié" : "Stand-up copied");
      const fallback = () => {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        let copied = false;
        try { copied = document.execCommand("copy"); } finally { area.remove(); }
        if (copied) done();
        else setNotice(fr ? "Copie impossible" : "Copy failed");
      };
      if (!navigator.clipboard?.writeText) { fallback(); return; }
      void navigator.clipboard.writeText(text).then(done, fallback);
    }
    function download() {
      const file = dayCalendar(day, host?.workspaceId ?? "day");
      if (file) downloadTextFile(`forma-${day.date}.ics`, file, "text/calendar;charset=utf-8");
    }
    const details = option === "impossible"
      ? fr ? "Même en commençant à minuit, la fin dépasse la limite." : "Even a midnight start would miss the deadline."
      : result.ready && !empty && !progress.complete
      ? progress.count ? verdict(result, fr)
        : result.available === null ? ""
          : fr ? `${result.required} min prévues · ${result.available} min disponibles`
            : `${result.required} min planned · ${result.available} min available`
      : "";
    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} data-testid="forma-day-planner" data-empty={empty}
        data-compact={day.tasks.length > 0 && day.tasks.length <= 2}
        className={`forma-day forma-reveal ${patchClass(isPatched, pulseKey)}`} lang={day.lang}>
        <div className="dy-cockpit">
          <header className="dy-head">
            <div aria-live="polite" aria-atomic="true">
              <h2 className="dy-result">
                <span className="dy-title" key={drag === null ? title : "editing"}>{title}</span>
                {result.ready && !empty && !progress.complete && <span className="dy-end">{fr ? "Fin" : "Finish"} {timeLabel(result.finish, fr)}</span>}
              </h2>
              {(details || latest) && <p>
                {details}{details && latest ? " · " : ""}
                {latest && <span data-testid="day-latest-start">
                  {fr ? "Début au plus tard : " : "Latest start: "}{clock(latest.start)}
                  {missingStart && ` · ${fr ? "Fin" : "Finish"} ${timeLabel(latest.finish, fr)}`}
                </span>}
              </p>}
            </div>
            {missingStart && latest && <button type="button" className="dy-trim forma-press" data-testid="day-use-latest"
              onClick={() => {
                startInput.current?.focus();
                start.setValue(clock(latest.start));
              }}>
              {fr ? `Fixer le début à ${clock(latest.start)}` : `Set start to ${clock(latest.start)}`}
            </button>}
            {!readOnly && undo && <button type="button" className="dy-undo forma-press" data-testid="day-restore" onClick={() => {
              setTasks(day.tasks.map((t, i) => i === previous ? { ...t, minutes: t.previous ?? null, previous: undefined } : t));
            }}>
              <RotateCcw size={14} aria-hidden="true" />
              {fr ? `Rétablir ${undo.label} à ${undo.previous} min` : `Restore ${undo.label} to ${undo.previous} min`}
            </button>}
            {trim && selected && <button type="button" className="dy-trim forma-press" data-testid="day-trim" onClick={() => {
              setTasks(day.tasks.map((t, i) => i === trim.task ? { ...t, previous: t.minutes ?? undefined, minutes: trim.minutes } : t));
            }}>
              <Scissors size={15} aria-hidden="true" />
              {fr ? `Réduire ${selected.label} à ${trim.minutes} min` : `Trim ${selected.label} to ${trim.minutes} min`}
            </button>}
          </header>
          {!readOnly && day.tasks.length < 48 && (
            <div className="dy-compose-group">
              <DayComposer fr={fr} empty={empty} draft={day.draft}
                onDraft={(draft) => tasks.setValue(tasksText(day.tasks, draft))}
                onAdd={(task) => tasks.setValue(tasksText([...day.tasks, task]))} />
              <div className="dy-presets" role="group" aria-label={fr ? "Durées rapides" : "Quick durations"}>
                {DURATION_PRESETS.map((preset) => (
                  <button key={preset.minutes} type="button" className="dy-preset forma-press"
                    data-testid={`day-preset-${preset.label}`} aria-pressed={draftMinutes === preset.minutes}
                    onClick={() => applyPreset(preset.minutes)}>
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <fieldset disabled={readOnly} className="dy-cockpit-main">
            <DayConstraints day={day} readOnly={readOnly} onDate={date.setValue} onBusy={(next) => busy.setValue(busyText(next))}
              startRef={startInput} onStart={start.setValue} onDeadline={deadline.setValue} />
            {empty && result.ready && <DayWindow plan={result} fr={fr} onStart={start.setValue} onDeadline={deadline.setValue} />}
            {empty && (
              <EmptyStatePlate variant="day" testId="day-empty-plate"
                title={fr ? "Ta journée est encore ouverte" : "Your day is still open"}
                hint={fr ? "Ajoute une première tâche ou choisis un créneau pour voir l’heure de fin en direct." : "Add a first task or set your window to see your finish time live."}
                actionLabel={readOnly ? undefined : fr ? "Ajouter ma 1ʳᵉ tâche (30 min)" : "Add a 30 min focus block"}
                onAction={readOnly ? undefined : addStarter} />
            )}
            <DayTasks day={day} result={result} readOnly={readOnly} dragging={drag}
              onDrag={setDrag} onChange={setTasks} onSplit={split.setValue} />
          </fieldset>
          {result.ready && day.date && !empty && !progress.complete && <footer className="dy-foot">
            <DayFocusBar fr={fr} workspaceId={host?.workspaceId} nextTaskLabel={nextTask?.label}
              onMarkDone={canMarkNextDone ? markNextDone : undefined} />
            <div className="flex flex-wrap items-center gap-2">
              {!readOnly && <input ref={icsInput} type="file" accept=".ics,.ical,.vcs,text/calendar" multiple
                className="sr-only" tabIndex={-1} data-testid="day-import-ics-input"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) importIcs(file);
                  event.target.value = "";
                }} />}
              {!readOnly && <button type="button" className="dy-calendar forma-press" data-testid="day-import-ics"
                onClick={() => icsInput.current?.click()}>
                <CalendarPlus size={16} aria-hidden="true" />
                {fr ? "Importer .ics" : "Import .ics"}
              </button>}
              <button type="button" className="dy-calendar forma-press" data-testid="day-copy-standup" onClick={copyStandUp}>
                <Copy size={16} aria-hidden="true" />
                {fr ? "Copier mon stand-up" : "Copy stand-up"}
              </button>
              <button type="button" className="dy-calendar forma-press" data-testid="day-calendar" onClick={download}>
                <CalendarArrowDown size={16} aria-hidden="true" />
                {progress.count ? (fr ? "Exporter le reste (.ics)" : "Export remaining (.ics)")
                  : (fr ? "Exporter les tâches (.ics)" : "Export tasks (.ics)")}
              </button>
            </div>
            {notice && <span role="status" aria-live="polite" className="dy-eval" data-testid="day-ics-notice">{notice}</span>}
          </footer>}
        </div>
      </section>
    );
  },
});
