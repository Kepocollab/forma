import { describe, expect, it } from "vitest";
import { merchantKeyForLabel, type Category } from "./classify";
import { ledgerView } from "./model";
import { movePlan } from "./plans";
import { buildEmptyLedger } from "./program";
import { safeToSpend } from "./safeToSpend";
import type { SafeLine, SafeToSpend } from "./safeTypes";

type Kind = "debit" | "refund" | "credit" | "unknown";
type Row = [string, number, Category, string, Kind?];

function batch(rows: Row[], lang: "fr" | "en" = "en") {
  return JSON.stringify({
    sourceId: "csv-test", lang, currency: "EUR",
    entries: rows.map(([date, amount, category, label, kind], row) => [
      row, date, amount, kind ?? (amount < 0 ? "debit" : "refund"), category, merchantKeyForLabel(label), "",
    ]),
  });
}

function state(rows: Row[], options: { month?: string; budget?: number; rules?: string[] } = {}) {
  const manual = JSON.stringify({ sourceId: "manual", lang: "en", currency: "", entries: [] });
  return {
    $ledger: [manual, batch(rows)],
    $ledgerMonth: options.month ?? "2026-12",
    $ledgerBudget: options.budget ?? -1,
    $ledgerRules: options.rules ?? [],
    $ledgerDirection: "",
    $ledgerCurrency: "",
  };
}

const nov: Row[] = [
  ["2026-11-01", -80000, "housing", "Rent"],
  ["2026-11-09", -4500, "groceries", "Market"],
  ["2026-11-17", -1299, "subscriptions", "Streaming"],
  ["2026-11-22", -2900, "bills", "Phone plan"],
  ["2026-11-05", -20000, "transfer", "Savings"],
];
const dec: Row[] = [
  ["2026-12-01", -80000, "housing", "Rent"],
  ["2026-12-02", -4000, "groceries", "Market"],
  ["2026-12-14", -7500, "dining", "Cafe"],
];
const plan = (id: string, label: string, cents: number, month: string) => JSON.stringify({ id, label, cents, month });
const line = (safe: SafeToSpend, kind: SafeLine["kind"]) => safe.lines.find((item) => item.kind === kind)!;

