import { categoryName, type Category } from "./classify";
import type { LedgerRow, LedgerView } from "./model";
import type { ExpectedBill } from "./safeTypes";

const BILL_GROUPS = new Set<Category>(["bills", "subscriptions", "housing"]);
const IGNORE = /^ignore-bill:(.+)$/;

/** Merchant keys hidden by `ignore-bill:<key>` rules already persisted in `$ledgerRules`. */
export function ignoredBillKeys(rules: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const rule of rules) {
    const key = IGNORE.exec(rule)?.[1];
    if (key) keys.add(key);
  }
  return keys;
}

/** Last calendar day of a `YYYY-MM` month, leap years included. */
export function daysInMonth(month: string): number {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  if (!Number.isSafeInteger(year) || year < 1000 || index < 1 || index > 12) return 0;
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

// Rows already store merchantKeyForLabel(label); comparing that key is the merchant identity.
function isBill(row: LedgerRow) {
  return row.amount < 0 && row.merchant !== "" && BILL_GROUPS.has(row.group as Category);
}

function within(previousCents: number, currentCents: number) {
  return currentCents * 10 >= previousCents * 9 && currentCents * 10 <= previousCents * 11;
}

function closest(pool: readonly LedgerRow[], used: Set<LedgerRow>, cents: number) {
  let match: LedgerRow | null = null;
  let gap = Infinity;
  for (const row of pool) {
    if (used.has(row)) continue;
    const value = Math.abs(row.amount);
    if (!within(cents, value)) continue;
    const distance = Math.abs(value - cents);
    if (distance >= gap) continue;
    match = row;
    gap = distance;
  }
  return match;
}

/**
 * Bills of the selected month, inferred from the month before it: same merchant key,
 * bill-like category, amount within ±10%, not yet charged this month.
 */
export function expectedBills(view: LedgerView, today: string, ignored: readonly string[]): ExpectedBill[] {
  const hidden = ignoredBillKeys(ignored);
  const previous = new Map<string, LedgerRow[]>();
  for (const row of view.previousRows ?? []) {
    if (!isBill(row)) continue;
    const bucket = previous.get(row.merchant);
    if (bucket) bucket.push(row);
    else previous.set(row.merchant, [row]);
  }
  // Only charges dated before today count as paid: today's payment sits in today's spending, so the
  // morning allowance (which already reserved the bill) must not change during the day.
  const seen = new Map<string, LedgerRow[]>();
  for (const group of view.groups) {
    for (const row of group.entries) {
      if (!isBill(row) || row.date >= today) continue;
      const bucket = seen.get(row.merchant);
      if (bucket) bucket.push(row);
      else seen.set(row.merchant, [row]);
    }
  }
  const lastDay = daysInMonth(view.month);
  const expected: ExpectedBill[] = [];
  for (const [key, bills] of previous) {
    const used = new Set<LedgerRow>();
    for (const bill of bills) {
      const match = closest(seen.get(key) ?? [], used, Math.abs(bill.amount));
      if (match) {
        used.add(match);
        continue;
      }
      expected.push({
        key,
        merchant: key,
        label: categoryName(bill.group as Category, view.lang),
        cents: Math.abs(bill.amount),
        day: Math.min(Number(bill.date.slice(8, 10)), lastDay),
        ignored: hidden.has(key),
      });
    }
  }
  return expected.sort((a, b) => a.day - b.day || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
