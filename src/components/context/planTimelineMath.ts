import { addDays, dayDiff, parseIsoDay } from "@/plan/planDates";
import type { ContextLang, PlanImpactSnapshot } from "@/context/types";

const FR_MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 44px center-to-center spacing ensures >= 26px clear gap between 2-digit 12px day labels even at 320px. */
const MIN_TICK_CENTER_PX = 44;

export interface TimelineBounds {
  minIso: string;
  maxIso: string;
  totalDays: number;
  days: string[];
}

export function axisMonthHeading(firstIso: string, lastIso: string, lang: ContextLang): string {
  const a = parseIsoDay(firstIso);
  const b = parseIsoDay(lastIso);
  if (!a) return "";
  const list = lang === "fr" ? FR_MONTHS : EN_MONTHS;
  const first = list[a.month - 1] ?? "";
  if (!b || (a.month === b.month && a.year === b.year)) return first;
  return `${first}–${list[b.month - 1] ?? ""}`;
}

export function computeTimelineBounds(
  activePlan: PlanImpactSnapshot,
  referenceRelease: string,
  referencePlan?: PlanImpactSnapshot,
  previewPlan?: PlanImpactSnapshot,
  stationaryMaxIso?: string,
): TimelineBounds {
  const allDates: string[] = [activePlan.start, activePlan.release, referenceRelease];
  if (activePlan.targetDate) allDates.push(activePlan.targetDate);
  for (const snap of [referencePlan, previewPlan]) {
    if (!snap) continue;
    allDates.push(snap.start, snap.release);
    if (snap.targetDate) allDates.push(snap.targetDate);
    for (const t of snap.tasks) allDates.push(t.start, t.end);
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
  const paddedMax = addDays(maxIso, 1);
  const totalDays = Math.max(3, dayDiff(minIso, paddedMax) + 1);
  return { minIso, maxIso: paddedMax, totalDays, days: Array.from({ length: totalDays }, (_, i) => addDays(minIso, i)) };
}

export function computeVisibleTickIndices(totalDays: number, trackWidth: number): number[] {
  const pxPerDay = (trackWidth > 0 ? trackWidth : 220) / totalDays;
  const stride = Math.max(1, Math.ceil(MIN_TICK_CENTER_PX / Math.max(Number.EPSILON, pxPerDay)));
  const out: number[] = [];
  for (let i = 0; i < totalDays; i += stride) out.push(i);
  return out;
}
