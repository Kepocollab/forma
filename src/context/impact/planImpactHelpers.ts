import type { ContextLang, LocalSource, ParallelOverlapOption, PlanImpactSnapshot, ProvenanceEntry, SourceExcerpt, VerifiedFact } from "@/context/types";
import { dayDiff, durationLabel, formatDay, formatDelta } from "@/plan/planDates";
import type { PlanSchedule, PlanTaskSpec } from "@/plan/planTypes";
import type { ParsedBrief } from "./briefParser";

export function toPlanSnapshot(schedule: PlanSchedule, targetDate?: string): PlanImpactSnapshot {
  return {
    start: schedule.start,
    release: schedule.release,
    ...(targetDate ? { targetDate } : {}),
    tasks: schedule.tasks.map((t) => ({
      id: t.id, name: t.name, start: t.start, end: t.end, startDay: t.startDay, endDay: t.endDay,
      days: t.days, fixed: t.fixed, overlaps: { ...(t.overlaps ?? {}) },
    })),
  };
}

export function clonePlanTasks(tasks: readonly PlanTaskSpec[]): PlanTaskSpec[] {
  return tasks.map((t) => ({ ...t, after: [...t.after], ...(t.overlaps ? { overlaps: { ...t.overlaps } } : {}) }));
}

export function parallelOptionLabel(follower: PlanTaskSpec, parent: PlanTaskSpec, lang: ContextLang): string {
  const f = follower.id.toLowerCase();
  const p = parent.id.toLowerCase();
  if ((f.includes("prepar") || f.includes("prep")) && p.includes("test")) {
    return lang === "fr" ? "Préparer le lancement pendant les tests" : "Run launch prep during testing";
  }
  return lang === "fr" ? `Chevaucher ${follower.name} pendant ${parent.name}` : `Overlap ${follower.name} during ${parent.name}`;
}

export function releaseStatusSummary(release: string, targetDate: string | undefined, lang: ContextLang): string {
  const dayText = formatDay(release, lang, true);
  if (!targetDate) return dayText;
  const diff = dayDiff(targetDate, release);
  if (diff <= 0) return lang === "fr" ? `${dayText} (À temps)` : `${dayText} (On time)`;
  return `${dayText} (${formatDelta(diff, lang)})`;
}

export function buildBriefFactsAndProvenance(params: {
  parsed: ParsedBrief; schedule: PlanSchedule; briefText: string; sourceId: string; sourceTitle: string; sourceVersion: number; excerptId: string; lang: ContextLang;
}): { facts: VerifiedFact[]; provenance: ProvenanceEntry[] } {
  const { parsed, schedule, briefText, sourceId, sourceTitle, sourceVersion, excerptId, lang } = params;
  const facts: VerifiedFact[] = [];
  const provenance: ProvenanceEntry[] = [];
  const inputFactIds: string[] = [];
  const calcInputs: Array<{ label: string; value: string; refId?: string }> = [];

  for (const t of schedule.tasks) {
    if (t.fixed) continue;
    const factId = `fact:task:${t.id}`;
    const quote = parsed.quotesByTaskId[t.id] ?? briefText.slice(0, 140);
    facts.push({ id: factId, key: `task:${t.id}:days`, label: t.name, rawValue: quote, normalizedValue: t.days, unit: "days", origin: "observed", excerptIds: [excerptId] });
    provenance.push({
      refId: `plan:task:${t.id}`, label: t.name, valueDisplay: durationLabel(t.days, lang), origin: "observed",
      sourceId, sourceTitle, sourceVersion, excerptId, quote,
    });
    inputFactIds.push(factId);
    calcInputs.push({ label: t.name, value: durationLabel(t.days, lang), refId: `plan:task:${t.id}` });
  }
  if (parsed.targetDate) {
    facts.push({ id: "fact:plan:target", key: "plan:target", label: lang === "fr" ? "Objectif" : "Target date", rawValue: parsed.targetQuote ?? parsed.targetDate, normalizedValue: parsed.targetDate, origin: "observed", excerptIds: [excerptId] });
    provenance.push({
      refId: "plan:target", label: lang === "fr" ? "Objectif" : "Target date", valueDisplay: formatDay(parsed.targetDate, lang, true),
      origin: "observed", sourceId, sourceTitle, sourceVersion, excerptId, quote: parsed.targetQuote,
    });
  }
  facts.push({
    id: "fact:plan:release", key: "plan:release", label: lang === "fr" ? "Date calculée" : "Computed release",
    rawValue: schedule.release, normalizedValue: schedule.release, origin: "calculated",
    excerptIds: [], formula: `${schedule.start} + ${schedule.releaseDay - 1}j`, inputFactIds,
  });
  provenance.push({
    refId: "plan:release", label: lang === "fr" ? "Date calculée" : "Computed release", valueDisplay: formatDay(schedule.release, lang, true),
    origin: "calculated", formula: `${schedule.start} + ${schedule.releaseDay - 1}j`, inputs: calcInputs,
  });
  return { facts, provenance };
}

export function buildImpactProvenance(params: {
  docEntry?: ProvenanceEntry; source?: LocalSource; excerpt?: SourceExcerpt; highlightQuote?: string;
  targetTask?: PlanTaskSpec; prevDays?: number; nextDays?: number; planAfter: PlanSchedule;
  parallelOption?: ParallelOverlapOption; lang: ContextLang;
}): ProvenanceEntry[] {
  const { planAfter, parallelOption, lang } = params;
  const entries: ProvenanceEntry[] = [];
  if (params.docEntry) {
    entries.push(params.docEntry);
  } else if (params.source && params.excerpt && params.targetTask && params.prevDays !== undefined && params.nextDays !== undefined) {
    const quote = params.highlightQuote ?? params.excerpt.text.trim();
    entries.push({
      refId: `plan:task:${params.targetTask.id}`, label: params.targetTask.name, valueDisplay: durationLabel(params.nextDays, lang),
      origin: "observed", sourceId: params.source.id, sourceTitle: params.source.title, sourceKind: params.source.kind,
      sourceVersion: params.source.version, excerptId: params.excerpt.id, quote,
      ...(params.source.author ? { authorLine: `${params.source.author}${params.source.timestamp ? ` · ${params.source.timestamp}` : ""}` } : {}),
      anchor: { kind: "text", start: 0, end: quote.length, quote },
      originalValue: durationLabel(params.prevDays, lang),
    });
  }

  const inputs: Array<{ label: string; value: string; refId?: string }> = planAfter.tasks
    .filter((t) => !t.fixed)
    .map((t) => ({ label: t.name, value: durationLabel(t.days, lang), refId: `plan:task:${t.id}` }));

  if (parallelOption?.enabled && parallelOption.overlapDays > 0) {
    const ovRef = `plan:overlap:${parallelOption.taskId}`;
    entries.push({
      refId: ovRef, label: parallelOption.label, valueDisplay: formatDelta(-parallelOption.overlapDays, lang),
      origin: "user", originalValue: formatDelta(-parallelOption.previousOverlapDays, lang) || "0",
    });
    inputs.push({ label: parallelOption.label, value: formatDelta(-parallelOption.overlapDays, lang), refId: ovRef });
  }

  entries.push({
    refId: "plan:release", label: lang === "fr" ? "Date calculée" : "Computed date", valueDisplay: formatDay(planAfter.release, lang, true),
    origin: "calculated",
    formula: parallelOption?.enabled && parallelOption.overlapDays > 0
      ? `${planAfter.start} + chemin critique − ${parallelOption.overlapDays} j`
      : `${planAfter.start} + chemin critique`,
    inputs,
  });
  return entries;
}
