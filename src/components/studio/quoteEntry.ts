import { moneySymbols, parseCentsStrict } from "@/context/impact/quotesMath";

export type QuoteRow = { name: string; amount: string; days: string };
export const hasOffer = (row: QuoteRow) => Boolean(row.name.trim() || row.amount.trim() || row.days);
const wholeDays = (s: string) => !s || /^\d{1,4}$/.test(s);

/** Keep original row indices even when optional blank rows are omitted from CSV. */
export function quoteEntryIssues(rows: readonly QuoteRow[], unit: string, limit: string, fr: boolean) {
  const issues = new Map<string, string>();
  const seen = new Map<string, number>();
  const missing = rows.filter(hasOffer).length < 2 ? rows.findIndex(row => !hasOffer(row)) : -1;
  rows.forEach((row, i) => {
    const name = row.name.trim().toLowerCase();
    if (!hasOffer(row)) {
      if (i === missing) issues.set(`name-${i}`, fr
        ? "Pour comparer deux offres, indique le prestataire." : "Enter a supplier to compare at least two offers.");
      return;
    }
    const duplicate = seen.get(name);
    if (!name) issues.set(`name-${i}`, fr ? "Indique le prestataire." : "Enter the supplier’s name.");
    else if (duplicate !== undefined) issues.set(`name-${i}`, fr
      ? `Nom déjà utilisé pour l’offre ${duplicate + 1}. Choisis un autre nom.`
      : `Offer ${duplicate + 1} has this name. Use a different one.`);
    else seen.set(name, i);

    if (moneySymbols(row.amount).some(m => m !== unit)) {
      issues.set(`amount-${i}`, fr ? `Utilise la devise choisie (${unit}).` : `Use the selected currency (${unit}).`);
    } else if ((parseCentsStrict(row.amount) ?? -1) < 0) {
      issues.set(`amount-${i}`, fr
        ? "Indique un total positif ou nul, par exemple 42,50." : "Enter a total of zero or more, for example 42.50.");
    }
    if (!wholeDays(row.days)) issues.set(`days-${i}`, fr
      ? "Indique un délai entier de 0 à 9 999 jours ou laisse la case vide."
      : "Enter 0 to 9,999 whole days, or leave this blank.");
  });
  if (!wholeDays(limit)) issues.set("limit", fr
    ? "Indique un maximum de 0 à 9 999 jours entiers ou laisse la case vide."
    : "Enter a maximum of 0 to 9,999 whole days, or leave this blank.");
  return issues;
}
