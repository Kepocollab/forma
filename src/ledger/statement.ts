import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { parseCsvText } from "@/context/sources/csvReader";
import { computeFingerprint, MAX_CSV_ROWS } from "@/context/sources/limits";
import { classify, fold, merchantKeyForLabel, type Category } from "./classify";
import { columns } from "./columns";
import { currencies, dateOrder, exactCents, onlyCurrency, postedDate } from "./values";

export { isLedgerSource, ledgerRowLabel } from "./columns";

export interface Entry {
  row: number;
  date: string;
  amount: number;
  kind: "debit" | "refund" | "credit" | "unknown";
  merchant: string;
  category: Category;
  reference: string;
}

export interface Statement {
  lang: ContextLang;
  currency: string;
  rows: Entry[];
}

const refundWords = /\b(remboursement[s]?|rembourse|refund[s]?|refunded|returned payment|chargeback|cashback|avoir)\b/;
const incomeWords = /\b(salaire|salaires|salary|paie|paye|payroll|wage[s]?|revenus?|income|pension|interest|interets|dividende[s]?)\b/;

export function readStatement(source: LocalSource, excerpts: readonly SourceExcerpt[]): Statement | { issue: string } {
  const c = columns(source, excerpts);
  const headers = source.csvHeaders;
  const rows = source.csvRows;
  const fr = c.lang === "fr";
  const issue = (f: string, e: string) => ({ issue: fr ? f : e });
  if (source.kind !== "csv" || source.availability !== "ready" || !headers || !rows || c.conflicting ||
      c.date < 0 || !c.account) {
    return issue("Sélectionnez la date et le montant, ou les colonnes débit et crédit.", "Select the date and amount or the debit and credit columns.");
  }
  if (rows.length >= MAX_CSV_ROWS && source.rawText && parseCsvText(source.rawText).truncated) {
    return issue("Scindez le relevé en fichiers de 5 000 lignes maximum.", "Split the statement into files of 5,000 rows or fewer.");
  }
  if (c.ambiguous) return issue("Gardez une seule colonne de montant ou le couple débit/crédit.", "Select one amount column or the debit and credit pair.");
  const order = dateOrder(rows, c.date, c.lang);
  if (!order) return issue("Utilisez le même format de date pour tout le relevé.", "Use one date format throughout the statement.");
  const split = c.amount < 0;
  const unsignedExpenses = c.expense && rows.some(cells => (exactCents(cells[c.amount] ?? "", c.lang) ?? 0) > 0);
  const amountColumns = split ? [c.debit, c.credit] : [c.amount];
  const units = new Set(amountColumns.flatMap(i => currencies(headers[i] ?? "")));
  const entries: Entry[] = [];
  for (const [row, cells] of rows.entries()) {
    if (cells.length > headers.length) return issue(`Trop de colonnes ligne ${row + 2}.`, `Too many fields on row ${row + 2}.`);
    const cell = (i: number) => (cells[i] ?? "").trim();
    if ([c.date, c.label, c.category, ...amountColumns].every(i => !cell(i))) continue;
    const date = postedDate(cell(c.date), order);
    if (!date) return issue(`Date incorrecte à la ligne ${row + 2}.`, `Check the date on row ${row + 2}.`);
    const unit = cell(c.currency);
    if (c.currency >= 0 && (!/^(?:[a-z]{3}|[€£$])$/i.test(unit) || currencies(unit).length !== 1)) {
      return issue(`Devise inconnue ligne ${row + 2}.`, `Unknown currency on row ${row + 2}.`);
    }
    for (const token of [unit, ...amountColumns.map(cell)].flatMap(currencies)) units.add(token);
    const raw = cell(c.amount);
    const debit = cell(c.debit) ? exactCents(cell(c.debit), c.lang) : 0;
    const credit = cell(c.credit) ? exactCents(cell(c.credit), c.lang) : 0;
    const validSplit = (cell(c.debit) || cell(c.credit)) && debit !== null && credit !== null && credit >= 0 && !(debit && credit);
    const value = split ? validSplit ? credit - Math.abs(debit) : null : exactCents(raw, c.lang);
    if (value === null) return issue(`Vérifiez le montant ligne ${row + 2}.`, `Check the amount on row ${row + 2}.`);
    if (value === 0) continue;
    const label = cell(c.label);
    const group = cell(c.category);
    const type = fold(cell(c.type));
    const text = fold([type, group, label].join(" "));
    const refund = refundWords.test(text);
    const expense = /^(debit|d|expense|depense|payment|achat|purchase|withdrawal|out|outflow|sortie)$/.test(type);
    const income = /^(credit|c|deposit|in|inflow|entree)$/.test(type);
    let amount = value;
    if (!split && expense) amount = -Math.abs(value);
    else if (!split && c.expense) amount = refund ? Math.abs(value) : unsignedExpenses ? -value : value;
    const kind = amount < 0 ? "debit" : refund || c.expense ? "refund" : split || income || incomeWords.test(text) ? "credit" : "unknown";
    entries.push({
      row, date, amount, kind, category: classify(group, label),
      merchant: merchantKeyForLabel(label),
      reference: cell(c.id) ? computeFingerprint(cell(c.id)) : "",
    });
  }
  const currency = onlyCurrency(units);
  if (currency === null) return issue("Importez une seule devise par espace.", "Use one currency per workspace.");
  if (!entries.length) return issue("Aucune opération chiffrée dans la sélection.", "No transactions with amounts selected.");
  if (entries.some(e => e.amount < 0)) {
    for (const entry of entries) if (entry.kind === "unknown") entry.kind = "credit";
  }
  return { rows: entries, currency, lang: c.lang };
}
