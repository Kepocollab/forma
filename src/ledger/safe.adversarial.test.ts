import { describe, expect, it } from "vitest";
import { merchantKeyForLabel, type Category } from "./classify";
import { ledgerView, type LedgerView } from "./model";
import { addPlan, movePlan, readPlans, writePlans } from "./plans";
import { daysInMonth, expectedBills, ignoredBillKeys } from "./recurring";
import { safeToSpend } from "./safeToSpend";
import type { SafeLine, SafeToSpend } from "./safeTypes";

type Kind = "debit" | "refund" | "credit" | "unknown";
type Row = [string, number, Category, string, Kind?];
type Manual = [string, number, Category];

function batch(rows: Row[]) {
  return JSON.stringify({
    sourceId: "csv-test", lang: "en", currency: "EUR",
    entries: rows.map(([date, amount, category, label, kind], row) => [
      row, date, amount, kind ?? (amount < 0 ? "debit" : "refund"), category, merchantKeyForLabel(label), "",
    ]),
  });
}

function state(rows: Row[], options: { month?: string; budget?: number; rules?: string[]; manual?: Manual[] } = {}) {
  const manual = JSON.stringify({
    sourceId: "manual", lang: "en", currency: "",
    entries: (options.manual ?? []).map(([date, amount, category], row) => [row, date, amount, "debit", category, "", ""]),
  });
  return {
    $ledger: rows.length ? [manual, batch(rows)] : [manual],
    $ledgerMonth: options.month ?? "2026-12",
    $ledgerBudget: options.budget ?? -1,
    $ledgerRules: options.rules ?? [],
    $ledgerDirection: "",
    $ledgerCurrency: "",
  };
}

const view = (rows: Row[], options: Parameters<typeof state>[1] = {}): LedgerView => ledgerView(state(rows, options))!;
const line = (safe: SafeToSpend, kind: SafeLine["kind"]) => safe.lines.find((item) => item.kind === kind)!.cents;
const plan = (id: string, label: string, cents: number, month: string) => JSON.stringify({ id, label, cents, month });

/** budget − spent − bills − planned, floored over the days left, never above the true remainder. */
function identity(safe: SafeToSpend) {
  const remaining = line(safe, "budget") - line(safe, "spent") - line(safe, "bills") - line(safe, "planned");
  const days = line(safe, "days");
  expect(safe.daysLeft).toBe(days);
  if (safe.state === "ok") {
    expect(safe.allowanceCents).toBe(Math.floor(remaining / days));
    expect(safe.allowanceCents * days).toBeLessThanOrEqual(remaining);
  }
  if (safe.state === "over") {
    expect(safe.allowanceCents).toBe(0);
    expect(safe.overCents).toBe(-remaining);
  }
  expect(safe.allowanceCents).toBeGreaterThanOrEqual(0);
  expect(Number.isSafeInteger(safe.allowanceCents)).toBe(true);
  expect(safe.leftTodayCents).toBe(safe.allowanceCents - safe.spentTodayCents);
  return remaining;
}

const nov: Row[] = [
  ["2026-11-01", -80000, "housing", "Rent"],
  ["2026-11-17", -1299, "subscriptions", "Streaming"],
  ["2026-11-22", -2900, "bills", "Phone plan"],
];

