import { z } from "zod";
import type { ContextLang } from "@/context/types";
import { computeFingerprint } from "@/context/sources/limits";
import { categories } from "./classify";
import type { Entry, Statement } from "./statement";

export interface LedgerEntry extends Entry { sourceId: string }
export interface LedgerData {
  lang: ContextLang;
  currency: string;
  rows: LedgerEntry[];
  personal: boolean;
  nextManualRow: number;
}

const hash = z.string().regex(/^(?:[a-f0-9]{16})?$/);
const batchSchema = z.object({
  lang: z.enum(["fr", "en"]),
  currency: z.string().regex(/^(?:[A-Z]{3})?$/),
  sourceId: z.string().regex(/^(?:manual|csv-[a-zA-Z0-9-]{1,48})$/),
  nextManualRow: z.number().int().min(0).optional(),
  entries: z.array(z.tuple([
    z.number().int().min(0), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/),
    z.number().int().min(-100_000_000_000).max(100_000_000_000),
    z.enum(["debit", "refund", "credit", "unknown"]), z.enum(categories), hash, hash,
  ])).max(5000),
});
const maxEntries = 15000;

export function decodeLedger(raw: unknown): LedgerData | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  let lang: ContextLang | undefined;
  let currency = "";
  let personal = false;
  let nextManualRow = 0;
  const rows: LedgerEntry[] = [];
  for (const batch of raw) {
    if (typeof batch !== "string" || batch.length > 1_000_000) return null;
    try {
      const result = batchSchema.safeParse(JSON.parse(batch));
      if (!result.success || rows.length + result.data.entries.length > maxEntries) return null;
      const data = result.data;
      if (data.sourceId !== "manual" && (!data.entries.length || data.entries.some(e => e[0] > 4999))) return null;
      if (data.sourceId === "manual") {
        if (personal || lang || data.entries.some(e => e[2] >= 0 || e[3] !== "debit" || e[5] || e[6])) return null;
        personal = true;
        // Never reuse an ID whose reconciliation may already have been approved.
        nextManualRow = Math.max(data.nextManualRow ?? 0, ...data.entries.map(e => e[0] + 1));
        if (!Number.isSafeInteger(nextManualRow + 1)) return null;
      }
      if (currency && data.currency && currency !== data.currency) return null;
      lang ??= data.lang;
      currency ||= data.currency;
      for (const [row, date, amount, kind, category, merchant, reference] of data.entries) {
        rows.push({ row, date, amount, kind, category, merchant, reference, sourceId: data.sourceId });
      }
    } catch { return null; }
  }
  return lang ? { lang, currency, rows, personal, nextManualRow } : null;
}

// A bank transaction ID, when present, is authoritative. Otherwise use a multiset:
// two identical charges in a statement are retained, their replay does not add two more.
export function mergeRows(existing: LedgerEntry[], next: Statement, sourceId: string) {
  const shape = (r: Entry) => `${r.date}:${r.amount}:${r.merchant || r.category}`;
  const ids = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const row of existing) {
    if (row.sourceId === "manual") continue;
    if (row.reference) ids.set(row.reference, shape(row));
    else counts.set(shape(row), (counts.get(shape(row)) ?? 0) + 1);
  }
  const fresh: Entry[] = [];
  for (const row of next.rows) {
    const key = shape(row);
    if (row.reference) {
      const previous = ids.get(row.reference);
      if (previous && previous !== key) return { error: "conflict" } as const;
      if (previous) continue;
      ids.set(row.reference, key);
    } else {
      const occurrences = counts.get(key) ?? 0;
      if (occurrences > 0) {
        counts.set(key, occurrences - 1);
        continue;
      }
    }
    fresh.push(row);
  }
  if (existing.length + fresh.length > maxEntries) return { error: "capacity" } as const;
  const batch = JSON.stringify({
    lang: next.lang, currency: next.currency,
    sourceId: /^csv-[a-zA-Z0-9-]{1,48}$/.test(sourceId) ? sourceId : `csv-${computeFingerprint(sourceId)}`,
    entries: fresh.map(r => [r.row, r.date, r.amount, r.kind, r.category, r.merchant, r.reference]),
  });
  const month = fresh.reduce((m, r) => m < r.date ? r.date : m, "").slice(0, 7);
  return { batch, month, addedCount: fresh.length };
}
