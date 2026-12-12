import type { ContextLang, ImpactProposal, LocalSource, SourceExcerpt } from "@/context/types";
import { parseDayChange } from "@/day/changes";
import { daySummary } from "@/day/program";
import { parseLedgerChange } from "@/ledger/change";
import { ledgerSummary } from "@/ledger/program";
import { evidenceVerdict, parseEvidenceChange } from "@/openui/components/evidence/evidenceModel";
import { readStateDecls } from "@/plan/planCode";
import { parseLimitChange } from "./quoteEdits";

export function utilityChange(params: {
  workspaceId: string; requestId: string; code: string; state: Record<string, unknown>; source: LocalSource;
  excerpt: SourceExcerpt; baseRevision: number; lang: ContextLang;
}): ImpactProposal | null {
  const { source, excerpt, code } = params;
  if (source.kind === "csv" || !/(?:QuoteDecision|MonthlyLedger|DayPlanner|EvidenceGrid)\(/.test(code)) return null;
  const state = { ...Object.fromEntries(readStateDecls(code)), ...params.state };
  const text = excerpt.text;
  const change = code.includes("QuoteDecision(") ? parseLimitChange(text, state, code)
    : code.includes("DayPlanner(") ? parseDayChange(text, state)
    : code.includes("MonthlyLedger(") ? parseLedgerChange(text, state)
    : parseEvidenceChange(text, state, code);
  if (!change) return null;
  const after = { ...state, ...change.changes };
  const result = daySummary(after) || ledgerSummary(after) || evidenceVerdict(code, after)?.headline || "";
  const fr = state.$dayLang === "fr" || /MonthlyLedger\("fr"|, "fr", \$evidence/.test(code) ||
    params.lang === "fr" || ("lang" in change && change.lang === "fr");
  return {
    id: `impact-${params.requestId}`, workspaceId: params.workspaceId, requestId: params.requestId, baseRevision: params.baseRevision,
    sourceVersions: { [source.id]: source.version }, sourceId: source.id, sourceFingerprint: source.fingerprint,
    excerptId: excerpt.id, kind: "utility", lang: fr ? "fr" : "en", status: "preview",
    title: result ? change.summary : fr ? "Nouveaux critères" : "New criteria", summary: result || change.summary,
    messageText: "", highlightQuote: "", explanation: "", stateChanges: change.changes, addedProvenance: [],
  };
}
