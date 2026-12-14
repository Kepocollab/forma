import { ArrowUpRight, ChevronDown, GripVertical, MoveVertical } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { dayDiff, formatDay } from "@/plan/planDates";
import { shiftedStarts } from "@/plan/releaseSeek";
import { TrialContext } from "./TrialContext";
import type { PlanLang, PlanView, PlanSchedule, TaskStatus } from "@/plan/planTypes";
import { BlocksView } from "./BlocksView";
import { CalendarView } from "./CalendarView";
import { DiagramView } from "./DiagramView";
import { KanbanView } from "./KanbanView";
import { MindMapView } from "./MindMapView";
import { PlanFamilyOptions } from "./PlanFamilyOptions";
import { PlanFooter } from "./PlanFooter";
import type { PlanLabels } from "./planLabels";
import { SeekActions, SeekPanel, useReleaseSeek } from "./ReleaseSeek";
import { ViewMenu } from "./ViewMenu";
import type { PlanModel } from "./usePlanModel";

export interface StageProps {
  title: string;
  manual?: boolean;
  openTrial?: () => void;
  model: PlanModel;
  view: PlanView;
  setView: (view: PlanView) => void;
  labels: PlanLabels;
  lang: PlanLang;
  baseline: string;
  scale: number;
  width: number;
}

export interface ViewProps extends StageProps {
  mobile: boolean;
  ticket: string;
  setTicket: (id: string) => void;
}

const VIEW_SHORTCUTS: Readonly<Record<string, PlanView>> = {
  "1": "diagram", "2": "planning", "3": "blocks", "4": "kanban", "5": "calendar", "6": "mindmap",
};

const GESTURE_KEY = "forma-plan-gesture-seen";
const PROOF_MS = 2800;

/** Digits never steal focus from fields, editors or the goal-seek slider. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"));
}

/** Tab-scoped memory: returning experts keep an uncluttered stage (low floor, high ceiling). */
function gestureAlreadySeen(): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(GESTURE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberGesture(): void {
  try {
    window.sessionStorage.setItem(GESTURE_KEY, "1");
  } catch {
    /* Current tab only. */
  }
}

/**
 * The one-line gesture hint retires after the first real edit — a drag that commits or a
 * checkbox toggle — never mid-gesture, so the stage never shifts under the pointer.
 */
function useGestureHint(schedule: PlanSchedule | null, drafting: boolean): boolean {
  const [dismissed, setDismissed] = useState(gestureAlreadySeen);
  const snapshot = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!schedule || drafting) return;
    const next = new Map(schedule.tasks.map((task) => [task.id, `${task.days}:${task.status}`]));
    const before = snapshot.current;
    snapshot.current = next;
    if (!before || dismissed) return;
    for (const [id, value] of next) {
      if (!before.has(id) || before.get(id) === value) continue;
      setDismissed(true);
      rememberGesture();
      return;
    }
  }, [schedule, drafting, dismissed]);
  return dismissed;
}

/** Turns every duration/status edit into a plain-words consequence for ~2.8s (zero gulf of evaluation). */
function usePlanProof(schedule: PlanSchedule | null, labels: PlanLabels, lang: PlanLang, paused: boolean): string | null {
  const [proof, setProof] = useState<string | null>(null);
  const before = useRef<Map<string, { days: number; status: TaskStatus }>>(new Map());
  const timer = useRef(0);
  useEffect(() => {
    if (!schedule || paused) return;
    const previous = before.current;
    before.current = new Map(schedule.tasks.map((task) => [task.id, { days: task.days, status: task.status }]));
    if (!previous.size) return;
    const edited = schedule.tasks.find((task) => {
      const prior = previous.get(task.id);
      return !!prior && (prior.days !== task.days || prior.status !== task.status);
    });
    if (!edited) return;
    const done = schedule.tasks.filter((task) => task.status === "done").length;
    setProof(previous.get(edited.id)?.status === edited.status
      ? labels.evalDays(edited.name, edited.days, formatDay(schedule.release, lang, false))
      : labels.evalStatus(edited.name, edited.status, done, schedule.tasks.length));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setProof(null), PROOF_MS);
  }, [schedule, labels, lang, paused]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return proof;
}

