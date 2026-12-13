import type { ContextLang, ImpactProposal, LocalSource, SourceExcerpt } from "@/context/types";
import { formatCentsValue } from "@/openui/contextFunctions";
import { foldKey } from "@/plan/planTokens";
import { buildActivitySurface, parseActivitiesTable } from "./activityEngine";
import { activityIdentity, reconcileActivityRefresh } from "./activityRefresh";
import { buildQuotesSurface, parseQuotesTable } from "./quotesEngine";
import { rankQuotes, readQuotes } from "./quoteModel";
import { initialLimits } from "./quoteLimits";

function diffSummary(added: number, changed: number, removed: number, lang: ContextLang): string {
  const parts: string[] = [];
  if (added > 0) parts.push(lang === "fr" ? `+${added} ajouté${added > 1 ? "s" : ""}` : `+${added} added`);
  if (changed > 0) parts.push(lang === "fr" ? `${changed} modifié${changed > 1 ? "s" : ""}` : `${changed} updated`);
  if (removed > 0) parts.push(lang === "fr" ? `${removed} retiré${removed > 1 ? "s" : ""}` : `${removed} removed`);
  return parts.length > 0 ? parts.join(" · ") : (lang === "fr" ? "Aucun changement détecté" : "No changes detected");
}

/**
 * Living Documents (Données vivantes): when a user re-imports a newer CSV onto an existing
 * Quotes or Activity workspace, detects structural compatibility and builds a clean incremental
 * diff proposal (added, changed, removed items) ready to preview, apply, or undo.
 */
