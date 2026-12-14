import type { ContextLang, ImpactProposal, LocalSource, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import { serializeCsvColumns } from "@/context/sources/csvReader";
import { parseIcsBusy } from "@/context/sources/icsReader";
import { localToday } from "@/day/clock";
import { buildEmptyDay, busyText, dayProgramFor, readDay } from "@/day/program";
import type { DayPlan } from "@/day/schedule";
import { readPlanFromCode } from "@/plan/planCode";
import { detectLang } from "@/plan/planPrompt";
import { tokenize } from "@/plan/planTokens";
import { buildActivitySurface, parseActivitiesTable, parseActivitiesText, type ActivitySurfaceResult } from "./activityEngine";
import { parseProjectBrief, type FollowUpParseResult } from "./briefParser";
import { activityCsvColumns, hasMeasuredAmounts, includedColsFor, quoteCsvColumns } from "./csvMeaning";
import { dispatchLedger, dispatchTextTools, type UtilityResult } from "./utilityDispatch";
import { readQuotes } from "./quoteModel";
import { utilityChange } from "./utilityChanges";
import { buildLivingCsvDiffProposal } from "./livingCsvDiff";
import { buildBriefPlanSurface, buildPlanImpactProposal, type BriefPlanSurfaceResult } from "./planImpact";
import { buildQuotesImpactProposal, buildQuotesSurface, parseQuotesTable } from "./quotesEngine";

export type SourceDispatchResult =
  | { mode: "create"; domain: "brief"; actionLabel: string; lang: ContextLang; surface: BriefPlanSurfaceResult; inlineFollowUp?: FollowUpParseResult }
  | UtilityResult
  | { mode: "create"; domain: "activity"; actionLabel: string; lang: ContextLang; surface: ActivitySurfaceResult }
  | { mode: "impact"; domain: "plan" | "quotes" | "activity" | "utility"; actionLabel: string; lang: ContextLang; proposal: ImpactProposal }
  | { mode: "generic"; domain: "generic"; actionLabel: string; lang: ContextLang; combinedText: string };

/**
 * A dropped `.ics` calendar becomes real blocked time: a new DayPlanner on creation,
 * or an isolated busy-slot proposal on an open planner (tasks are never erased).
 */
function dispatchIcsDay(
  params: { workspaceId: string; requestId: string; currentCode?: string; currentState?: Record<string, unknown>; contextRecord?: WorkspaceContextRecord },
  source: LocalSource,
  excerpt: SourceExcerpt,
  lang: ContextLang,
): SourceDispatchResult {
  const fr = lang === "fr";
  const known = params.contextRecord?.targetDate;
  const targetDate = known && /^\d{4}-\d{2}-\d{2}$/.test(known) ? known : localToday();
  const slots = parseIcsBusy(source.rawText ?? "", targetDate);
  const count = slots.length;
  if (!count) {
    return {
      mode: "attention", domain: "sources", lang,
      actionLabel: fr ? `Aucun créneau occupé le ${targetDate} dans ce fichier.`
        : `No busy slot on ${targetDate} in this file.`,
    };
  }
  const plural = count > 1 ? "s" : "";
  if (params.currentCode?.includes("DayPlanner(") && params.currentState) {
    const day = readDay(params.currentState);
    const existing = day.busy.flatMap((span) => span.start !== null && span.end !== null && span.end > span.start
      ? [{ label: span.label, start: span.start, end: span.end }] : []);
    const proposal: ImpactProposal = {
      id: `impact-${params.requestId}`, workspaceId: params.workspaceId, requestId: params.requestId,
      baseRevision: params.contextRecord?.revision ?? 0, sourceVersions: { [source.id]: source.version },
      sourceId: source.id, sourceFingerprint: source.fingerprint, excerptId: excerpt.id,
      kind: "utility", lang: day.lang, status: "preview",
      title: fr ? `${count} créneau${count > 1 ? "x" : ""} importé${plural}` : `${count} busy slot${plural} imported`,
      summary: fr ? `Journée du ${targetDate}` : `Day of ${targetDate}`,
      messageText: "", highlightQuote: "", explanation: "",
      stateChanges: { $dayBusy: busyText([...existing, ...slots].slice(0, 24)) }, addedProvenance: [],
    };
    return { mode: "impact", domain: "utility", actionLabel: proposal.title, lang: proposal.lang, proposal };
  }
  const day: DayPlan = { ...readDay(buildEmptyDay(lang).initialState), date: targetDate, busy: slots.map((slot) => ({ ...slot })) };
  const program = dayProgramFor(day);
  return {
    mode: "create", domain: "day", lang,
    actionLabel: fr ? "Voir ma journée" : "Open my day",
    surface: {
      ...program,
      title: fr ? `Agenda · ${count} créneau${count > 1 ? "x" : ""}` : `Calendar · ${count} busy slot${plural}`,
      facts: [], provenance: [],
    },
  };
}

/**
 * Unified dispatcher: routes selected sources + prompt to either an isolated impact proposal
 * on an existing workspace or a domain-matched reactive OpenUI surface (brief, quotes, activity, generic).
 */
export function analyzeSourcesForWorkspace(params: {
  workspaceId: string;
  requestId: string;
  prompt?: string;
  sources: LocalSource[];
  excerpts: SourceExcerpt[];
  currentCode?: string;
  currentState?: Record<string, unknown>;
  contextRecord?: WorkspaceContextRecord;
  incomingSourceId?: string;
  overrideChoice?: { taskId?: string; daysDelta?: number; endDateIso?: string };
}): SourceDispatchResult {
  const readySources = params.sources.filter((s) => s.availability === "ready");
  const byId = new Map(readySources.map(source => [source.id, source]));
  const selectedExcerpts = params.excerpts.filter(e => e.selected && byId.has(e.sourceId));
  const combinedText = selectedExcerpts.map(e => {
    const source = byId.get(e.sourceId);
    if (source?.kind !== "csv") return e.text;
    // A cached preview may still contain a column the user has just unchecked.
    return serializeCsvColumns(source.csvHeaders ?? [], source.csvRows ?? [], Array.isArray(e.includedColumns) ? e.includedColumns : []);
  }).filter(Boolean).join("\n\n");
  const combinedForLang = `${params.prompt ?? ""}\n${combinedText}`;
  const lang: ContextLang = /[àâçéèêëîïôùûüœ]|\b(activite|duree|termine|devis|livraison|fournisseur|lancement|preparer|seance)\b/i.test(combinedForLang)
    ? "fr"
    : detectLang(tokenize(combinedForLang));

  const calendar = readySources.find((source) => source.mimeType === "text/calendar" &&
    selectedExcerpts.length > 0 && selectedExcerpts.every((excerpt) => excerpt.sourceId === source.id));
  const calendarExcerpt = calendar ? selectedExcerpts.find((excerpt) => excerpt.sourceId === calendar.id) : undefined;
  if (calendar && calendarExcerpt) return dispatchIcsDay(params, calendar, calendarExcerpt, lang);

  const physicalAmounts = readySources.some(s => (!params.incomingSourceId || s.id === params.incomingSourceId)
    && hasMeasuredAmounts(s, selectedExcerpts));
  const ledger = physicalAmounts ? null : dispatchLedger(params, lang, params.contextRecord?.revision ?? 0);
  if (ledger) return ledger;

  // 1. Existing workspace refinement path -> isolated ImpactProposal (never mutates current code/state)
  if (params.currentCode && params.currentCode.trim().length > 0) {
    const incomingExcerpt =
      (params.incomingSourceId ? selectedExcerpts.find((e) => e.sourceId === params.incomingSourceId) : undefined)
      ?? (!params.incomingSourceId ? selectedExcerpts[selectedExcerpts.length - 1] : undefined);
    const incomingSource = incomingExcerpt ? readySources.find((s) => s.id === incomingExcerpt.sourceId) : undefined;
    const baseRevision = params.contextRecord?.revision ?? 0;
    const appliedFingerprints = params.contextRecord?.appliedFingerprints ?? [];

    if (incomingSource && incomingExcerpt) {
      const update = utilityChange({ workspaceId: params.workspaceId, requestId: params.requestId, baseRevision,
        code: params.currentCode, state: params.currentState ?? {}, source: incomingSource, excerpt: incomingExcerpt, lang });
      if (update) return { mode: "impact", domain: "utility", actionLabel: update.title, lang: update.lang, proposal: update };
      if (readPlanFromCode(params.currentCode, params.currentState ?? {})) {
        const proposal = buildPlanImpactProposal({
          workspaceId: params.workspaceId,
          requestId: params.requestId,
          baseRevision,
          currentCode: params.currentCode,
          currentState: params.currentState ?? {},
          source: incomingSource,
          excerpt: incomingExcerpt,
          targetDate: params.contextRecord?.targetDate,
          appliedFingerprints,
          overrideChoice: params.overrideChoice,
        });
        if (proposal) {
          return {
            mode: "impact",
            domain: "plan",
            actionLabel: lang === "fr" ? "Simuler l’impact" : "Preview impact",
            lang: proposal.lang,
            proposal,
          };
        }
      }

      if (params.currentCode.includes("@QuoteWinner") || params.currentCode.includes("$q0_0")) {
        const current = readQuotes(params.currentCode, params.currentState);
        const csv = (params.contextRecord?.sources ?? readySources).find((s) => s.kind === "csv" && s.availability === "ready" && s.csvHeaders && s.csvRows && s.id !== incomingSource.id);
        const cols = csv ? quoteCsvColumns(csv, includedColsFor(csv, params.contextRecord?.excerpts ?? params.excerpts)) : [];
        const table = current?.table ?? (csv?.csvHeaders && csv.csvRows && cols.length ? parseQuotesTable(csv.csvHeaders, csv.csvRows, cols, csv.id, csv.title, csv.version, lang) : null);
        const quoteLang = current?.book.lang ?? lang;
        if (table) {
          const base = {
            workspaceId: params.workspaceId, requestId: params.requestId, baseRevision, currentCode: params.currentCode,
            currentState: params.currentState ?? {}, excerpt: incomingExcerpt, lang: quoteLang, appliedFingerprints,
          };
          const nextCols = quoteCsvColumns(incomingSource, includedColsFor(incomingSource, selectedExcerpts), params.prompt);
          const proposal = incomingSource.kind === "csv" ? nextCols.length ? buildLivingCsvDiffProposal({
            ...base, domain: "quotes", previousCsv: csv, previousCols: cols, incomingCsv: incomingSource, incomingCols: nextCols,
          }) : null : buildQuotesImpactProposal({ ...base, table, source: incomingSource });
          if (proposal) return { mode: "impact", domain: "quotes", actionLabel: quoteLang === "fr" ? "Recalculer les devis" : "Recalculate quotes", lang: quoteLang, proposal };
        }
      }

      if (params.currentCode.includes("@SumMinutes") && incomingSource.kind === "csv" && incomingSource.csvHeaders && incomingSource.csvRows) {
        const prevCsv = (params.contextRecord?.sources ?? readySources).find((s) => s.kind === "csv" && s.availability === "ready" && s.csvHeaders && s.csvRows && s.id !== incomingSource.id);
        const prevCols = prevCsv ? activityCsvColumns(prevCsv, includedColsFor(prevCsv, params.contextRecord?.excerpts ?? params.excerpts)) : [];
        const nextCols = activityCsvColumns(incomingSource, includedColsFor(incomingSource, selectedExcerpts), params.prompt);
        const diffProposal = nextCols.length ? buildLivingCsvDiffProposal({
          workspaceId: params.workspaceId, requestId: params.requestId, baseRevision, currentCode: params.currentCode,
          domain: "activity", currentState: params.currentState ?? {}, previousCsv: prevCols.length ? prevCsv : undefined,
          previousCols: prevCols, incomingCsv: incomingSource, incomingCols: nextCols,
          excerpt: incomingExcerpt, lang, appliedFingerprints,
        }) : null;
        if (diffProposal) {
          return { mode: "impact", domain: "activity", actionLabel: lang === "fr" ? "Voir les changements" : "Preview changes", lang, proposal: diffProposal };
        }
      }
    }
  }

  if (params.currentCode?.trim()) return { mode: "generic", domain: "generic", actionLabel: "", lang, combinedText };
  // 2. New workspace creation: inspect CSV sources first
  const csvSelections = readySources.filter(s => s.kind === "csv" && selectedExcerpts.some(e => e.sourceId === s.id));
  const csvSource = csvSelections.length === 1 && selectedExcerpts.every(e => e.sourceId === csvSelections[0]?.id) ? csvSelections[0] : undefined;
  if (csvSource?.csvHeaders && csvSource.csvRows) {
    const cols = includedColsFor(csvSource, selectedExcerpts);
    const activityCols = activityCsvColumns(csvSource, cols, params.prompt);
    const quoteCols = quoteCsvColumns(csvSource, cols, params.prompt);
    if (activityCols.length && !quoteCols.length) {
      const activities = parseActivitiesTable(csvSource.csvHeaders, csvSource.csvRows, activityCols, csvSource.id, csvSource.title, csvSource.version);
      if (activities.length > 0) {
        const surface = buildActivitySurface({ activities, prompt: params.prompt, lang, sourceId: csvSource.id, sourceTitle: csvSource.title });
        return { mode: "create", domain: "activity", actionLabel: lang === "fr" ? "Suivre les séances" : "Track sessions", lang, surface };
      }
    }
    const table = quoteCols.length && !activityCols.length
      ? parseQuotesTable(csvSource.csvHeaders, csvSource.csvRows, quoteCols, csvSource.id, csvSource.title, csvSource.version, lang) : null;
    if (table && table.offers.length > 0 && table.offers.length <= 100 && table.costColumns.length > 0 && table.costColumns.length <= 30) {
      const excerptId = selectedExcerpts.find((e) => e.sourceId === csvSource.id)?.id;
      for (const offer of table.offers) offer.excerptId = excerptId;
      const surface = buildQuotesSurface({ table, prompt: params.prompt, lang });
      return { mode: "create", domain: "quotes", actionLabel: lang === "fr" ? "Comparer les devis" : "Compare quotes", lang, surface };
    }
  }

  // 3. New workspace creation: text / markdown / PDF brief or activity list
  const primaryExcerpt = selectedExcerpts[0];
  const primarySource = primaryExcerpt ? readySources.find((s) => s.id === primaryExcerpt.sourceId) : undefined;
  if (!csvSelections.length && (!params.sources.length || selectedExcerpts.length)) {
    const tool = dispatchTextTools(readySources, selectedExcerpts, params.prompt ?? "", combinedText, lang);
    if (tool) return tool;
  }
  if (combinedText.trim().length > 0 && primarySource && primaryExcerpt && !csvSelections.length) {
    const parsedBrief = parseProjectBrief(combinedText, params.prompt);
    if (parsedBrief.issues.length) return {
      mode: "attention", domain: "sources", lang, actionLabel: lang === "fr"
        ? "Durée à préciser. Indique une étape par ligne et un nombre entier de jours, de 1 à 365."
        : "Check the durations. Use one named step per line, lasting 1 to 365 whole days.",
    };
    if (parsedBrief.tasks.some((t) => !t.fixed)) {
      const surface = buildBriefPlanSurface({
        briefText: combinedText,
        prompt: params.prompt,
        sourceId: primarySource.id,
        sourceTitle: primarySource.title,
        sourceVersion: primarySource.version,
        excerptId: primaryExcerpt.id,
        lang: parsedBrief.lang,
      });
      return {
        mode: "create",
        domain: "brief",
        actionLabel: parsedBrief.lang === "fr" ? "Créer le planning" : "Build schedule",
        lang: parsedBrief.lang,
        surface,
        ...(parsedBrief.inlineFollowUp ? { inlineFollowUp: parsedBrief.inlineFollowUp } : {}),
      };
    }

    const textActivities = parseActivitiesText(combinedText);
    if (textActivities.length >= 2) {
      const surface = buildActivitySurface({ activities: textActivities, prompt: params.prompt, lang, sourceId: primarySource.id, sourceTitle: primarySource.title });
      return { mode: "create", domain: "activity", actionLabel: lang === "fr" ? "Suivre les séances" : "Track sessions", lang, surface };
    }
  }

  return {
    mode: "generic",
    domain: "generic",
    actionLabel: lang === "fr" ? "Générer la surface" : "Generate surface",
    lang,
    combinedText,
  };
}
