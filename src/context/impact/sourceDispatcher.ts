import type { ContextLang, ImpactProposal, LocalSource, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import { readPlanFromCode } from "@/plan/planCode";
import { detectLang } from "@/plan/planPrompt";
import { foldKey, tokenize } from "@/plan/planTokens";
import { buildActivitySurface, parseActivitiesTable, parseActivitiesText, type ActivitySurfaceResult } from "./activityEngine";
import { parseProjectBrief, type FollowUpParseResult } from "./briefParser";
import { buildBriefPlanSurface, buildPlanImpactProposal, type BriefPlanSurfaceResult } from "./planImpact";
import { buildQuotesImpactProposal, buildQuotesSurface, parseQuotesTable, type QuotesSurfaceResult } from "./quotesEngine";

export type SourceDispatchResult =
  | { mode: "create"; domain: "brief"; actionLabel: string; lang: ContextLang; surface: BriefPlanSurfaceResult; inlineFollowUp?: FollowUpParseResult }
  | { mode: "create"; domain: "quotes"; actionLabel: string; lang: ContextLang; surface: QuotesSurfaceResult }
  | { mode: "create"; domain: "activity"; actionLabel: string; lang: ContextLang; surface: ActivitySurfaceResult }
  | { mode: "impact"; domain: "plan" | "quotes"; actionLabel: string; lang: ContextLang; proposal: ImpactProposal }
  | { mode: "generic"; domain: "generic"; actionLabel: string; lang: ContextLang; combinedText: string };

const ACTIVITY_HEADER_RE = /\b(activite|seance|minute|minutes|duree|duration|workout|session)\b/i;
const CURRENCY_RE = /(€|EUR|\$|USD|£|GBP)/i;

function isActivityCsv(headers: readonly string[], rows: readonly string[][], included: readonly number[]): boolean {
  const joinedHeaders = included.map((c) => foldKey(headers[c] ?? "")).join(" ");
  const sampleCells = rows.slice(0, 10).flatMap((r) => included.map((c) => r[c] ?? "")).join(" ");
  if (CURRENCY_RE.test(joinedHeaders) || CURRENCY_RE.test(sampleCells)) return false;
  return ACTIVITY_HEADER_RE.test(joinedHeaders) || /\b\d+\s*min\b/i.test(sampleCells);
}

function includedColsFor(source: LocalSource, excerpts: readonly SourceExcerpt[]): number[] {
  const fromExcerpts = excerpts.filter((e) => e.sourceId === source.id && e.selected).flatMap((e) => e.includedColumns ?? []);
  if (fromExcerpts.length > 0) return [...new Set(fromExcerpts)];
  return (source.csvHeaders ?? []).map((_, idx) => idx);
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
  const selectedExcerpts = params.excerpts.filter((e) => e.selected && readySources.some((s) => s.id === e.sourceId));
  const combinedText = selectedExcerpts.map((e) => e.text).join("\n\n");
  const combinedForLang = `${params.prompt ?? ""}\n${combinedText}`;
  const lang: ContextLang = /[àâçéèêëîïôùûüœ]|\b(activite|duree|termine|devis|livraison|fournisseur|lancement|preparer|seance)\b/i.test(combinedForLang)
    ? "fr"
    : detectLang(tokenize(combinedForLang));

  // 1. Existing workspace refinement path -> isolated ImpactProposal (never mutates current code/state)
  if (params.currentCode && params.currentCode.trim().length > 0) {
    const incomingExcerpt =
      (params.incomingSourceId ? selectedExcerpts.find((e) => e.sourceId === params.incomingSourceId) : undefined)
      ?? selectedExcerpts[selectedExcerpts.length - 1];
    const incomingSource = incomingExcerpt ? readySources.find((s) => s.id === incomingExcerpt.sourceId) : undefined;
    const baseRevision = params.contextRecord?.revision ?? 0;
    const appliedFingerprints = params.contextRecord?.appliedFingerprints ?? [];

    if (incomingSource && incomingExcerpt) {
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
        const csvSource = (params.contextRecord?.sources ?? readySources).find((s) => s.kind === "csv" && s.availability === "ready" && s.csvHeaders && s.csvRows);
        if (csvSource?.csvHeaders && csvSource.csvRows) {
          const cols = includedColsFor(csvSource, params.contextRecord?.excerpts ?? params.excerpts);
          const table = parseQuotesTable(csvSource.csvHeaders, csvSource.csvRows, cols, csvSource.id, csvSource.title, csvSource.version, lang);
          const proposal = buildQuotesImpactProposal({
            workspaceId: params.workspaceId,
            requestId: params.requestId,
            baseRevision,
            currentCode: params.currentCode,
            currentState: params.currentState ?? {},
            table,
            source: incomingSource,
            excerpt: incomingExcerpt,
            lang,
            appliedFingerprints,
          });
          if (proposal) {
            return {
              mode: "impact",
              domain: "quotes",
              actionLabel: lang === "fr" ? "Recalculer les devis" : "Recalculate quotes",
              lang,
              proposal,
            };
          }
        }
      }
    }
  }

  // 2. New workspace creation: inspect CSV sources first
  const csvSource = readySources.find((s) => s.kind === "csv" && s.csvHeaders && s.csvRows && selectedExcerpts.some((e) => e.sourceId === s.id));
  if (csvSource?.csvHeaders && csvSource.csvRows) {
    const cols = includedColsFor(csvSource, selectedExcerpts);
    if (isActivityCsv(csvSource.csvHeaders, csvSource.csvRows, cols)) {
      const activities = parseActivitiesTable(csvSource.csvHeaders, csvSource.csvRows, cols, csvSource.id, csvSource.title, csvSource.version);
      if (activities.length > 0) {
        const surface = buildActivitySurface({ activities, prompt: params.prompt, lang, sourceId: csvSource.id, sourceTitle: csvSource.title });
        return { mode: "create", domain: "activity", actionLabel: lang === "fr" ? "Suivre les séances" : "Track sessions", lang, surface };
      }
    }
    const table = parseQuotesTable(csvSource.csvHeaders, csvSource.csvRows, cols, csvSource.id, csvSource.title, csvSource.version, lang);
    if (table.offers.length > 0 && table.costColumns.length > 0) {
      const surface = buildQuotesSurface({ table, prompt: params.prompt, lang });
      return { mode: "create", domain: "quotes", actionLabel: lang === "fr" ? "Comparer les devis" : "Compare quotes", lang, surface };
    }
  }

  // 3. New workspace creation: text / markdown / PDF brief or activity list
  const primaryExcerpt = selectedExcerpts[0];
  const primarySource = primaryExcerpt ? readySources.find((s) => s.id === primaryExcerpt.sourceId) : undefined;
  if (combinedText.trim().length > 0 && primarySource && primaryExcerpt) {
    const parsedBrief = parseProjectBrief(combinedText, params.prompt);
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
