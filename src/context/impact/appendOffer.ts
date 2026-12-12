import type { ProvenanceEntry } from "@/context/types";
import { slugId } from "@/plan/planNames";
import { foldKey } from "@/plan/planTokens";
import { readQuotes } from "./quoteModel";
import { buildQuotesSurface } from "./quoteProgram";
import { correctionEntries } from "./quoteEdits";

export function appendOffer(code: string, state: Record<string, unknown>, rawName: string, values: Record<string, number>) {
  const name = rawName.trim().replace(/\s+/g, " ");
  const model = readQuotes(code, state);
  if (!model || !name || name.length > 70 || model.book.mixed || /\]\]>openui:|```/i.test(name)) return null;
  const { book, limits, table, reply } = model;
  const i = table.offers.length;
  if (i >= 100 || table.offers.some(o => foldKey(o.name) === foldKey(name))) return null;
  const id = slugId(name, new Set(table.offers.map(o => o.id)));
  const keys = [`$lead${i}`, ...book.columns.map((_, j) => `$q${i}_${j}`)];
  if (Object.entries(values).some(([k, n]) => !keys.includes(k) || !Number.isSafeInteger(n) || n < 0)) return null;
  if (!keys.slice(1).some(key => key in values) || (values[keys[0]!] ?? 0) > 9999) return null;
  const changes = Object.fromEntries(keys.map(key => [key, values[key] ?? -1]));
  const next = readQuotes(code, {
    ...state, ...changes,
    $quoteBook: JSON.stringify({ ...book, offers: [...book.offers, { name, id }] }),
  });
  if (!next) return null;
  const { code: nextCode, initialState } = buildQuotesSurface({ table: next.table, lang: book.lang, subject: book.subject, reply, limits });
  const result = correctionEntries(nextCode, initialState, changes, {});
  return result ? { code: nextCode, stateChanges: initialState, ...result } : null;
}

export function editOffer(code: string, state: Record<string, unknown>, changes: Record<string, number>,
  provenance: Record<string, ProvenanceEntry>, name?: string) {
  if (name !== undefined) return appendOffer(code, state, name, changes);
  const result = correctionEntries(code, state, changes, provenance);
  return result && { code, stateChanges: changes, ...result };
}