describe("safe to spend", () => {
  it("divides the morning balance over the days left, today included, and reports today", () => {
    const view = ledgerView(state([...nov, ...dec], { budget: 120000 }))!;
    const safe = safeToSpend(view, [], [], "2026-12-14");
    expect(safe).toMatchObject({
      state: "ok", allowanceCents: 1766, spentTodayCents: 7500, leftTodayCents: -5734, daysLeft: 18, overCents: 0,
    });
    expect(line(safe, "budget").cents).toBe(120000);
    expect(line(safe, "spent").cents).toBe(84000);
    expect(line(safe, "spent").count).toBe(2);
    expect(line(safe, "bills").cents).toBe(4199);
    expect(line(safe, "bills").count).toBe(2);
    expect(line(safe, "planned").cents).toBe(0);
    expect(line(safe, "days").cents).toBe(18);
    expect(line(safe, "budget").cents - line(safe, "spent").cents - line(safe, "bills").cents - line(safe, "planned").cents)
      .toBe(31801);
    expect(safe.allowanceCents * 18).toBeLessThanOrEqual(31801);
    expect((safe.allowanceCents + 1) * 18).toBeGreaterThan(31801);
    expect(safe.bills.map((bill) => bill.cents)).toEqual([1299, 2900]);
    expect(safe.suggestedBudgetCents).toBeNull();
  });

  it("leaves the allowance untouched when more is spent today", () => {
    const before = safeToSpend(ledgerView(state([...nov, ...dec], { budget: 120000 }))!, [], [], "2026-12-14");
    const spent = [...dec, ["2026-12-14", -2000, "dining", "Lunch"]] as Row[];
    const after = safeToSpend(ledgerView(state([...nov, ...spent], { budget: 120000 }))!, [], [], "2026-12-14");
    expect(after.allowanceCents).toBe(before.allowanceCents);
    expect(after.spentTodayCents).toBe(9500);
    expect(after.leftTodayCents).toBe(-7734);
  });

  it("lets refunds reduce the morning balance while transfers and credits never count", () => {
    const refund = [...dec, ["2026-12-10", 1000, "groceries", "Market", "refund"]] as Row[];
    const credited = safeToSpend(ledgerView(state([...nov, ...refund], { budget: 120000 }))!, [], [], "2026-12-14");
    expect(line(credited, "spent").cents).toBe(83000);
    expect(credited.allowanceCents).toBe(1822);
    const extra = ["2026-12-05", -2500, "dining", "Cafe"] as Row;
    const noise = [
      ["2026-12-03", -9999, "transfer", "Savings"],
      ["2026-12-04", 50000, "other", "Employer", "credit"],
      extra,
    ] as Row[];
    const withNoise = safeToSpend(ledgerView(state([...nov, ...dec, ...noise], { budget: 120000 }))!, [], [], "2026-12-14");
    const clean = safeToSpend(ledgerView(state([...nov, ...dec, extra], { budget: 120000 }))!, [], [], "2026-12-14");
    expect(withNoise).toEqual(clean);
  });

  it("never overstates: a remainder smaller than a day yields a zero allowance", () => {
    const view = ledgerView(state([...nov, ...dec], { budget: 88205 }))!;
    expect(safeToSpend(view, [], [], "2026-12-14")).toMatchObject({
      state: "ok", allowanceCents: 0, leftTodayCents: -7500, overCents: 0,
    });
  });

  it("reports an over-budget month with the exact excess and no allowance", () => {
    const view = ledgerView(state([...nov, ...dec], { budget: 80000 }))!;
    expect(safeToSpend(view, [], [], "2026-12-14")).toMatchObject({
      state: "over", allowanceCents: 0, overCents: 8199, leftTodayCents: -7500,
    });
  });

  it("suggests a budget from the previous month when the current one is missing", () => {
    const view = ledgerView(state([...nov, ...dec]))!;
    const safe = safeToSpend(view, [], [], "2026-12-14");
    expect(safe.state).toBe("noBudget");
    expect(safe.suggestedBudgetCents).toBe(89000);
    expect(safe.allowanceCents).toBe(0);
  });

  it("reports empty, pending and closed months instead of inventing a figure", () => {
    const empty = ledgerView(buildEmptyLedger("en", new Date(2026, 11, 12)).initialState)!;
    expect(safeToSpend(empty, [], [], "2026-12-14")).toMatchObject({
      state: "empty", allowanceCents: 0, daysLeft: 18, suggestedBudgetCents: null,
    });
    const pending = {
      $ledger: [JSON.stringify({
        sourceId: "csv-u", lang: "en", currency: "EUR",
        entries: [[0, "2026-12-02", 500, "unknown", "other", "", ""]],
      })],
      $ledgerMonth: "2026-12",
    };
    expect(ledgerView(pending)!.net).toBeNull();
    expect(safeToSpend(ledgerView(pending)!, [], [], "2026-12-14").state).toBe("pending");
    expect(safeToSpend(ledgerView(state([...nov, ...dec], { budget: 120000 }))!, [], [], "2026-02-30").state).toBe("pending");
    const past = safeToSpend(ledgerView(state([...nov, ...dec], { month: "2026-11", budget: 100000 }))!, [], [], "2026-12-14");
    expect(past).toMatchObject({ state: "pastMonth", allowanceCents: 0, daysLeft: 0, leftTodayCents: 0 });
    expect(line(past, "spent").cents).toBe(88699);
  });

  it("plans the next month without spending today's money and carries plans across January", () => {
    const plans = [plan("p-1", "Train", 5000, "2027-01"), plan("p-2", "Gift", 4000, "2026-12")];
    const december = safeToSpend(ledgerView(state([...nov, ...dec], { budget: 120000 }))!, plans, [], "2026-12-14");
    expect(december.plans.map((item) => item.id)).toEqual(["p-2"]);
    expect(december.nextMonthPlans.map((item) => item.id)).toEqual(["p-1"]);
    expect(december.allowanceCents).toBe(1544);
    const january = ledgerView(state([...nov, ...dec], { month: "2027-01", budget: 120000 }))!;
    const future = safeToSpend(january, plans, [], "2026-12-14");
    expect(future).toMatchObject({ state: "futureMonth", daysLeft: 31, allowanceCents: 1129, spentTodayCents: 0 });
    expect(future.bills.map((bill) => bill.cents)).toEqual([80000]);
    expect(future.plans.map((item) => item.id)).toEqual(["p-1"]);
    expect(future.nextMonthPlans).toEqual([]);
    expect(safeToSpend(january, movePlan(plans, "p-2", "2027-01"), [], "2026-12-14").allowanceCents).toBe(1000);
    expect(safeToSpend(ledgerView(state([...nov, ...dec], { month: "2027-01" }))!, plans, [], "2026-12-14").state)
      .toBe("noBudget");
  });

  it("keeps one day at the end of the month and counts a leap February in full", () => {
    const last = safeToSpend(ledgerView(state([...nov, ...dec], { budget: 120000 }))!, [], [], "2026-12-31");
    expect(last).toMatchObject({ state: "ok", daysLeft: 1, spentTodayCents: 0, allowanceCents: 24301 });
    expect(line(last, "spent").cents).toBe(91500);
    const january: Row[] = [["2028-01-31", -1299, "subscriptions", "Streaming"]];
    const february: Row[] = [["2028-02-05", -4000, "groceries", "Market"]];
    const leap = safeToSpend(ledgerView(state([...january, ...february], { month: "2028-02", budget: 100000 }))!, [], [], "2028-02-10");
    expect(leap).toMatchObject({ state: "ok", daysLeft: 20 });
    expect(leap.bills).toMatchObject([{ cents: 1299, day: 29 }]);
    expect(leap.allowanceCents).toBe(4735);
  });

  it("subtracts only the bills that are not ignored", () => {
    const view = ledgerView(state([...nov, ...dec], { budget: 120000 }))!;
    const streaming = `ignore-bill:${merchantKeyForLabel("Streaming")}`;
    const safe = safeToSpend(view, [], [streaming], "2026-12-14");
    expect(safe.bills.map((bill) => [bill.ignored, bill.cents])).toEqual([[true, 1299], [false, 2900]]);
    expect(line(safe, "bills").cents).toBe(2900);
    expect(safe.allowanceCents).toBe(1838);
  });

  it("stays under the CI budget for 2,000 entries", () => {
    const rows: Row[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const day = String((i % 28) + 1).padStart(2, "0");
      const category: Category = i % 5 ? "groceries" : "subscriptions";
      rows.push([`2026-11-${day}`, -(100 + i), category, `${i % 5 ? "Market" : "Plan"} ${i % 20}`]);
      const december = String((i % 14) + 1).padStart(2, "0");
      rows.push([`2026-12-${december}`, -(200 + i), i % 3 ? "dining" : "groceries", `Cafe ${i % 25}`]);
    }
    const view = ledgerView(state(rows, { budget: 5000000 }))!;
    safeToSpend(view, [], [], "2026-12-14");
    const start = performance.now();
    for (let i = 0; i < 10; i += 1) safeToSpend(view, [], [], "2026-12-14");
    expect((performance.now() - start) / 10).toBeLessThan(50);
  });

  it("starts an empty personal ledger in the browser region currency, not the UI language", () => {
    const fresh = buildEmptyLedger("en", new Date(2026, 11, 12)).initialState;
    expect(ledgerView(fresh, undefined, ["en-FR"])?.currency).toBe("EUR");
    expect(ledgerView(fresh, undefined, ["en-US"])?.currency).toBe("USD");
    expect(ledgerView({ ...fresh, $ledgerCurrency: "GBP" })?.currency).toBe("GBP");
    const named = ledgerView({ ...state([...nov], { month: "2026-11" }), $ledgerCurrency: "USD" })!;
    expect(named.currency).toBe("EUR");
  });
});
