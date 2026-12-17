import type { ContextLang, LocalSource, ProvenanceEntry, SourceExcerpt, VerifiedFact } from "@/context/types";
import { decodeLedger, mergeRows } from "./batches";
import { money, monthLabel } from "./format";
import { ledgerView } from "./model";
import { readStatement } from "./statement";
import { normalizeCommand, requestedBudget } from "./budget";
import { requestedPeriod } from "./change";

type State = Record<string, unknown>;

function prepare(source: LocalSource, excerpts: readonly SourceExcerpt[], prompt: string, previous?: State) {
  const data = readStatement(source, excerpts);
  if ("issue" in data) return data;
  const prior = previous?.$ledger ? decodeLedger(previous.$ledger) : null;
  const lang = prior?.lang ?? data.lang;
  const fr = lang === "fr";
  if (previous?.$ledger && !prior) {
    return { issue: fr ? "Le relevé existant n’a pas pu être lu." : "The saved statement could not be read." };
  }
  const existing = prior?.currency || (typeof previous?.$ledgerCurrency === "string" ? previous.$ledgerCurrency : "");
  const months = [...new Set([...(prior?.rows ?? []), ...data.rows].map(row => row.date.slice(0, 7)))].sort().reverse();
  const period = requestedPeriod(normalizeCommand(prompt), { months, month: months[0]! });
  const budgetText = period.text.replace(/\b\d+\s+(?:mois|months?|jours?|days?|semaines?|weeks?)\b/g, "");
  const budget = requestedBudget(budgetText, { lang, currency: existing || data.currency, budget: -1 });
  if (budget === null) return { issue: fr ? "Vérifiez le montant et la devise du budget." : "Check the budget amount and currency." };
  const unit = existing || data.currency || budget?.currency || "";
  if (data.currency && data.currency !== unit) {
    return { issue: fr ? `Choisissez un relevé et un budget en ${unit}.` : `Use a statement and budget in ${unit}.` };
  }
  const merged = mergeRows(prior?.rows ?? [], data, source.id);
  if ("error" in merged) {
    if (merged.error === "capacity") return { issue: fr ? "Limite locale de 15 000 opérations atteinte." : "Local limit of 15,000 transactions reached." };
    return { issue: fr ? "Une opération a changé pour la même référence. Vérifiez le relevé." : "A transaction changed under the same ID. Check the statement." };
  }
  const batches: string[] = Array.isArray(previous?.$ledger) ? previous.$ledger : [];
  const initialState: State = {
    $ledger: merged.addedCount ? [...batches, merged.batch] : batches,
    $ledgerMonth: period.month || merged.month || previous?.$ledgerMonth,
    $ledgerBudget: previous?.$ledgerBudget ?? budget?.amount ?? -1,
    $ledgerCurrency: unit,
    $ledgerRules: previous?.$ledgerRules ?? [],
    $ledgerDirection: previous?.$ledgerDirection ?? "",
    $ledgerPlans: Array.isArray(previous?.$ledgerPlans) ? previous.$ledgerPlans : [],
  };
  return { initialState, lang, addedCount: merged.addedCount };
}

export function ledgerIssue(source: LocalSource, excerpts: readonly SourceExcerpt[], prompt = "", previous?: State): string | undefined {
  const result = prepare(source, excerpts, prompt, previous);
  return "issue" in result ? result.issue : undefined;
}

export function ledgerSummary(state: State, view = ledgerView(state)): string {
  if (!view) return "";
  const parts = [monthLabel(view.month, view.lang, true)];
  if (view.pending) return [view.pending.manual.date, money(-view.pending.manual.amount, view),
    view.lang === "fr" ? "Doublon possible" : "Possible duplicate"].join(" · ");
  if (view.net === null) parts.push(view.lang === "fr" ? "Sens à préciser" : "Confirm signs");
  else {
    parts.push(money(view.net, view));
    if (view.delta !== null) parts.push(money(view.delta, view, true));
    else if (view.left !== null) parts.push(view.left < 0
      ? (view.lang === "fr" ? "Budget dépassé" : "Over budget")
      : view.lang === "fr" ? `Reste ${money(view.left, view)}` : `${money(view.left, view)} left`);
  }
  return parts.join(" · ");
}

/** Derived batches and rules live in the local OpenUI store, never in the prompt or program. */
function ledgerCode(lang: ContextLang) {
  return [
    "$ledger = []", '$ledgerMonth = ""', "$ledgerBudget = -1", "$ledgerRules = []",
    '$ledgerDirection = ""', '$ledgerCurrency = ""', "$ledgerPlans = []",
    "root = Surface([statement])",
    `statement = MonthlyLedger("${lang}", $ledger, $ledgerMonth, $ledgerBudget, $ledgerRules, $ledgerDirection, $ledgerCurrency, $ledgerPlans)`,
  ].join("\n");
}

export function buildEmptyLedger(lang: ContextLang, now = new Date()) {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const initialState = {
    $ledger: [JSON.stringify({ sourceId: "manual", lang, currency: "", entries: [] })],
    $ledgerMonth: month, $ledgerBudget: -1, $ledgerRules: [] as string[], $ledgerDirection: "", $ledgerCurrency: "", $ledgerPlans: [] as string[],
  };
  return { code: ledgerCode(lang), title: lang === "fr" ? "Mes comptes du mois" : "Monthly spending", initialState };
}

export function buildLedgerProgram(source: LocalSource, excerpts: readonly SourceExcerpt[], prompt = "", previous?: State) {
  const result = prepare(source, excerpts, prompt, previous);
  if ("issue" in result) return null;
  const { initialState, lang, addedCount } = result;
  const title = lang === "fr" ? "Dépenses mensuelles" : "Monthly spending";
  const code = ledgerCode(lang);
  const summary = ledgerSummary(initialState);
  return { code, title, initialState, summary, lang, addedCount, facts: [] as VerifiedFact[], provenance: [] as ProvenanceEntry[] };
}