describe("safe to spend — adversarial", () => {
  it("last day of the month: one day left, whole remainder available", () => {
    const safe = safeToSpend(view([...nov, ["2026-12-01", -80000, "housing", "Rent"], ["2026-12-30", -1001, "dining", "Cafe"]],
      { budget: 100000 }), [], [], "2026-12-31");
    expect(safe.daysLeft).toBe(1);
    expect(identity(safe)).toBe(100000 - 81001 - 4199);
    expect(safe.allowanceCents).toBe(14800);
  });

  it("Feb 29 2028: Jan 31 bill clamps to day 29, leap day counted", () => {
    const jan: Row[] = [["2028-01-31", -5000, "bills", "Power"], ["2028-01-10", -900, "groceries", "Market"]];
    const feb: Row[] = [["2028-02-03", -700, "groceries", "Market"]];
    const v = view([...jan, ...feb], { month: "2028-02", budget: 30000 });
    expect(daysInMonth("2028-02")).toBe(29);
    const safe = safeToSpend(v, [], [], "2028-02-29");
    expect(safe.bills.map((bill) => bill.day)).toEqual([29]);
    expect(safe.daysLeft).toBe(1);
    expect(identity(safe)).toBe(30000 - 700 - 5000);
    expect(safeToSpend(v, [], [], "2027-02-29").state).toBe("pending");
    const nonLeap = view([["2027-01-31", -5000, "bills", "Power"], ["2027-02-01", -1, "groceries", "Market"]], { month: "2027-02", budget: 1 });
    expect(expectedBills(nonLeap, "2027-02-10", []).map((bill) => bill.day)).toEqual([28]);
  });

  it("today after the selected month: pastMonth, no allowance, no today spend", () => {
    const safe = safeToSpend(view([...nov, ["2026-12-05", -1000, "dining", "Cafe"]], { budget: 50000 }), [], [], "2027-01-03");
    expect(safe).toMatchObject({ state: "pastMonth", allowanceCents: 0, leftTodayCents: 0, spentTodayCents: 0, daysLeft: 0 });
  });

  it("today before the selected month: futureMonth uses the full month and counts plans", () => {
    const safe = safeToSpend(view([...nov, ["2026-12-05", -1000, "dining", "Cafe"]], { budget: 50000 }),
      [plan("p-1", "Gift", 3100, "2026-12")], [], "2026-11-20");
    expect(safe.state).toBe("futureMonth");
    expect(safe.daysLeft).toBe(31);
    expect(safe.spentTodayCents).toBe(0);
    identity(safe);
    expect(line(safe, "spent")).toBe(0);
    expect(safe.allowanceCents).toBe(Math.max(0, Math.floor((50000 - line(safe, "bills") - 3100) / 31)));
    expect(safe.overCents).toBe(84199 + 3100 - 50000);
  });

  it("bill exactly −10 % and +10 % count as paid; 10.01 % does not", () => {
    const prev: Row[] = [["2026-11-05", -10000, "bills", "Power"], ["2026-11-06", -10000, "bills", "Water"]];
    const exact = view([...prev, ["2026-12-05", -11000, "bills", "Power"], ["2026-12-05", -9000, "bills", "Water"]], { budget: 1 });
    expect(expectedBills(exact, "2026-12-10", [])).toEqual([]);
    const off = view([...prev, ["2026-12-05", -11001, "bills", "Power"], ["2026-12-05", -8999, "bills", "Water"]], { budget: 1 });
    expect(expectedBills(off, "2026-12-10", []).map((bill) => bill.cents)).toEqual([10000, 10000]);
  });

  it("two bills from one merchant last month: one paid leaves exactly one expected", () => {
    const prev: Row[] = [["2026-11-03", -2900, "bills", "Phone"], ["2026-11-20", -2900, "bills", "Phone"]];
    const one = view([...prev, ["2026-12-02", -2900, "bills", "Phone"]], { budget: 100000 });
    const bills = expectedBills(one, "2026-12-10", []);
    expect(bills.map((bill) => [bill.day, bill.cents])).toEqual([[20, 2900]]);
    const two = view([["2026-11-03", -2900, "bills", "Phone"], ["2026-12-02", -2900, "bills", "Phone"], ["2026-12-04", -2900, "bills", "Phone"]],
      { budget: 100000 });
    expect(expectedBills(two, "2026-12-10", [])).toEqual([]);
  });

  it("a bill paid today must not raise today's allowance", () => {
    const base: Row[] = [...nov, ["2026-12-01", -80000, "housing", "Rent"]];
    const before = safeToSpend(view(base, { budget: 120000 }), [], [], "2026-12-14");
    const paid = safeToSpend(view([...base, ["2026-12-14", -2900, "bills", "Phone plan"]], { budget: 120000 }), [], [], "2026-12-14");
    // The phone bill was reserved in the morning: paying it eats neither the allowance nor what is left today.
    expect(paid.spentTodayCents).toBe(0);
    expect(paid.allowanceCents).toBe(before.allowanceCents);
    expect(paid.leftTodayCents).toBe(before.leftTodayCents);
    const coffee = safeToSpend(view([...base, ["2026-12-14", -2900, "bills", "Phone plan"], ["2026-12-14", -450, "dining", "Cafe"]],
      { budget: 120000 }), [], [], "2026-12-14");
    expect(coffee.spentTodayCents).toBe(450);
  });

  it("refund larger than spending: lines still sum, allowance floored", () => {
    const safe = safeToSpend(view([["2026-12-02", -1000, "groceries", "Market"], ["2026-12-03", 5000, "groceries", "Market", "refund"]],
      { budget: 10000 }), [], [], "2026-12-14");
    expect(line(safe, "spent")).toBe(-4000);
    expect(identity(safe)).toBe(14000);
    expect(safe.allowanceCents).toBe(Math.floor(14000 / 18));
  });

  it("transfers, Exclude rules and credits never count", () => {
    const rows: Row[] = [["2026-12-02", -1000, "groceries", "Market"], ["2026-12-03", -50000, "transfer", "Savings"],
      ["2026-12-04", -7000, "dining", "Cafe"], ["2026-12-05", 90000, "groceries", "Salary", "credit"]];
    const safe = safeToSpend(view(rows, { budget: 10000, rules: ["csv-test.2=transfer"] }), [], [], "2026-12-14");
    expect(line(safe, "spent")).toBe(1000);
    identity(safe);
  });

  it("budget 0 is a real budget; bills push it over without a negative allowance", () => {
    const zero = safeToSpend(view([["2026-12-02", -1, "groceries", "Market"]], { budget: 0 }), [], [], "2026-12-14");
    expect(zero).toMatchObject({ state: "over", allowanceCents: 0, overCents: 1 });
    identity(zero);
    const withBills = safeToSpend(view([...nov, ["2026-12-01", -100, "groceries", "Market"]], { budget: 0 }), [], [], "2026-12-14");
    expect(withBills.state).toBe("over");
    expect(withBills.overCents).toBe(100 + 80000 + 1299 + 2900);
    identity(withBills);
  });

  it("budget smaller than spent: over, overCents exact, leftToday = −spentToday", () => {
    const safe = safeToSpend(view([["2026-12-02", -6000, "groceries", "Market"], ["2026-12-14", -333, "dining", "Cafe"]],
      { budget: 5000 }), [], [], "2026-12-14");
    expect(safe).toMatchObject({ state: "over", allowanceCents: 0, overCents: 1000, leftTodayCents: -333 });
  });

  it("budget at MAX_SAFE_INTEGER with a net refund never overstates", () => {
    const safe = safeToSpend(view([["2026-12-02", -1, "groceries", "Market"], ["2026-12-03", 5, "groceries", "Market", "refund"]],
      { budget: Number.MAX_SAFE_INTEGER }), [], [], "2026-12-31");
    // True remainder is 2^53 + 3 cents; one day left.
    expect(BigInt(safe.allowanceCents)).toBeLessThanOrEqual(BigInt(Number.MAX_SAFE_INTEGER) + 4n);
    expect(Number.isSafeInteger(safe.allowanceCents)).toBe(true);
  });

  it("huge but valid amounts stay exact", () => {
    const rows: Row[] = [["2026-11-05", -100_000_000_000, "housing", "Castle"], ["2026-12-02", -99_999_999_999, "groceries", "Market"]];
    const plans = Array.from({ length: 20 }, (_, index) => plan(`p-${index}`, "Big", 100_000_000_000, "2026-12"));
    const safe = safeToSpend(view(rows, { budget: Number.MAX_SAFE_INTEGER }), plans, [], "2026-12-14");
    expect(line(safe, "planned")).toBe(2_000_000_000_000);
    expect(identity(safe)).toBe(Number.MAX_SAFE_INTEGER - 99_999_999_999 - 100_000_000_000 - 2_000_000_000_000);
  });

  it("rounding: odd remainders floor and lines sum exactly", () => {
    for (const today of ["2026-12-01", "2026-12-07", "2026-12-13", "2026-12-29"]) {
      const safe = safeToSpend(view([...nov, ["2026-12-01", -333, "dining", "Cafe"], ["2026-12-03", -777, "groceries", "Market"]],
        { budget: 99997 }), [plan("p-1", "Odd", 101, "2026-12")], [], today);
      const remaining = identity(safe);
      expect(remaining - safe.allowanceCents * safe.daysLeft).toBeLessThan(safe.daysLeft);
    }
  });

  it("plans: prototype keys, 21 items, bad months, negative and oversized amounts", () => {
    const raw = [
      '{"__proto__":{"cents":5,"label":"x","month":"2026-12","id":"evil"}}',
      '{"id":"__proto__","label":"Proto","cents":10,"month":"2026-12"}',
      '{"id":"constructor","label":"Ctor","cents":10,"month":"2026-12","__proto__":{"polluted":true}}',
      plan("bad-month", "X", 1, "2026-13"), plan("neg", "X", -1, "2026-12"), plan("big", "X", 100_000_000_001, "2026-12"),
      plan("float", "X", 1.5, "2026-12"), "not json", JSON.stringify([1]),
      ...Array.from({ length: 21 }, (_, index) => plan(`q-${index}`, "Item", 1, "2026-12")),
    ];
    const plans = readPlans(raw);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(plans.length).toBe(20);
    expect(plans.every((item) => Object.getPrototypeOf(item) === Object.prototype)).toBe(true);
    expect(plans.map((item) => item.id).slice(0, 2)).toEqual(["__proto__", "constructor"]);
    expect(plans.some((item) => ["evil", "bad-month", "neg", "big", "float"].includes(item.id))).toBe(false);
    expect(addPlan(writePlans(plans), "More", 1, "2026-12")).toHaveLength(20);
    expect(movePlan(writePlans(plans), "q-0", "2026-13")).toEqual(writePlans(plans));
  });

  it("movePlan across Dec → Jan shows up as next month, not this month", () => {
    const moved = movePlan([plan("p-1", "Ski", 40000, "2026-12")], "p-1", "2027-01");
    const safe = safeToSpend(view([["2026-12-02", -1000, "groceries", "Market"]], { budget: 100000 }), moved, [], "2026-12-14");
    expect(line(safe, "planned")).toBe(0);
    expect(safe.nextMonthPlans.map((item) => item.month)).toEqual(["2027-01"]);
  });

  it("ignore-bill rule containing '=' hides the bill and never changes categories", () => {
    const key = merchantKeyForLabel("Phone plan");
    const rules = [`ignore-bill:${key}=transfer`, `ignore-bill:${key}`, `ignore-bill:csv-test.0=transfer`];
    expect(ignoredBillKeys(rules).has(key)).toBe(true);
    const v = view([...nov, ["2026-12-01", -80000, "housing", "Rent"]], { budget: 120000, rules });
    const plain = view([...nov, ["2026-12-01", -80000, "housing", "Rent"]], { budget: 120000 });
    expect(v.groups.map((group) => [group.category, group.net])).toEqual(plain.groups.map((group) => [group.category, group.net]));
    expect(v.previousRows.every((row) => !row.corrected)).toBe(true);
    const safe = safeToSpend(v, [], rules, "2026-12-14");
    expect(safe.bills.find((bill) => bill.key === key)?.ignored).toBe(true);
    expect(line(safe, "bills")).toBe(1299);
    identity(safe);
  });

  it("duplicate manual vs imported debit is pending with no figure", () => {
    const v = view([["2026-12-05", -2450, "groceries", "Market"]], { budget: 50000, manual: [["2026-12-05", -2450, "groceries"]] });
    expect(v.pending).not.toBeNull();
    const safe = safeToSpend(v, [], [], "2026-12-14");
    expect(safe).toMatchObject({ state: "pending", allowanceCents: 0 });
    expect(safe.leftTodayCents).toBe(0);
  });

  it("noBudget suggests previous net rounded up to the next 10 units", () => {
    const safe = safeToSpend(view([...nov, ["2026-12-02", -100, "groceries", "Market"]]), [], [], "2026-12-14");
    expect(safe.state).toBe("noBudget");
    expect(safe.suggestedBudgetCents).toBe(85000);
    expect(safe.allowanceCents).toBe(0);
  });
});
