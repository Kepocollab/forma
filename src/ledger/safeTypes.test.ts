import { describe, expect, it } from "vitest";
import type { ExpectedBill, LedgerPlan, SafeLine, SafeState, SafeToSpend } from "./safeTypes";

const states: SafeState[] = ["ok", "noBudget", "over", "pastMonth", "futureMonth", "pending", "empty"];
const kinds: SafeLine["kind"][] = ["budget", "spent", "bills", "planned", "days"];

const bill: ExpectedBill = { key: "k", merchant: "k", label: "Bills", cents: 100, day: 1, ignored: false };
const plan: LedgerPlan = { id: "p-1", label: "Gift", cents: 4000, month: "2026-12" };
const safe: SafeToSpend = {
  state: "ok",
  allowanceCents: 1000,
  leftTodayCents: 500,
  spentTodayCents: 500,
  daysLeft: 10,
  overCents: 0,
  lines: kinds.map((kind) => ({ kind, cents: 0 })),
  suggestedBudgetCents: null,
  bills: [bill],
  plans: [plan],
  nextMonthPlans: [],
};

describe("safe-to-spend contract", () => {
  it("keeps one closed state set and one line per equation term", () => {
    expect(new Set(states).size).toBe(states.length);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(safe.lines.map((item) => item.kind)).toEqual(kinds);
    expect(safe.lines.every((item) => Number.isInteger(item.cents))).toBe(true);
  });

  it("describes a bill and a plan with integer cents and a month key", () => {
    expect(Number.isInteger(bill.cents)).toBe(true);
    expect(bill.day).toBe(1);
    expect(Number.isInteger(plan.cents)).toBe(true);
    expect(plan.month).toMatch(/^\d{4}-\d{2}$/);
  });
});
