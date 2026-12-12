import { Flag } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, dayDiff, parseIsoDay } from "@/plan/planDates";
import type { ContextLang, PlanImpactSnapshot } from "@/context/types";

export interface ImpactPlanTimelineProps {
  activePlan: PlanImpactSnapshot;
  referencePlan?: PlanImpactSnapshot;
  previewPlan?: PlanImpactSnapshot;
  stationaryMaxIso?: string;
  referenceRelease: string;
  highlightTaskId?: string;
  lang: ContextLang;
}

const FR_MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 44px center-to-center spacing ensures >= 26px clear gap between 2-digit 12px day labels even at 320px. */
const MIN_TICK_CENTER_PX = 44;

function shortMonth(month: number, lang: ContextLang): string {
  const list = lang === "fr" ? FR_MONTHS : EN_MONTHS;
  return list[month - 1] ?? "";
}

function axisMonthHeading(firstIso: string, lastIso: string, lang: ContextLang): string {
  const a = parseIsoDay(firstIso);
  const b = parseIsoDay(lastIso);
  if (!a) return "";
  const first = shortMonth(a.month, lang);
  if (!b || (a.month === b.month && a.year === b.year)) return first;
  return `${first}–${shortMonth(b.month, lang)}`;
}

export function ImpactPlanTimeline({
  activePlan,
  referencePlan,
  previewPlan,
  stationaryMaxIso,
  referenceRelease,
  highlightTaskId,
  lang,
}: ImpactPlanTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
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

  const bounds = useMemo(() => {
    const allDates: string[] = [activePlan.start, activePlan.release, referenceRelease];
    if (activePlan.targetDate) allDates.push(activePlan.targetDate);
    if (referencePlan) {
      allDates.push(referencePlan.start, referencePlan.release);
      if (referencePlan.targetDate) allDates.push(referencePlan.targetDate);
      for (const t of referencePlan.tasks) allDates.push(t.start, t.end);
    }
    if (previewPlan) {
      allDates.push(previewPlan.start, previewPlan.release);
      if (previewPlan.targetDate) allDates.push(previewPlan.targetDate);
      for (const t of previewPlan.tasks) allDates.push(t.start, t.end);
    }
    if (stationaryMaxIso) allDates.push(stationaryMaxIso);
    for (const t of activePlan.tasks) allDates.push(t.start, t.end);

    const valid = allDates.filter((iso) => parseIsoDay(iso) !== null);
    let minIso = valid[0] ?? activePlan.start;
    let maxIso = valid[0] ?? activePlan.release;
    for (const iso of valid) {
      if (dayDiff(minIso, iso) < 0) minIso = iso;
      if (dayDiff(maxIso, iso) > 0) maxIso = iso;
    }
    // Add 1 trailing column so the final release flag has breathing room.
    const paddedMax = addDays(maxIso, 1);
    const totalDays = Math.max(3, dayDiff(minIso, paddedMax) + 1);
    const days = Array.from({ length: totalDays }, (_, i) => addDays(minIso, i));
    return { minIso, maxIso: paddedMax, totalDays, days };
  }, [activePlan, previewPlan, referencePlan, referenceRelease, stationaryMaxIso]);

  const visibleTickIndices = useMemo(() => {
    const width = trackWidth > 0 ? trackWidth : 220;
    const pxPerDay = width / bounds.totalDays;
    const stride = Math.max(1, Math.ceil(MIN_TICK_CENTER_PX / Math.max(1, pxPerDay)));
    const indices: number[] = [];
    for (let i = 0; i < bounds.totalDays; i += stride) {
      indices.push(i);
    }
    return indices;
  }, [bounds.totalDays, trackWidth]);

  const monthHeading = axisMonthHeading(bounds.minIso, bounds.maxIso, lang);
  const nonFixed = activePlan.tasks.filter((t) => !t.fixed);
  const fixedTasks = activePlan.tasks.filter((t) => t.fixed);
  const milestoneRows = fixedTasks.length > 0
    ? [...nonFixed, ...fixedTasks]
    : [
        ...nonFixed,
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

  const releaseShifted = dayDiff(referenceRelease, activePlan.release) !== 0;

  function dayCenterStyle(iso: string): React.CSSProperties {
    const offset = Math.max(0, Math.min(bounds.totalDays - 1, dayDiff(bounds.minIso, iso)));
    const pct = ((offset + 0.5) / bounds.totalDays) * 100;
    return { left: `${pct}%`, transform: "translate3d(-50%, -50%, 0)" };
  }

  return (
    <div data-testid="impact-plan-timeline" className="fc-gantt">
      <div className="fc-gantt-head">
        <span className="fc-gantt-month">{monthHeading}</span>
        <div ref={trackRef} className="fc-gantt-axis" aria-hidden="true">
          {visibleTickIndices.map((idx) => {
            const iso = bounds.days[idx];
            if (!iso) return null;
            const parsed = parseIsoDay(iso);
            const leftPct = ((idx + 0.5) / bounds.totalDays) * 100;
            return (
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
          const delayMs = Math.min(45, idx * 20);

          if (isMilestone) {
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

                  {releaseShifted ? (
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

                  <span
                    data-testid="impact-release-flag"
                    className="fc-milestone-flag"
                    style={{
                      ...dayCenterStyle(activePlan.release),
                      transitionDelay: `${delayMs}ms`,
                    }}
                  >
                    <Flag size={11} strokeWidth={2.2} aria-hidden="true" />
                  </span>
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
