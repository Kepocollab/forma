import type { AmbiguityChoice, ContextLang, ImpactProposal, LocalSource, ParallelOverlapOption, ProvenanceEntry, SourceExcerpt, VerifiedFact } from "@/context/types";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { readPlanFromCode } from "@/plan/planCode";
import { dayDiff, formatDay, formatDelta } from "@/plan/planDates";
import { pascal } from "@/plan/planNames";
import { buildPlanProgram } from "@/plan/planProgram";
import { schedulePlan } from "@/plan/planSchedule";
import { formatOverlaps, type PlanSchedule, type PlanTaskSpec } from "@/plan/planTypes";
import { parseFollowUpMessage, parseProjectBrief, type ParsedBrief } from "./briefParser";
import {
  buildBriefFactsAndProvenance,
  buildImpactProvenance,
  clonePlanTasks,
  parallelOptionLabel,
  releaseStatusSummary,
  toPlanSnapshot,
} from "./planImpactHelpers";

export interface BriefPlanSurfaceResult {
  code: string;
  initialState: Record<string, unknown>;
  title: string;
  lang: ContextLang;
  schedule: PlanSchedule;
  targetDate?: string;
  briefQuote: string;
  facts: VerifiedFact[];
  provenance: ProvenanceEntry[];
  parsed: ParsedBrief;
}

export type PlanImpactProposal = ImpactProposal & { alreadyApplied?: boolean };

/** Builds a reactive OpenUI ProjectPlan surface + strict observed/calculated provenance from a brief. */
export function buildBriefPlanSurface(params: {
  briefText: string; prompt?: string; sourceId: string; sourceTitle: string; sourceVersion: number; excerptId: string; lang?: ContextLang;
}): BriefPlanSurfaceResult {
  const parsed = parseProjectBrief(params.briefText, params.prompt);
  const lang: ContextLang = params.lang ?? parsed.lang;
  const tasks: PlanTaskSpec[] = parsed.tasks.map((task) => ({
    ...task,
    after: [...task.after],
    ...(!task.fixed && task.after.length > 0 ? { overlaps: { ...(task.overlaps ?? {}) } } : {}),
  }));
  const scheduled = schedulePlan(parsed.start, tasks);
  if (!scheduled.ok) throw new Error(`Invalid brief schedule: ${scheduled.issues.map((i) => i.kind).join(", ")}`);

  const code = buildPlanProgram({ lang, title: parsed.title, start: parsed.start, tasks }, "planning");
  const check = validateOpenUiProgram(code);
  if (!check.ok) throw new Error(`Generated plan program invalid: ${check.errors.join("; ")}`);

  const initialState: Record<string, unknown> = { $view: "planning", $order: "" };
  for (const t of tasks) {
    const key = pascal(t.id);
    if (!t.fixed) initialState[`$d${key}`] = t.days;
    initialState[`$s${key}`] = t.status;
    if (!t.fixed && t.after.length > 0) initialState[`$o${key}`] = formatOverlaps(t.overlaps);
  }
  const { facts, provenance } = buildBriefFactsAndProvenance({
    parsed, schedule: scheduled.schedule, briefText: params.briefText,
    sourceId: params.sourceId, sourceTitle: params.sourceTitle, sourceVersion: params.sourceVersion, excerptId: params.excerptId, lang,
  });

  return {
    code, initialState, title: parsed.title, lang, schedule: scheduled.schedule, targetDate: parsed.targetDate,
    briefQuote: params.briefText.trim(), facts, provenance, parsed,
  };
}

