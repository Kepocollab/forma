import { Flag } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, dayDiff, parseIsoDay } from "@/plan/planDates";
import type { ContextLang, PlanImpactSnapshot } from "@/context/types";
import { axisMonthHeading, computeTimelineBounds, computeVisibleTickIndices } from "./planTimelineMath";

export interface GoalSeekConfig {
  earliestIso: string;
  latestIso: string;
  infeasibleMinIso: string;
  selectedIso: string;
  infeasible: boolean;
  onSelectIso: (iso: string) => void;
}

export interface ImpactPlanTimelineProps {
  activePlan: PlanImpactSnapshot;
  referencePlan?: PlanImpactSnapshot;
  previewPlan?: PlanImpactSnapshot;
  stationaryMaxIso?: string;
  referenceRelease: string;
  highlightTaskId?: string;
  lang: ContextLang;
  goalSeek?: GoalSeekConfig;
}

export function ImpactPlanTimeline({
  activePlan,
  referencePlan,
  previewPlan,
  stationaryMaxIso,
  referenceRelease,
  highlightTaskId,
  lang,
  goalSeek,
}: ImpactPlanTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const milestoneTrackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [trackWidth, setTrackWidth] = useState<number>(0);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = (): void => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setTrackWidth(next);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bounds = useMemo(
    () => computeTimelineBounds(activePlan, referenceRelease, referencePlan, previewPlan, stationaryMaxIso),
    [activePlan, previewPlan, referencePlan, referenceRelease, stationaryMaxIso],
  );
  const visibleTickIndices = useMemo(() => computeVisibleTickIndices(bounds.totalDays, trackWidth), [bounds.totalDays, trackWidth]);

  const monthHeading = axisMonthHeading(bounds.minIso, bounds.maxIso, lang);
  const nonFixed = activePlan.tasks.filter((t) => !t.fixed);
  const fixedTasks = activePlan.tasks.filter((t) => t.fixed);
  const releaseTaskId = fixedTasks.filter((task) => task.end === activePlan.release).at(-1)?.id ?? "__release__";
  const milestoneRows = releaseTaskId !== "__release__"
    ? [...nonFixed, ...fixedTasks]
    : [
        ...nonFixed,
        ...fixedTasks,
        {
          id: "__release__",
          name: lang === "fr" ? "Sortie" : "Release",
          start: activePlan.release,
          end: activePlan.release,
          startDay: dayDiff(bounds.minIso, activePlan.release) + 1,
          endDay: dayDiff(bounds.minIso, activePlan.release) + 1,
          days: 1,
          fixed: true,
          overlaps: {},
        },
      ];

  const displayedRelease = goalSeek ? goalSeek.selectedIso : activePlan.release;
  const releaseShifted = dayDiff(referenceRelease, displayedRelease) !== 0;

  function dayCenterStyle(iso: string): React.CSSProperties {
    const offset = Math.max(0, Math.min(bounds.totalDays - 1, dayDiff(bounds.minIso, iso)));
    const pct = ((offset + 0.5) / bounds.totalDays) * 100;
    return { left: `${pct}%`, transform: "translate3d(-50%, -50%, 0)" };
  }

  function isoFromClientX(clientX: number): string | null {
    if (!goalSeek || !milestoneTrackRef.current) return null;
    const rect = milestoneTrackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const rawOffset = Math.round(((clientX - rect.left) / rect.width) * bounds.totalDays - 0.5);
    const minOff = dayDiff(bounds.minIso, goalSeek.infeasibleMinIso);
    const maxOff = dayDiff(bounds.minIso, goalSeek.latestIso);
    const clamped = Math.max(minOff, Math.min(maxOff, rawOffset));
    return addDays(bounds.minIso, clamped);
  }

  function onFlagPointerDown(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (!goalSeek || (e.pointerType === "mouse" && e.button !== 0)) return;
    draggingRef.current = e.pointerId;
    setDragging(true);
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* progressive */ }
  }
  function onFlagPointerMove(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (draggingRef.current !== e.pointerId || !goalSeek) return;
    const nextIso = isoFromClientX(e.clientX);
    if (nextIso && nextIso !== goalSeek.selectedIso) goalSeek.onSelectIso(nextIso);
  }
  function onFlagPointerUp(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (draggingRef.current !== e.pointerId) return;
    draggingRef.current = null;
    setDragging(false);
  }
  function onFlagKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (!goalSeek) return;
    const minOff = dayDiff(bounds.minIso, goalSeek.infeasibleMinIso);
    const maxOff = dayDiff(bounds.minIso, goalSeek.latestIso);
    const curOff = dayDiff(bounds.minIso, goalSeek.selectedIso);
    let nextOff: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") nextOff = Math.max(minOff, curOff - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") nextOff = Math.min(maxOff, curOff + 1);
    else if (e.key === "Home") nextOff = minOff;
    else if (e.key === "End") nextOff = maxOff;
    if (nextOff === null) return;
    e.preventDefault();
    goalSeek.onSelectIso(addDays(bounds.minIso, nextOff));
  }

  return (
    <div data-testid="impact-plan-timeline" className="fc-gantt">
      <div className="fc-gantt-head">
        <span className="fc-gantt-month">{monthHeading}</span>
        <div ref={trackRef} className="fc-gantt-axis">
          {visibleTickIndices.map((idx) => {
            const iso = bounds.days[idx];
            if (!iso) return null;
            const parsed = parseIsoDay(iso);
            const leftPct = ((idx + 0.5) / bounds.totalDays) * 100;
            const seekable = Boolean(goalSeek && dayDiff(goalSeek.infeasibleMinIso, iso) >= 0 && dayDiff(iso, goalSeek.latestIso) >= 0);
            const isSelected = Boolean(goalSeek && goalSeek.selectedIso === iso);
            return seekable && goalSeek ? (
              <button
                key={iso}
                type="button"
                data-testid={`impact-axis-tick-${parsed?.day ?? idx}`}
                data-selected={isSelected ? "true" : "false"}
                onClick={() => goalSeek.onSelectIso(iso)}
                className="fc-gantt-tick fc-gantt-tick-btn tabular-nums"
                style={{ left: `${leftPct}%` }}
              >
                {parsed?.day ?? ""}
              </button>
            ) : (
              <span
                key={iso}
                data-testid={`impact-axis-tick-${parsed?.day ?? idx}`}
                className="fc-gantt-tick tabular-nums"
                style={{ left: `${leftPct}%` }}
              >
                {parsed?.day ?? ""}
              </span>
            );
          })}
        </div>
      </div>

      <div className="fc-gantt-rows">
        {milestoneRows.map((task, idx) => {
          const isMilestone = task.fixed;
          const isHighlighted = highlightTaskId === task.id;
          const delayMs = dragging ? 0 : Math.min(45, idx * 20);

          if (isMilestone) {
            const isRelease = task.id === releaseTaskId;
            const markerDate = isRelease ? displayedRelease : task.end;
            const minVal = goalSeek ? dayDiff(bounds.minIso, goalSeek.infeasibleMinIso) : 0;
            const maxVal = goalSeek ? dayDiff(bounds.minIso, goalSeek.latestIso) : 0;
            const curVal = goalSeek ? dayDiff(bounds.minIso, goalSeek.selectedIso) : 0;
            return (
              <div key={task.id} className="fc-gantt-row">
                <span className="fc-gantt-label">{task.name}</span>
                <div ref={isRelease ? milestoneTrackRef : undefined} className="fc-gantt-track">
                  {bounds.days.map((d, ti) => (
                    <span
                      key={d}
                      aria-hidden="true"
                      className="fc-gantt-gridline"
                      style={{ left: `${(ti / bounds.totalDays) * 100}%` }}
                    />
                  ))}

                  {isRelease && releaseShifted ? (
                    <span
                      data-testid="impact-ghost-goal"
                      aria-label={
                        lang === "fr"
                          ? `Date initiale ${referenceRelease}`
                          : `Original target ${referenceRelease}`
                      }
                      className="fc-ghost"
                      style={dayCenterStyle(referenceRelease)}
                    />
                  ) : null}

                  {isRelease && goalSeek ? (
                    <button
                      type="button"
                      role="slider"
                      data-testid="impact-release-flag"
                      data-draggable="true"
                      data-dragging={dragging ? "true" : "false"}
                      data-infeasible={goalSeek.infeasible ? "true" : "false"}
                      aria-label={lang === "fr" ? "Déplacer la date de sortie visée" : "Drag target release date"}
                      aria-valuemin={minVal}
                      aria-valuemax={maxVal}
                      aria-valuenow={curVal}
                      aria-valuetext={displayedRelease}
                      onPointerDown={onFlagPointerDown}
                      onPointerMove={onFlagPointerMove}
                      onPointerUp={onFlagPointerUp}
                      onPointerCancel={onFlagPointerUp}
                      onKeyDown={onFlagKeyDown}
                      className="fc-milestone-flag fc-milestone-draggable"
                      style={{ ...dayCenterStyle(displayedRelease), transitionDelay: `${delayMs}ms` }}
                    >
                      <Flag size={11} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  ) : (
                    <span
                      data-testid={isRelease ? "impact-release-flag" : `impact-milestone-${task.id}`}
                      aria-label={`${task.name} · ${markerDate}`}
                      className="fc-milestone-flag"
                      style={dayCenterStyle(markerDate)}
                    >
                      <Flag size={11} strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  )}
                </div>
              </div>
            );
          }

          const startOffset = Math.max(0, Math.min(bounds.totalDays - 1, dayDiff(bounds.minIso, task.start)));
          const spanDays = Math.max(1, dayDiff(task.start, task.end) + 1);
          const barStyle: React.CSSProperties = {
            left: `${(startOffset / bounds.totalDays) * 100}%`,
            width: `${Math.min(100 - (startOffset / bounds.totalDays) * 100, (spanDays / bounds.totalDays) * 100)}%`,
            transform: "translate3d(0, -50%, 0)",
            transitionDelay: `${delayMs}ms`,
          };

          return (
            <div key={task.id} className="fc-gantt-row">
              <span className="fc-gantt-label">{task.name}</span>
              <div className="fc-gantt-track">
                {bounds.days.map((d, ti) => (
                  <span
                    key={d}
                    aria-hidden="true"
                    className="fc-gantt-gridline"
                    style={{ left: `${(ti / bounds.totalDays) * 100}%` }}
                  />
                ))}
                <span
                  data-testid={`impact-bar-${task.id}`}
                  data-highlighted={isHighlighted}
                  className="fc-gantt-bar"
                  style={barStyle}
                >
                  <span className="fc-gantt-bar-days tabular-nums">
                    {task.days} {lang === "fr" ? "j" : "d"}
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
