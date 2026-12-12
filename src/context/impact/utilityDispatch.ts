import type { ContextLang, ImpactProposal, LocalSource, ProvenanceEntry, SourceExcerpt, VerifiedFact } from "@/context/types";
import { createPastedTextSource } from "@/context/sources";
import { buildDayProgram } from "@/day/program";
import { isLedgerSource } from "@/ledger/columns";
import { buildLedgerProgram, ledgerIssue } from "@/ledger/program";
import { buildQuotesSurface, type QuotesSurfaceResult } from "./quoteProgram";
import { moneyPattern, parseQuoteMessages } from "./quoteText";

interface Instrument {
  title: string; code: string; initialState: Record<string, unknown>; facts: VerifiedFact[]; provenance: ProvenanceEntry[];
}

export type UtilityResult =
  | { mode: "create"; domain: "day" | "ledger"; actionLabel: string; lang: ContextLang; surface: Instrument }
  | { mode: "create"; domain: "quotes"; actionLabel: string; lang: ContextLang; surface: QuotesSurfaceResult; derived?: { source: LocalSource; excerpts: SourceExcerpt[] } }
  | { mode: "attention"; domain: "ledger" | "quotes" | "sources"; actionLabel: string; lang: ContextLang }
  | { mode: "impact"; domain: "ledger"; actionLabel: string; lang: ContextLang; proposal: ImpactProposal };

interface Request {
  sources: LocalSource[]; excerpts: SourceExcerpt[]; prompt?: string; incomingSourceId?: string;
  currentCode?: string; currentState?: Record<string, unknown>; workspaceId: string; requestId: string;
}

export function dispatchLedger(req: Request, lang: ContextLang, revision: number): UtilityResult | null {
  const active = req.currentCode?.includes("MonthlyLedger(");
  const candidates = req.sources.filter((s) => !req.incomingSourceId || req.incomingSourceId === s.id);
  if (active && candidates.every((s) => s.kind === "text" || s.kind === "markdown")) return null;
  const statements = candidates.filter((s) => isLedgerSource(s, req.excerpts));
  if (!active && !statements.length) return null;
  const attention = (actionLabel: string): UtilityResult => ({ mode: "attention", domain: "ledger", lang, actionLabel });
  const fr = lang === "fr";
  if (!statements.length || statements.length !== candidates.length || req.currentCode && !active) {
    return attention(fr ? "Ouvrez le relevé seul dans un nouvel espace." : "Open the statement on its own in a new workspace.");
  }
  let previous = active ? req.currentState : undefined;
  let latest: ReturnType<typeof buildLedgerProgram> = null;
  for (const source of statements) {
    latest = buildLedgerProgram(source, req.excerpts, req.prompt, previous);
    if (!latest) return attention(ledgerIssue(source, req.excerpts, req.prompt, previous) ??
      (fr ? "Vérifiez les dates et les montants." : "Check the dates and amounts."));
    previous = latest.initialState;
  }
  if (!latest) return null;
  const { lang: language, addedCount: count, summary, initialState } = latest;
  const french = language === "fr";
  if (!active) return {
    mode: "create", domain: "ledger", lang: language, surface: latest,
    actionLabel: french ? "Analyser mes dépenses" : "Review spending",
  };
  const src = statements[0]!;
  const title = french ? count ? `${count} opération${count > 1 ? "s" : ""} à ajouter` : "Relevé déjà intégré"
    : count ? `${count} new transaction${count > 1 ? "s" : ""}` : "Statement already imported";
  const proposal: ImpactProposal = {
    id: `impact-${req.requestId}`, workspaceId: req.workspaceId, requestId: req.requestId, baseRevision: revision,
    sourceVersions: { [src.id]: src.version }, sourceId: src.id, sourceFingerprint: src.fingerprint,
    excerptId: req.excerpts.find((e) => e.sourceId === src.id)?.id ?? "", kind: "ledger", lang: language,
    status: count ? "preview" : "applied", title, summary, messageText: "", highlightQuote: "", explanation: "",
    stateChanges: count ? initialState : {}, addedProvenance: [],
  };
  return { mode: "impact", domain: "ledger", lang: language, actionLabel: title, proposal };
}

export function dispatchTextTools(
  sources: LocalSource[], excerpts: SourceExcerpt[], prompt: string, combinedText: string, lang: ContextLang,
): UtilityResult | null {
  // Amounts alone are not offers: e.g. €500 of subscriptions with a €380 cap.
  const offerIntent = /\b(?:devis|quotes?|offers?|prestataires?|fournisseurs?|suppliers?|vendors?|livraisons?|livre[nst]?|delivers?|shipping|arrival|le moins cher|cheapest)\b/i.test(prompt);
  const pasted = !sources.length && offerIntent && moneyPattern().test(prompt) && prompt.length <= 64000
    ? createPastedTextSource({ ownerWorkspaceId: "draft", title: lang === "fr" ? "Offres" : "Offers", rawText: prompt }) : undefined;
  const table = parseQuoteMessages(pasted ? [pasted.source] : sources, pasted ? pasted.excerpts : excerpts, prompt, lang);
  if (table) {
    const surface = buildQuotesSurface({ table, prompt, lang });
    return { mode: "create", domain: "quotes", actionLabel: lang === "fr" ? "Comparer les devis" : "Compare quotes", lang, surface, derived: pasted };
  }
  const timed = buildDayProgram([prompt, combinedText].filter(Boolean).join("\n"));
  if (timed) {
    const fr = timed.initialState.$dayLang === "fr";
    return {
      mode: "create", domain: "day", actionLabel: fr ? "Organiser ma journée" : "Plan my day",
      lang: fr ? "fr" : "en", surface: { ...timed, facts: [], provenance: [] },
    };
  }
  return null;
}
