import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { ContextLang } from "@/context/types";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { readPlanFromCode } from "@/plan/planCode";
import { dayDiff, formatDay, formatDelta } from "@/plan/planDates";
import { schedulePlan } from "@/plan/planSchedule";
import type { PlanSchedule } from "@/plan/planTypes";

export interface CompareSplitCanvasProps {
  left: SavedWorkspace;
  right: SavedWorkspace;
  lang: ContextLang;
}

const PRESETS = [0, 50, 100] as const;

function TrackBarsLayer({
  schedule,
  minStart,
  totalDays,
  variant,
  lang,
}: {
  schedule: PlanSchedule;
  minStart: string;
  totalDays: number;
  variant: "before" | "after";
  lang: ContextLang;
}) {
  const isAfter = variant === "after";
  return (
    <div className="flex flex-col gap-1.5">
      {schedule.tasks.map((task) => {
        const offset = Math.max(0, dayDiff(minStart, task.start));
        const span = Math.max(1, dayDiff(task.start, task.end) + 1);
        const leftPct = (offset / totalDays) * 100;
        const widthPct = Math.min(100 - leftPct, (span / totalDays) * 100);
        const milestone = task.fixed;
        return (
          <div key={task.id} className="relative h-6 overflow-hidden rounded-[6px] bg-[var(--surface-alt)]">
            <span
              className={`absolute top-0.5 bottom-0.5 flex items-center justify-center whitespace-nowrap rounded-[5px] px-1.5 text-[12px] font-medium tabular-nums ${
                isAfter
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border border-[var(--line-strong)] bg-[var(--surface-hover)] text-[var(--fg)]"
              }`}
              style={
                milestone
                  ? { right: `${Math.max(1, 100 - Math.min(100, leftPct + Math.max(widthPct, 12)))}%` }
                  : { left: `${leftPct}%`, width: `${Math.max(widthPct, 8)}%` }
              }
            >
              {milestone ? formatDay(task.start, lang, true) : `${task.days}${lang === "fr" ? "j" : "d"}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Shared-scale Before/After split view for two compatible ProjectPlans.
 * labels and headers stay unclipped; only the aligned timeline tracks split under the
 * draggable divider (0 / 50 / 100% presets + Arrow/Home/End keyboard), zero mutation.
 */
export function CompareSplitCanvas({ left, right, lang }: CompareSplitCanvasProps) {
  const [split, setSplit] = useState(50);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id:number; left:number; width:number; start:number } | null>(null);

  const pair = useMemo(() => {
    const planA = readPlanFromCode(left.code, left.state);
    const planB = readPlanFromCode(right.code, right.state);
    if (!planA || !planB) return null;
    const schedA = schedulePlan(planA.start, planA.tasks);
    const schedB = schedulePlan(planB.start, planB.tasks);
    if (!schedA.ok || !schedB.ok) return null;
    // Each row needs the same meaning on both sides; do not align unrelated tasks by index.
    const before = schedA.schedule.tasks, after = schedB.schedule.tasks;
    if (before.length !== after.length || before.some((task,i) => task.id !== after[i]?.id ||
      task.name !== after[i]?.name)) return null;
    const minStart = dayDiff(schedA.schedule.start, schedB.schedule.start) >= 0 ? schedA.schedule.start : schedB.schedule.start;
    const maxEnd = dayDiff(schedA.schedule.release, schedB.schedule.release) <= 0 ? schedA.schedule.release : schedB.schedule.release;
    const totalDays = Math.max(3, dayDiff(minStart, maxEnd) + 2);
    const releaseDelta = dayDiff(schedA.schedule.release, schedB.schedule.release);
    return { before: schedA.schedule, after: schedB.schedule, minStart, totalDays, releaseDelta };
  }, [left.code, left.state, right.code, right.state]);

  if (!pair) return null;

  function updateFromClientX(clientX: number): void {
    const rect = drag.current;
    if (!rect) return;
    setSplit(Math.round(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))));
  }

  function onDividerDown(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (drag.current || e.button !== 0 || !e.isPrimary) return;
    const rect = trackAreaRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    drag.current = { id:e.pointerId, left:rect.left, width:rect.width, start:split };
  }
  function onDividerMove(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (drag.current?.id !== e.pointerId) return;
    updateFromClientX(e.clientX);
  }
  function onDividerUp(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
  }
  function onDividerKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (e.key === "Escape" && drag.current) {
      e.preventDefault(); e.stopPropagation();
      setSplit(drag.current.start);
      drag.current = null;
      return;
    }
    const step = e.shiftKey ? 10 : 5;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); setSplit((v) => Math.max(0, v - step)); }
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); setSplit((v) => Math.min(100, v + step)); }
    else if (e.key === "Home") { e.preventDefault(); setSplit(0); }
    else if (e.key === "End") { e.preventDefault(); setSplit(100); }
  }

  const beforeLabel = lang === "fr" ? "Avant" : "Before";
  const afterLabel = lang === "fr" ? "Après" : "After";
  const deltaText = pair.releaseDelta === 0
    ? (lang === "fr" ? "Même date" : "Same date")
    : formatDelta(pair.releaseDelta, lang);

  return (
    <section data-testid="compare-split-canvas" aria-label={lang === "fr" ? "Comparaison avant et après" : "Before and after comparison"} className="mx-4 mb-3 flex flex-col gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--surface-alt)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[var(--fg-muted)]">{beforeLabel} · <strong className="tabular-nums text-[var(--fg)]">{formatDay(pair.before.release, lang, true)}</strong></span>
          <span className="text-[var(--fg-muted)]">→</span>
          <span className="font-medium text-[var(--fg-muted)]">{afterLabel} · <strong className="tabular-nums text-[var(--fg)]">{formatDay(pair.after.release, lang, true)}</strong></span>
          <span data-testid="compare-split-delta" className="rounded-full bg-[var(--surface)] px-2 py-0.5 font-medium tabular-nums text-[var(--fg)]">
            {deltaText}
          </span>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label={lang === "fr" ? "Position du séparateur" : "Split position"}>
          {PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              data-testid={`compare-split-${pct}`}
              aria-pressed={split === pct}
              onClick={() => setSplit(pct)}
              className="forma-press forma-focus-glow inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-1"
            >
              <span
                className={`inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium tabular-nums transition-colors ${
                  split === pct ? "bg-[var(--accent)] text-[var(--accent-fg)]" : "bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                }`}
              >
                {pct}%
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[min(90px,31%)_minmax(0,1fr)] items-stretch gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-2.5 select-none">
        <div className="flex flex-col gap-1.5 pt-6">
          {pair.after.tasks.map((task) => (
            <span key={task.id} title={task.name} className="flex h-6 items-center truncate text-[12px] font-medium text-[var(--fg-muted)]">
              {task.name}
            </span>
          ))}
        </div>

        <div ref={trackAreaRef} className="relative flex flex-col pt-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 flex h-5 items-center justify-between text-[12px] font-medium text-[var(--fg-muted)]">
            <span>{beforeLabel}</span>
            <span>{afterLabel}</span>
          </div>
          <div className="relative">
            <div style={{ clipPath: `inset(0 0 0 ${split}%)` }} aria-label={afterLabel}>
              <TrackBarsLayer schedule={pair.after} minStart={pair.minStart} totalDays={pair.totalDays} variant="after" lang={lang} />
            </div>
            <div className="pointer-events-none absolute inset-0 bg-[var(--surface)]" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} aria-label={beforeLabel}>
              <TrackBarsLayer schedule={pair.before} minStart={pair.minStart} totalDays={pair.totalDays} variant="before" lang={lang} />
            </div>
          </div>

          <button
            type="button"
            role="slider"
            data-testid="compare-split-divider"
            aria-label={lang === "fr" ? "Séparateur avant et après" : "Before and after split divider"}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={split}
            aria-valuetext={`${beforeLabel} ${split}% · ${afterLabel} ${100 - split}%`}
            onPointerDown={onDividerDown}
            onPointerMove={onDividerMove}
            onPointerUp={onDividerUp}
            onPointerCancel={onDividerUp}
            onLostPointerCapture={onDividerUp}
            onKeyDown={onDividerKeyDown}
            className="forma-focus-glow absolute inset-y-0 z-10 w-11 -translate-x-1/2 cursor-ew-resize touch-none outline-none"
            style={{ left: `${split}%` }}
          >
            <span aria-hidden="true" className="mx-auto mt-5 block h-[calc(100%-20px)] w-[1.5px] bg-[var(--fg)] opacity-60" />
            <span aria-hidden="true" className="absolute left-1/2 top-0 flex h-5 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[12px] font-semibold text-[var(--fg)] shadow-[var(--shadow-thumb)]">
              ↔
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