/** Computes an isolated impact proposal on an existing ProjectPlan without mutating code or state. */
export function buildPlanImpactProposal(params: {
  workspaceId: string; requestId: string; baseRevision: number; currentCode: string; currentState: Record<string, unknown>;
  source: LocalSource; excerpt: SourceExcerpt; targetDate?: string; appliedFingerprints: readonly string[];
  overrideChoice?: { taskId?: string; daysDelta?: number; endDateIso?: string };
}): PlanImpactProposal | null {
  const plan = readPlanFromCode(params.currentCode, params.currentState);
  if (!plan) return null;
  const lang: ContextLang = plan.lang;
  const currentTasks = clonePlanTasks(plan.tasks);
  const beforeRes = schedulePlan(plan.start, currentTasks);
  if (!beforeRes.ok) return null;

  const alreadyApplied = !params.overrideChoice && params.appliedFingerprints.includes(params.source.fingerprint);
  const parsed = parseFollowUpMessage(params.excerpt.text, currentTasks, { startDate: plan.start, lang });
  const effectiveTarget = params.targetDate ?? (parsed.kind === "delay" ? parsed.targetDateHint : undefined);
  const planBefore = toPlanSnapshot(beforeRes.schedule, effectiveTarget);
  const authorLine = params.source.author ? `${params.source.author}${params.source.timestamp ? ` · ${params.source.timestamp}` : ""}` : undefined;
  const base = {
    id: `impact-${params.requestId}`, workspaceId: params.workspaceId, requestId: params.requestId, baseRevision: params.baseRevision,
    sourceVersions: { [params.source.id]: params.source.version }, sourceId: params.source.id, sourceFingerprint: params.source.fingerprint,
    excerptId: params.excerpt.id, lang, authorLine, messageText: params.excerpt.text, planBefore,
  };

  if (alreadyApplied) {
    return {
      ...base, kind: "plan", status: "applied", alreadyApplied: true, title: lang === "fr" ? "Déjà appliqué" : "Already applied",
      summary: lang === "fr" ? "Ce message a déjà été appliqué au planning." : "This update is already applied to the schedule.",
      highlightQuote: params.excerpt.text.trim(), explanation: "", planAfter: planBefore, stateChanges: {}, addedProvenance: [],
    };
  }

  let resolvedTaskId = params.overrideChoice?.taskId;
  let resolvedDelta = params.overrideChoice?.daysDelta;
  let highlightQuote = params.excerpt.text.trim();

  if (params.overrideChoice?.endDateIso) {
    const tid = resolvedTaskId ?? (parsed.kind === "contradiction" ? parsed.taskId : undefined) ?? currentTasks.find((t) => !t.fixed)?.id;
    const schedTask = tid ? beforeRes.schedule.byId.get(tid) : undefined;
    if (schedTask) {
      resolvedTaskId = schedTask.id;
      resolvedDelta = Math.max(1, dayDiff(schedTask.start, params.overrideChoice.endDateIso) + 1) - schedTask.days;
    }
  } else if (resolvedTaskId === undefined || resolvedDelta === undefined) {
    if (parsed.kind === "ambiguous") {
      const choices: AmbiguityChoice[] = parsed.candidateTasks.flatMap((t) =>
        parsed.candidateDeltas.map((d) => ({ id: `${t.id}:${d}`, label: `${t.name} (${formatDelta(d, lang)})`, taskId: t.id, daysDelta: d, sourceQuote: parsed.highlightQuote })),
      );
      return {
        ...base, kind: "ambiguous", status: "ready", title: lang === "fr" ? "Précision requise" : "Clarification needed",
        summary: parsed.reason, highlightQuote: parsed.highlightQuote, explanation: parsed.reason, choices, stateChanges: {}, addedProvenance: [],
      };
    }
    if (parsed.kind === "contradiction") {
      const choices: AmbiguityChoice[] = parsed.candidateDates.map((c, idx) => ({
        id: `date-${idx}-${c.iso}`, label: c.label, detail: c.quote, sourceQuote: c.quote, taskId: parsed.taskId, endDateIso: c.iso,
      }));
      return {
        ...base, kind: "contradiction", status: "ready", title: lang === "fr" ? "Dates contradictoires" : "Conflicting dates",
        summary: parsed.reason, highlightQuote: parsed.highlightQuote, explanation: parsed.reason, choices, stateChanges: {}, addedProvenance: [],
      };
    }
    if (parsed.kind !== "delay") return null;
    resolvedTaskId = parsed.taskId;
    resolvedDelta = parsed.deltaDays;
    highlightQuote = parsed.highlightQuote;
  }

  const targetCodeTask = plan.tasks.find((t) => t.id === resolvedTaskId);
  if (!targetCodeTask || resolvedDelta === undefined) return null;
  const nextTasks = clonePlanTasks(currentTasks);
  const nextTarget = nextTasks.find((t) => t.id === targetCodeTask.id);
  if (!nextTarget) return null;
  nextTarget.days = Math.max(1, Math.min(365, nextTarget.days + resolvedDelta));

  const follower = nextTasks.find((t) => !t.fixed && t.after.includes(nextTarget.id));
  let parallelOption: ParallelOverlapOption | undefined;
  if (follower) {
    const prevOv = follower.overlaps?.[nextTarget.id] ?? 0;
    const maxOverlapDays = Math.min(nextTarget.days, follower.days);
    const activeOv = Math.min(prevOv, maxOverlapDays);
    if (activeOv > 0) follower.overlaps = { ...(follower.overlaps ?? {}), [nextTarget.id]: activeOv };
    parallelOption = {
      taskId: follower.id, parentId: nextTarget.id, maxOverlapDays, overlapDays: activeOv,
      enabled: activeOv > 0, label: parallelOptionLabel(follower, nextTarget, lang), previousOverlapDays: prevOv,
    };
  }

  const afterRes = schedulePlan(plan.start, nextTasks);
  if (!afterRes.ok) return null;
  const planAfter = toPlanSnapshot(afterRes.schedule, effectiveTarget);
  const stateChanges: Record<string, unknown> = { [targetCodeTask.daysVar ?? `$d${pascal(targetCodeTask.id)}`]: nextTarget.days };
  if (plan.selectedVar) stateChanges[plan.selectedVar] = targetCodeTask.id;
  if (follower && parallelOption) {
    const followerCode = plan.tasks.find((t) => t.id === follower.id);
    stateChanges[followerCode?.overlapsVar ?? `$o${pascal(follower.id)}`] = formatOverlaps(follower.overlaps);
  }
  const addedProvenance = buildImpactProvenance({
    source: params.source, excerpt: params.excerpt, highlightQuote, targetTask: nextTarget,
    prevDays: targetCodeTask.days, nextDays: nextTarget.days, planAfter: afterRes.schedule, parallelOption, lang,
  });

  return {
    ...base, kind: "plan", status: "preview",
    title: `${nextTarget.name} ${formatDelta(resolvedDelta, lang)}`,
    summary: releaseStatusSummary(planAfter.release, effectiveTarget, lang),
    highlightQuote,
    explanation: `${formatDay(planBefore.release, lang, true)} → ${releaseStatusSummary(planAfter.release, effectiveTarget, lang)}`,
    targetTaskId: nextTarget.id, addedDays: resolvedDelta, planAfter, ...(parallelOption ? { parallelOption } : {}),
    stateChanges, addedProvenance,
  };
}

