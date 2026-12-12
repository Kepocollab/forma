import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { fold } from "./classify";

const headings = {
  date: /^(date(?: |$)|posted(?: on)?$|completed date|booking date|transaction date|operation date|posting date|value date|jour$)/,
  amount: /^(?:montant|amount|transaction amount|montant net|net amount|depenses?|expense[s]?|outflow|spent)(?: |$)/,
  debit: /^(?:debit|money out|withdrawals?|sortie[s]?)(?: |$)/,
  credit: /^(?:credit|money in|deposits?|entree[s]?)(?: |$)/,
  label: /^(?:libelle|libelles|operation|operations|description|payee|merchant|commercant|enseigne|nom|beneficiaire|transaction description|memo|details?|intitule|label|motif|mouvement)(?: |$)/,
  type: /^(?:(?:transaction )?type|sens|nature|direction)(?: |$)/,
  category: /^(?:categories?|category|poste|budget category)(?: |$)/,
  currency: /^(?:devise|currency|iso currency)(?: |$)/,
  id: /^(?:id|transaction id|id transaction|identifiant(?: de)? (?:transaction|operation)|reference operation)$/,
};
type Field = keyof typeof headings;

export function columns(source: LocalSource, excerpts?: readonly SourceExcerpt[]) {
  const headers = source.csvHeaders ?? [];
  const allowed = excerpts && new Set(excerpts
    .filter(e => e.selected && e.sourceId === source.id && e.anchor.kind === "csv")
    .flatMap(e => e.includedColumns ?? []));
  const names = headers.map((header, i) => !allowed || allowed.has(i) ? fold(header) : "");
  const find = (field: Field) => names.findIndex(name => headings[field].test(name));
  const date = find("date"), amount = find("amount"), credit = find("credit"), debit = find("debit");
  const type = find("type"), category = find("category"), label = find("label"), currency = find("currency"), id = find("id");
  const lang: ContextLang = /\b(montant|libelle[s]?|categorie[s]?|jour|devise|depense[s]?|commercant|sens|beneficiaire)\b/.test(names.join(" ")) ||
    headers.some((h, i) => names[i] && /[éè]/i.test(h)) ? "fr" : "en";
  const expense = /^(depenses?|expenses?|outflow|spent)\b/.test(names[amount] ?? "");
  const conflicting = /\b(delai|fournisseur|prestataire|livraison|devis|delivery|vendor|activite|duree|minutes?|duration|workout)\b/.test(names.join(" "));
  const account = debit >= 0 || credit >= 0 || amount >= 0 && (date >= 0 || label >= 0 || category >= 0);
  const ambiguous = amount >= 0 && (debit >= 0 || credit >= 0)
    || [headings.amount, headings.debit, headings.credit, headings.currency].some(pattern => names.filter(h => pattern.test(h)).length > 1);
  return { date, amount, credit, debit, type, category, label, currency, id, lang, expense, account, conflicting, ambiguous };
}

// Privacy detection intentionally includes removed columns. Reading the data does not.
export function isLedgerSource(source: LocalSource, excerpts: readonly SourceExcerpt[]): boolean {
  if (source.kind !== "csv") return false;
  const all = columns(source);
  const visible = columns(source, excerpts);
  const accountColumns = /\b(iban|bic|solde|balance|bank account|transaction id|account number)\b/.test(fold(source.csvHeaders?.join(" ") ?? ""));
  return accountColumns || (!all.conflicting && (all.account || visible.account))
    || /\b(releve|bank|statement|banking|compte|transactions?|account)\b/.test(fold(source.title));
}

/** Read the selected in-memory cell only when the user expands a category. */
export function ledgerRowLabel(source: LocalSource, excerpts: readonly SourceExcerpt[], row: number): string | undefined {
  if (source.availability !== "ready" || source.kind !== "csv") return undefined;
  const { label } = columns(source, excerpts);
  return label < 0 ? undefined : source.csvRows?.[row]?.[label]?.trim().slice(0, 96) || undefined;
}
