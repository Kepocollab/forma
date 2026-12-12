import { decodeLedger } from "./batches";
import { money, monthLabel } from "./format";
import { ledgerView, type LedgerView } from "./model";
import { normalizeCommand, requestedBudget } from "./budget";
import { changeMonth } from "./manual";

const names = [
  "jan|janv|january|janvier", "feb|fev|fevr|february|fevrier", "mar|march|mars",
  "apr|avr|april|avril", "may|mai", "jun|june|juin", "jul|juil|july|juillet",
  "aug|august|aout", "sep|sept|september|septembre", "oct|october|octobre",
  "nov|november|novembre", "dec|december|decembre",
];
const monthPattern = new RegExp(`\\b(${names.join("|")})\\b\\.?(?:\\s+((?:19|20)\\d{2})\\b)?`, "g");
const monthIds = new Map(names.flatMap((group, i) => group.split("|").map(name => [name, i + 1] as const)));
const monthKey = (year: string, month: number) => `${year}-${String(month).padStart(2, "0")}`;

export function requestedPeriod(text: string, view: Pick<LedgerView, "months" | "month"> & { personal?: boolean }) {
  const candidates: string[] = [];
  const scrubbed = text
    .replace(monthPattern, (match: string, name: string, year?: string) => {
      if (name === "may" && /\bmay (?:i|we|you)\b/.test(text)) return match;
      const number = monthIds.get(name)!;
      const options = view.months.filter(m => Number(m.slice(5)) === number);
      candidates.push(year ? monthKey(year, number) : options.length === 1 ? options[0]! : "");
      return " ";
    })
    .replace(/\b((?:19|20)\d{2})[-/](\d{1,2})\b/g, (_, year: string, month: string) => {
      candidates.push(monthKey(year, Number(month)));
      return " ";
    })
    .replace(/\b(\d{1,2})[-/]((?:19|20)\d{2})\b/g, (_, month: string, year: string) => {
      candidates.push(monthKey(year, Number(month)));
      return " ";
    });
  const previous = /\b(mois (precedent|dernier)|(?:previous|last) month)\b/.test(text);
  const next = /\b(mois (suivant|prochain)|next month)\b/.test(text);
  if (previous) candidates.push(changeMonth(view.month, -1));
  if (next) candidates.push(changeMonth(view.month, 1));
  if (/\b(dernier releve|latest statement)\b/.test(text)) candidates.push(view.months[0]!);
  const canStart = view.personal && (previous || next);
  const valid = candidates.length <= 1 && (!candidates.length || canStart || view.months.includes(candidates[0]!));
  return { month: valid ? candidates[0] : undefined, valid, text: scrubbed.trim() };
}

/** Return a local proposal for review. Never edit the original state or send rows outside the workspace. */
export function parseLedgerChange(prompt: string, state: Record<string, unknown>): {
  changes: Record<string, unknown>; summary: string;
} | null {
  const data = decodeLedger(state.$ledger);
  const view = ledgerView(state, data);
  if (!view || !prompt.trim() || prompt.length > 4000) return null;
  const text = normalizeCommand(prompt);
  if (/^(est[- ]ce que|how (?:much|far)|what|combien|pourquoi|why)\b/.test(text)) return null;
  if (/\b(?:pas|sans|not|never|avoid|sauf|instead of)\b|don['’]t/.test(text)) return null;
  const period = requestedPeriod(text, view);
  if (!period.valid) return null;
  const budget = requestedBudget(period.text, view);
  if (budget === null) return null;
  const newCurrency = !state.$ledgerCurrency && !data?.currency && budget ? budget.currency || view.currency : "";
  const changes = {
    ...(budget && budget.amount !== view.budget ? { $ledgerBudget: budget.amount } : {}),
    ...(newCurrency ? { $ledgerCurrency: newCurrency } : {}),
    ...(period.month && period.month !== view.month ? { $ledgerMonth: period.month } : {}),
  };
  if (!Object.keys(changes).length) return null;
  const next = ledgerView({ ...state, ...changes }, data);
  if (!next) return null;
  const fr = next.lang === "fr";
  const parts = [monthLabel(next.month, next.lang, true)];
  if (next.budget >= 0 && "$ledgerBudget" in changes) {
    parts.unshift(`${fr ? "Budget mensuel" : "Monthly budget"} ${money(next.budget, next)}`);
  } else if (next.net !== null) parts.push(money(next.net, next));
  if (next.left !== null) {
    const status = next.left < 0 ? fr ? "de dépassement" : "over budget" : fr ? "disponibles" : "left";
    parts.push(`${money(Math.abs(next.left), next)} ${status}`);
  }
  return { changes, summary: parts.join(" · ") };
}
