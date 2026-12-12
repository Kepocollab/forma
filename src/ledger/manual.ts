import { decodeLedger, type LedgerData, type LedgerEntry } from "./batches";
import { categories, type Category } from "./classify";
import { postedDate } from "./values";

export interface Expense {
  row?: number;
  date: string;
  cents: number;
  category: Category;
  currency: string;
}

export function changeMonth(month: string, offset: number) {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + offset, 1));
  if (date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) return month;
  return date.toISOString().slice(0, 7);
}

export function entryDay(month: string, today = new Date()) {
  const active = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  return `${month}-${active === month ? String(today.getDate()).padStart(2, "0") : "01"}`;
}

function replaceManual(batches: string[], data: LedgerData, rows: LedgerEntry[], currency: string) {
  const batch = JSON.stringify({
    sourceId: "manual", lang: data.lang, currency: rows.length ? currency : "",
    nextManualRow: data.nextManualRow,
    entries: rows.map(r => [r.row, r.date, r.amount, "debit", r.category, "", ""]),
  });
  return [batch, ...batches.slice(1)];
}

/** Only manual rows are editable. A CSV debit at the same date and amount goes through reconciliation. */
export function saveExpense(batches: string[], draft: Expense, confirm = false):
  { status: "ok"; batches: string[]; row: number } | { status: "invalid" | "duplicate" | "capacity" } {
  const data = decodeLedger(batches);
  const { date, cents, category, currency } = draft;
  if (!data?.personal || postedDate(date, data.lang) !== date || !Number.isSafeInteger(cents) || cents <= 0 ||
    cents > 100_000_000_000 || category === "transfer" || !categories.includes(category) ||
    !/^[A-Z]{3}$/.test(currency) || data.currency && currency !== data.currency) return { status: "invalid" };
  const rows = data.rows.filter(row => row.sourceId === "manual");
  const existing = rows.find(row => row.row === draft.row);
  if (draft.row !== undefined && !existing) return { status: "invalid" };
  if (draft.row === undefined && (rows.length >= 5000 || data.rows.length >= 15000)) return { status: "capacity" };
  const changed = existing?.date !== date || existing.amount !== -cents;
  if (!confirm && changed && rows.some(r => r.row !== draft.row && r.date === date && r.amount === -cents)) return { status: "duplicate" };
  const id = draft.row ?? data.nextManualRow;
  const entry: LedgerEntry = {
    row: id, date, category, amount: -cents, kind: "debit", merchant: "", reference: "", sourceId: "manual",
  };
  const next = [...rows.filter(r => r.row !== id), entry];
  return { status: "ok", batches: replaceManual(batches, data, next, currency), row: id };
}

export function removeExpense(batches: string[], id: number) {
  const data = decodeLedger(batches);
  if (!data?.personal || !data.rows.some(r => r.sourceId === "manual" && r.row === id)) return batches;
  return replaceManual(batches, data, data.rows.filter(r => r.sourceId === "manual" && r.row !== id), data.currency);
}

export const distinctKey = (manual: LedgerEntry, bank: LedgerEntry) =>
  `separate:${manual.row}:${bank.sourceId}:${bank.row}`;

/** Date and amount are clues only. Never merge manual expenses automatically. */
export function possibleDuplicate(data: LedgerData, rules: readonly string[], direction: unknown) {
  if (!data.personal) return null;
  const exclusions = new Set(rules);
  const bank = new Map<string, LedgerEntry[]>();
  for (const row of data.rows) {
    if (row.sourceId === "manual") continue;
    const amount = row.kind === "unknown" && direction === "out" ? -row.amount : row.amount;
    if (amount >= 0) continue;
    const key = `${row.date}:${amount}`;
    const candidates = bank.get(key) ?? [];
    candidates.push(row);
    bank.set(key, candidates);
  }
  for (const manual of data.rows) {
    if (manual.sourceId !== "manual") continue;
    const candidates = bank.get(`${manual.date}:${manual.amount}`);
    const imported = candidates?.find(row => !exclusions.has(distinctKey(manual, row)));
    if (imported) return { manual, imported };
  }
  return null;
}
