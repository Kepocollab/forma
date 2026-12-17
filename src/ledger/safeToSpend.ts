import { changeMonth } from "./manual";
import type { LedgerView } from "./model";
import { readPlans } from "./plans";
import { daysInMonth, expectedBills } from "./recurring";
import type { LedgerPlan, SafeLine, SafeState, SafeToSpend } from "./safeTypes";

const DATE = /^([1-9]\d{3})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

function clock(today: string) {
  const match = DATE.exec(today);
  const year = match?.[1];
  const index = match?.[2];
  const day = Number(match?.[3]);
  if (!year || !index) return null;
  const month = `${year}-${index}`;
  return day >= 1 && day <= daysInMonth(month) ? { month, day } : null;
}

function cumulative(daily: readonly number[], day: number) {
  if (day <= 0 || !daily.length) return 0;
  return daily[Math.min(day, daily.length - 1)] ?? 0;
}

function sum(plans: readonly LedgerPlan[]) {
  return plans.reduce((total, plan) => total + plan.cents, 0);
}

function resolveState(view: LedgerView, today: { month: string } | null, remaining: number): SafeState {
  if (!today || !MONTH.test(view.month)) return "pending";
  if (view.pending || view.net === null) return "pending";
  if (view.month < today.month) return "pastMonth";
  if (view.month > today.month) return view.budget < 0 ? "noBudget" : "futureMonth";
  if (view.empty && view.budget < 0) return "empty";
  if (view.budget < 0) return "noBudget";
  return remaining < 0 ? "over" : "ok";
}

/**
 * What a person can still spend today without breaking the month: the morning balance,
 * minus bills still expected and purchases already planned, divided by the days left.
 */
export function safeToSpend(view: LedgerView, plansRaw: unknown, ignoredBills: readonly string[], today: string): SafeToSpend {
  const plans = readPlans(plansRaw);
  const monthPlans = plans.filter((plan) => plan.month === view.month);
  const nextMonthPlans = plans.filter((plan) => plan.month === changeMonth(view.month, 1));
  const bills = expectedBills(view, today, ignoredBills);
  const billCents = bills.reduce((total, bill) => bill.ignored ? total : total + bill.cents, 0);
  const billCount = bills.filter((bill) => !bill.ignored).length;
  const plannedCents = sum(monthPlans);
  const budgetCents = view.budget >= 0 ? view.budget : 0;
  const time = clock(today);
  const lastDay = MONTH.test(view.month) ? daysInMonth(view.month) : 0;
  const rows = view.groups.flatMap((group) => group.entries);

  let daysLeft = 0;
  let spentBeforeCents = 0;
  let spentTodayCents = 0;
  let spentCount = 0;
  if (time && time.month === view.month) {
    daysLeft = lastDay - time.day + 1;
    spentBeforeCents = cumulative(view.daily, time.day - 1);
    spentTodayCents = cumulative(view.daily, time.day) - spentBeforeCents;
    // A bill paid today was already reserved in the morning allowance: don't count it twice.
    const expected = new Set(bills.filter((bill) => !bill.ignored).map((bill) => bill.merchant));
    for (const row of rows) {
      if (row.date === today && row.amount < 0 && expected.has(row.merchant)) spentTodayCents += row.amount;
    }
    spentCount = rows.filter((row) => row.date < today).length;
  } else if (time && time.month > view.month) {
    spentBeforeCents = cumulative(view.daily, lastDay);
    spentCount = rows.length;
  } else if (time) {
    daysLeft = lastDay;
  }

  // Clamp so floating point never rounds an absurd budget up by a cent.
  const remaining = Math.min(Number.MAX_SAFE_INTEGER, budgetCents - spentBeforeCents - billCents - plannedCents);
  const state = resolveState(view, time, remaining);
  const computed = state === "ok" || state === "over" || state === "futureMonth";
  const allowanceCents = computed ? Math.max(0, Math.floor(remaining / Math.max(daysLeft, 1))) : 0;
  const lines: SafeLine[] = [
    { kind: "budget", cents: budgetCents },
    { kind: "spent", cents: spentBeforeCents, count: spentCount },
    { kind: "bills", cents: billCents, count: billCount },
    { kind: "planned", cents: plannedCents, count: monthPlans.length },
    { kind: "days", cents: daysLeft },
  ];
  const suggested = state === "noBudget" && view.previousNet !== null && view.previousNet > 0
    ? Math.ceil(view.previousNet / 1000) * 1000 : null;
  return {
    state,
    allowanceCents,
    leftTodayCents: allowanceCents - spentTodayCents,
    spentTodayCents,
    daysLeft,
    overCents: remaining < 0 ? -remaining : 0,
    lines,
    suggestedBudgetCents: suggested,
    bills,
    plans: monthPlans,
    nextMonthPlans,
  };
}
