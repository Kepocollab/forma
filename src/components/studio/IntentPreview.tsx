import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DayRuler } from "./DayRuler";
import type { IntentModel } from "./useIntent";
import { minutesLabel, useIntent } from "./useIntent";
import type { ContextLang } from "@/context/types";
import "@/styles/intent.css";

interface Bar { key: string; x: number; w: number; task: number }

const counts = {
  en: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }),
} as const;

/** rAF exponential damping (1 - e^-18dt): blocks glide to their new shape and settle at 0 % idle. */
function useDampedBars(target: readonly Bar[]): Bar[] {
  const [shown, setShown] = useState<Bar[]>(() => [...target]);
  const current = useRef<Bar[]>([...target]);
  const signature = target.map((bar) => `${bar.key}:${bar.x.toFixed(4)}:${bar.w.toFixed(4)}`).join("|");
  useEffect(() => {
    const reduce = typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof requestAnimationFrame !== "function") {
      current.current = [...target];
      setShown([...target]);
      return;
    }
    let frame = 0;
    let last = performance.now();
    const step = (time: number) => {
      const dt = Math.min(0.064, Math.max(0.001, (time - last) / 1000));
      last = time;
      const k = 1 - Math.exp(-dt * 18);
      let moving = false;
      const next = target.map((bar, index) => {
        const from = current.current[index] ?? bar;
        const x = from.x + (bar.x - from.x) * k;
        const w = from.w + (bar.w - from.w) * k;
        if (Math.abs(x - bar.x) > 0.0006 || Math.abs(w - bar.w) > 0.0006) moving = true;
        return { ...bar, x, w };
      });
      current.current = next;
      setShown(next);
      if (moving) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [signature]);
  const reduceNow = typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reduceNow ? [...target] : shown;
}

function TaskLane({ bars }: { bars: readonly Bar[] }) {
  const shown = useDampedBars(bars);
  return (
    <div className="intent-task-lane" aria-hidden="true">
      {shown.map((bar) => (
        <span key={bar.key} className="intent-task-block" style={{
          transform: `translate3d(${(bar.x * 100).toFixed(3)}%, 0, 0) scaleX(${Math.max(0.001, bar.w).toFixed(4)})`,
          opacity: Math.max(0.55, 1 - bar.task * 0.13),
        }} />
      ))}
    </div>
  );
}

interface Props {
  text: string;
  lang: ContextLang;
  now?: Date;
  fallback?: ReactNode;
}

/**
 * The right-hand object of the first-run home: the exact local schedule when the
 * sentence is a day request, the existing workshop mark otherwise, in one box.
 */
export function IntentPreview({ text, lang, now, fallback }: Props) {
  const { model, announcement } = useIntent(text, lang, now);
  const fr = lang === "fr";
  const fallbackRef = useRef<HTMLDivElement>(null);
  const [floor, setFloor] = useState(0);
  const last = useRef<IntentModel | null>(null);
  if (model.plan) last.current = model;
  const view = model.plan ? model : last.current;
  const active = Boolean(model.plan);
  const schedule = view?.schedule ?? null;

  useLayoutEffect(() => {
    const node = fallbackRef.current;
    if (!node) return;
    const measure = () => {
      const height = Math.round(node.getBoundingClientRect().height);
      if (height > 0) setFloor(height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const bounds = view?.chart
    ? { start: view.chart.start, end: view.chart.end }
    : schedule?.ready
      ? { start: schedule.start, end: Math.max(schedule.finish, schedule.start + 1) }
      : null;
  const bars: Bar[] = [];
  if (bounds && view) {
    const span = Math.max(1, bounds.end - bounds.start);
    for (const [task, entry] of view.tasks.entries()) {
      for (const [slot, range] of entry.slots.entries()) {
        const x = (range.start - bounds.start) / span;
        const w = (range.end - range.start) / span;
        if (w > 0 && x >= 0 && x < 1) bars.push({ key: `${task}-${slot}`, x, w: Math.min(w, 1 - x), task });
      }
    }
  }

  return (
    <div className="intent-stage" data-active={active}
      style={floor ? { minHeight: `${floor}px` } : undefined}>
      <div ref={fallbackRef} className="intent-stage-layer intent-stage-fallback" data-active={!active}
        aria-hidden={active ? true : undefined} inert={active ? true : undefined}>
        {fallback}
      </div>
      {view && (
        <section className="intent-stage-layer intent-preview" data-testid="intent-preview" data-active={active}
          data-tone={view.answer?.tone} aria-hidden={active ? undefined : true} inert={active ? undefined : true}
          aria-label={fr ? "Aperçu de ma journée" : "My day preview"}>
          <header className="intent-preview-head">
            <span className="intent-preview-kicker">{fr ? "Aperçu" : "Preview"}</span>
            <b>{fr ? "Ma journée" : "My day"}</b>
          </header>
          {view.answer && (
            <p className="intent-answer">
              <span>{view.answer.line}</span>
              {view.answer.detail && <span className="intent-answer-detail">{" · "}{view.answer.detail}</span>}
            </p>
          )}
          <div className="intent-ribbon">
            {view.chart ? <DayRuler chart={view.chart} /> : <span className="intent-ribbon-track" aria-hidden="true" />}
            {bars.length > 0 && <TaskLane bars={bars} />}
          </div>
          <ul className="intent-tasks">
            {view.tasks.slice(0, 4).map((task, index) => (
              <li key={`${index}-${task.label}`}>
                <span className="intent-task-name">{task.label}</span>
                <span className="intent-task-minutes" aria-label={task.minutes === null ? (fr ? "Durée inconnue" : "Duration unknown") : undefined}>
                  {task.minutes === null ? "—" : minutesLabel(task.minutes, lang)}
                </span>
              </li>
            ))}
            {view.tasks.length > 4 && (
              <li className="intent-task-more" aria-label={fr ? `${counts.fr.format(view.tasks.length - 4)} de plus` : `${counts.en.format(view.tasks.length - 4)} more`}>
                +{counts[lang].format(view.tasks.length - 4)}
              </li>
            )}
          </ul>
          {view.unitHint && (
            <p className="intent-hint">{fr ? "Ajoute une unité (min/h) pour le compter" : "Add a unit (min/h) to count it"}</p>
          )}
          <p className="intent-caption"><kbd aria-hidden="true">↵</kbd> {fr ? "Appuie sur Entrée pour l’ouvrir" : "Press Enter to open it"}</p>
        </section>
      )}
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>
  );
}