/** Purely recalculates a plan impact proposal when the user toggles or adjusts the parallel overlap option. */
export function recomputePlanProposalWithParallel(
  proposal: ImpactProposal,
  currentCode: string,
  currentState: Record<string, unknown>,
  enabled: boolean,
  overlapDays?: number,
): ImpactProposal {
  const opt = proposal.parallelOption;
  if (!opt || !proposal.targetTaskId || proposal.addedDays === undefined) return proposal;
  const plan = readPlanFromCode(currentCode, currentState);
  if (!plan) return proposal;

  const tasks = clonePlanTasks(plan.tasks);
  const target = tasks.find((t) => t.id === proposal.targetTaskId);
  const follower = tasks.find((t) => t.id === opt.taskId);
  if (!target || !follower) return proposal;
  target.days = Math.max(1, Math.min(365, target.days + proposal.addedDays));

  const maxOv = Math.min(target.days, follower.days);
  const nextOv = enabled ? Math.max(1, Math.min(maxOv, Math.round(overlapDays ?? maxOv))) : 0;
  const nextOverlaps: Record<string, number> = { ...(follower.overlaps ?? {}) };
  if (nextOv > 0) nextOverlaps[opt.parentId] = nextOv;
  else delete nextOverlaps[opt.parentId];
  follower.overlaps = nextOverlaps;

  const afterRes = schedulePlan(plan.start, tasks);
  if (!afterRes.ok) return proposal;
  const targetDate = proposal.planBefore?.targetDate;
  const planAfter = toPlanSnapshot(afterRes.schedule, targetDate);
  const nextParallel: ParallelOverlapOption = { ...opt, maxOverlapDays: maxOv, enabled: nextOv > 0, overlapDays: nextOv };

  const targetCode = plan.tasks.find((t) => t.id === target.id);
  const followerCode = plan.tasks.find((t) => t.id === follower.id);
  const stateChanges: Record<string, unknown> = {
    ...(plan.selectedVar ? { [plan.selectedVar]: target.id } : {}),
    [targetCode?.daysVar ?? `$d${pascal(target.id)}`]: target.days,
    [followerCode?.overlapsVar ?? `$o${pascal(follower.id)}`]: formatOverlaps(nextOverlaps),
  };
  const addedProvenance = buildImpactProvenance({
    docEntry: proposal.addedProvenance.find((p) => p.origin === "observed"),
    planAfter: afterRes.schedule, parallelOption: nextParallel, lang: proposal.lang,
  });
  const beforeRelease = proposal.planBefore?.release ?? planAfter.release;
  return {
    ...proposal, planAfter, parallelOption: nextParallel,
    summary: releaseStatusSummary(planAfter.release, targetDate, proposal.lang),
    explanation: `${formatDay(beforeRelease, proposal.lang, true)} → ${releaseStatusSummary(planAfter.release, targetDate, proposal.lang)}`,
    stateChanges, addedProvenance,
  };
}