function TrialHint({ schedule, lang }: { schedule: PlanSchedule; lang: PlanLang }) {
  const trial = useContext(TrialContext);
  if (!trial) return null;
  const fr = lang === "fr";
  const first = trial.baseline;
  const changed = first.tasks.some((t) => schedule.byId.get(t.id)?.days !== t.days);
  const moved = shiftedStarts(first, schedule)[0];
  const date = (d: string) => formatDay(d, lang, false);
  const launch = first.release === schedule.release
    ? (fr ? "Sortie inchangée" : "Launch unchanged")
    : (fr ? "Sortie : " : "Launch: ") + date(first.release) + " → " + date(schedule.release);
  return (
    <span className="fs-trial-hint">
      {changed
        ? <>{moved && <>{moved.name} {date(moved.from)} → {date(moved.to)} · </>}{launch}</>
        : <><MoveVertical size={15} aria-hidden="true" />{fr ? "Ajuste la date ou les blocs" : "Try a date or drag the blocks"}</>}
    </span>
  );
}

function useChangedFlag(value: string, quiet: boolean): number {
  const [stamp, setStamp] = useState(0);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    if (!quiet) setStamp((n) => n + 1);
  }, [value, quiet]);
  return stamp;
}

export function PlanStage(props: StageProps) {
  const { model, view, labels, lang, baseline, width } = props;
  const seek = useReleaseSeek(model, baseline);
  const schedule = seek.shown.schedule;
  const fr = lang === "fr";
  const mobile = width <= 520;
  const [ticket, setTicket] = useState("");
  const hintGone = useGestureHint(schedule, !!model.draft);
  const proof = usePlanProof(schedule, labels, lang, !!seek.active);
  useEffect(() => setTicket(""), [model.selected]);
  // 1–6 snap between the six perspectives on desktop; never while goal-seek or a trial is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (seek.active || props.openTrial || width <= 520 || isTypingTarget(event.target)) return;
      if (document.querySelector('[aria-modal="true"], [role="menu"]') || document.querySelectorAll(".fp-main").length > 1) return;
      const next = VIEW_SHORTCUTS[event.key];
      if (!next) return;
      event.preventDefault();
      props.setView(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props.setView, props.openTrial, seek.active, width]);
  const release = schedule ? formatDay(schedule.release, lang) : "";
  const gesture = model.draft !== null && !model.draft.committed;
  const dateStamp = useChangedFlag(release, gesture || !!seek.active);
  if (!schedule) {
    if (model.issues === 0) return null;
    return (
      <div className="fp-main">
        <p role="status" data-testid="plan-invalid-notice" className="fp-invalid">{labels.invalidPlan}</p>
      </div>
    );
  }
  const sink = schedule.byId.get(schedule.sinkId);
  const delta = baseline ? dayDiff(baseline, schedule.release) : 0;
  const viewProps: ViewProps = { ...props, model: seek.shown, mobile, ticket: seek.option?.id || ticket || model.selected, setTicket };
  const seekLabel = fr ? "Avancer la date de fin" : "Bring the finish date forward";
  const family = view === "planning" || view === "diagram" ? "diagram" : view;
  const canSeek = seek.enabled && !seek.active;
  const deltaTone = delta > 0 ? "late" : delta < 0 ? "early" : baseline ? "ontrack" : "target";
  const pillText = delta !== 0
    ? labels.deltaLong(delta)
    : baseline
      ? labels.onTrack
      : canSeek
        ? labels.targetDate
        : "";
  // Tesler: one plain-human verdict instead of a cryptic fragment.
  const verdict = !baseline
    ? labels.verdictComputed
    : delta === 0
      ? labels.verdictOnTarget
      : delta > 0
        ? labels.verdictLate(delta)
        : labels.verdictEarly(-delta);

  return (
    <div
      className="fp-main"
      onKeyDown={(event) => {
        if (event.key === "Escape" && seek.active) {
          event.preventDefault();
          event.stopPropagation();
          seek.cancel();
        }
      }}
    >
      <header className="fp-head">
        <div className="fp-hero">
          <span className="fp-label">
            {seek.active ? (fr ? "Aperçu" : "Preview") : props.openTrial ? (fr ? "Exemple · Sortie de l’appli" : "Example · App launch") : sink?.fixed ? labels.release : labels.finish}
          </span>
          <div className="fp-stat" aria-live={gesture ? "off" : "polite"} aria-atomic="true">
            <strong key={dateStamp} className={dateStamp > 0 ? "fp-date fp-date-in" : "fp-date"}>{release}</strong>
            {(pillText || canSeek) ? (
              <>
                <span aria-hidden="true" className="fp-stat-rule" />
                <span className="fp-delta-wrap">
                  <span className="fp-delta" data-tone={deltaTone} data-interactive={canSeek ? "true" : undefined}>
                    <span>{pillText || labels.targetDate}</span>
                    {canSeek ? (
                      <span aria-hidden="true"
                        className="border-l border-[var(--line-strong)] pl-1.5 text-[12px] font-medium leading-none opacity-70">
                        {fr ? "Modifier" : "Set"}
                      </span>
                    ) : null}
                    {canSeek ? <ChevronDown size={14} strokeWidth={2} aria-hidden="true" /> : null}
                  </span>
                  {canSeek ? (
                    <button
                      type="button"
                      ref={seek.trigger}
                      data-testid="seek-date"
                      className="fp-goal"
                      onClick={seek.open}
                      title={seekLabel}
                      aria-label={`${seekLabel} : ${release}`}
                    />
                  ) : null}
                </span>
              </>
            ) : null}
          </div>
          <p className="fp-verdict" data-tone={deltaTone} data-live={proof ? "true" : undefined} data-plan-verdict="true">
            {proof
              ? <span role="status" data-testid="plan-eval-proof">{proof}</span>
              : <span>{verdict}</span>}
          </p>
        </div>
        {seek.active ? <SeekActions seek={seek} fr={fr} /> : (
          <div className="fp-options">
            {props.openTrial ? (
              <>
                <TrialHint schedule={schedule} lang={lang} />
                <button type="button" className="fs-trial-action" onClick={props.openTrial} data-testid="open-trial">
                  {fr ? "Ouvrir le projet" : "Open project"}<ArrowUpRight size={16} aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <ViewMenu view={view} setView={props.setView} labels={labels} currentLabel />
                <PlanFamilyOptions family={family} {...viewProps} />
              </>
            )}
          </div>
        )}
      </header>
      {seek.active && <SeekPanel seek={seek} lang={lang} />}
      {model.issues > 0 ? <p role="status" data-testid="plan-invalid-notice" className="fp-invalid">{labels.invalidPlan}</p> : null}
      {model.readOnly ? null : (
        <p className="fp-gesture" data-view={view} data-gone={hintGone || !!seek.active ? "true" : "false"} aria-hidden={hintGone || !!seek.active || undefined}>
          <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>{labels.gestures[view]}</span>
        </p>
      )}
      <fieldset disabled={model.readOnly || !!seek.active} className="fp-body">
        {view === "diagram" || view === "planning" ? <DiagramView {...viewProps} /> : null}
        {view === "blocks" ? <BlocksView {...viewProps} /> : null}
        {view === "kanban" ? <KanbanView {...viewProps} /> : null}
        {view === "calendar" ? <CalendarView {...viewProps} /> : null}
        {view === "mindmap" ? <MindMapView {...viewProps} /> : null}
        <PlanFooter {...viewProps} />
      </fieldset>
    </div>
  );
}