export function buildLivingCsvDiffProposal(params: {
  workspaceId: string;
  requestId: string;
  baseRevision: number;
  currentCode: string;
  domain: "quotes" | "activity";
  previousCsv?: LocalSource;
  currentState?: Record<string, unknown>;
  previousCols: number[];
  incomingCsv: LocalSource;
  incomingCols: number[];
  excerpt: SourceExcerpt;
  lang: ContextLang;
  appliedFingerprints: readonly string[];
}): ImpactProposal | null {
  const { previousCsv, incomingCsv, lang } = params;
  if (!incomingCsv.csvHeaders || !incomingCsv.csvRows || previousCsv?.id === incomingCsv.id) return null;

  const base = {
    id: `impact-${params.requestId}`,
    workspaceId: params.workspaceId,
    requestId: params.requestId,
    baseRevision: params.baseRevision,
    sourceVersions: { [incomingCsv.id]: incomingCsv.version },
    sourceId: incomingCsv.id,
    sourceFingerprint: incomingCsv.fingerprint,
    excerptId: params.excerpt.id,
    lang,
    authorLine: incomingCsv.title,
  };

  if (params.domain === "quotes") {
    const current = readQuotes(params.currentCode, params.currentState);
    const prevTable = current?.table ?? (previousCsv?.csvHeaders && previousCsv.csvRows ? parseQuotesTable(previousCsv.csvHeaders, previousCsv.csvRows, params.previousCols, previousCsv.id, previousCsv.title, previousCsv.version, lang) : null);
    if (!prevTable) return null;
    const nextTable = parseQuotesTable(incomingCsv.csvHeaders, incomingCsv.csvRows, params.incomingCols, incomingCsv.id, incomingCsv.title, incomingCsv.version, lang);
    if (!nextTable.offers.length || !nextTable.costColumns.length || nextTable.offers.length > 100 || nextTable.costColumns.length > 30 ||
      nextTable.mixedCurrency || nextTable.currency !== prevTable.currency) return null;
    for (const offer of nextTable.offers) offer.excerptId = params.excerpt.id;

    const prevMap = new Map(prevTable.offers.map((o) => [foldKey(o.name), o]));
    const nextMap = new Map(nextTable.offers.map((o) => [foldKey(o.name), o]));
    const added: string[] = [];
    const changed: string[] = [];
    const removed: string[] = [];
    for (const [k, o] of nextMap) {
      const old = prevMap.get(k);
      if (!old) added.push(`${o.name} (${o.totalCents != null ? formatCentsValue(o.totalCents, nextTable.currency) : "—"})`);
      else if (old.totalCents !== o.totalCents || old.deliveryDays !== o.deliveryDays || !!old.unavailable !== !!o.unavailable ||
        old.cells.length !== o.cells.length || old.cells.some((c, i) => c.cents !== o.cells[i]?.cents)) {
        const d = old.totalCents !== null && o.totalCents !== null ? o.totalCents - old.totalCents : null;
        const dayUnit = lang === "fr" ? "j" : "d";
        const delay = old.deliveryDays === o.deliveryDays ? "" : `${old.deliveryDays ?? "?"} → ${o.deliveryDays ?? "?"} ${dayUnit}`;
        const cost = d ? `${d > 0 ? "+" : ""}${formatCentsValue(d, nextTable.currency)}` : "";
        changed.push([o.name, cost, delay].filter(Boolean).join(" · "));
      }
    }
    for (const [k, o] of prevMap) if (!nextMap.has(k)) removed.push(o.name);

    const limits = current?.limits ?? initialLimits(prevTable.offers, "", prevTable.currency);
    const prevRank = rankQuotes(prevTable.offers, limits);
    const nextRank = rankQuotes(nextTable.offers, limits);
    const nextSurface = buildQuotesSurface({ table: nextTable, lang, limits, subject: current?.book.subject, reply: current?.reply });
    const summary = diffSummary(added.length, changed.length, removed.length, lang);
    const detail = [
      added.length ? `${lang === "fr" ? "Nouveaux" : "Added"} : ${added.join(", ")}` : "",
      changed.length ? `${lang === "fr" ? "Évolutions" : "Changed"} : ${changed.join(", ")}` : "",
      removed.length ? `${lang === "fr" ? "Retirés" : "Removed"} : ${removed.join(", ")}` : "",
    ].filter(Boolean).join(" · ") || summary;

    return {
      ...base,
      kind: "quotes", quoteCurrency: nextTable.currency,
      status: !(added.length + changed.length + removed.length) || params.appliedFingerprints.includes(incomingCsv.fingerprint) ? "applied" : "preview",
      title: lang === "fr" ? `Actualisation · ${summary}` : `Updated data · ${summary}`,
      summary,
      messageText: detail,
      highlightQuote: changed[0] ?? added[0] ?? removed[0] ?? summary,
      explanation: detail,
      quotesBefore: {
        winner: prevRank.winner?.name ?? null,
        offers: prevTable.offers.map((o) => ({ id: o.id, name: o.name, totalCents: o.totalCents ?? -1, deliveryDays: o.deliveryDays })),
        maxDays: limits.filterDelay ? limits.maxDays : null,
      },
      quotesAfter: {
        winner: nextRank.winner?.name ?? null,
        offers: nextTable.offers.map((o) => ({ id: o.id, name: o.name, totalCents: o.totalCents ?? -1, deliveryDays: o.deliveryDays })),
        maxDays: limits.filterDelay ? limits.maxDays : null,
        gapCents: nextRank.gapCents,
      },
      nextCode: nextSurface.code,
      stateChanges: nextSurface.initialState,
      addedProvenance: nextSurface.provenance,
    };
  }

  const previousRows = previousCsv?.csvHeaders && previousCsv.csvRows
    ? parseActivitiesTable(previousCsv.csvHeaders, previousCsv.csvRows, params.previousCols, previousCsv.id, previousCsv.title, previousCsv.version)
    : undefined;
  const rows = parseActivitiesTable(incomingCsv.csvHeaders, incomingCsv.csvRows, params.incomingCols, incomingCsv.id, incomingCsv.title, incomingCsv.version);
  const reconciled = reconcileActivityRefresh({ code: params.currentCode, state: params.currentState, rows, earlier: previousRows });
  if (!reconciled) return null;
  const { activities, goalMinutes, fields } = reconciled;
  const activityLang = reconciled.lang;
  const prevMap = reconciled.rowsByName;
  const nextMap = new Map(activities.map(a => [activityIdentity(a.name), a]));
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [k, a] of nextMap) {
    const old = prevMap.get(k);
    if (!old) added.push(`${a.name} (${a.minutes} min)`);
    else if (old.minutes !== a.minutes || old.durationKnown !== a.durationKnown || old.name !== a.name) {
      changed.push(`${a.name} (${a.durationKnown === false ? "?" : a.minutes} min)`);
    }
  }
  for (const [k, a] of prevMap) if (!nextMap.has(k)) removed.push(a.name);

  const nextSurface = buildActivitySurface({ activities, lang: activityLang, goalMinutes, sourceId: incomingCsv.id, sourceTitle: incomingCsv.title });
  const summary = diffSummary(added.length, changed.length, removed.length, activityLang);
  const detail = [
    added.length ? `${activityLang === "fr" ? "Nouvelles" : "Added"} : ${added.join(", ")}` : "",
    changed.length ? `${activityLang === "fr" ? "Modifiées" : "Changed"} : ${changed.join(", ")}` : "",
    reconciled.keptStatuses ? activityLang === "fr" ? "Coches de l’espace conservées" : "Existing checkmarks kept" : "",
    removed.length ? `${activityLang === "fr" ? "Retirées" : "Removed"} : ${removed.join(", ")}` : "",
  ].filter(Boolean).join(" · ") || summary;

  return {
    ...base,
    kind: "activity", lang: activityLang,
    status: params.appliedFingerprints.includes(incomingCsv.fingerprint) ? "applied" : "preview",
    title: activityLang === "fr" ? `Actualisation · ${summary}` : `Updated sessions · ${summary}`,
    summary,
    messageText: detail,
    highlightQuote: changed[0] ?? added[0] ?? removed[0] ?? summary,
    explanation: detail,
    nextCode: nextSurface.code,
    stateChanges: { ...nextSurface.initialState, ...fields },
    addedProvenance: nextSurface.provenance,
  };
}
