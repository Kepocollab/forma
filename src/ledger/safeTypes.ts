/** A purchase planned for a given month, persisted as a JSON string in `$ledgerPlans`. */
export interface LedgerPlan {
  id: string;
  label: string;
  cents: number;
  month: string;
}

/** A bill the previous month paid and the selected month has not seen yet. */
export interface ExpectedBill {
  key: string;
  merchant: string;
  label: string;
  cents: number;
  day: number;
  ignored: boolean;
}

/** Why the safe-to-spend figure is available or not. */
export type SafeState = "ok" | "noBudget" | "over" | "pastMonth" | "futureMonth" | "pending" | "empty";

/** One verifiable line of the equation; `cents` carries the day count for a `days` line. */
export interface SafeLine {
  kind: "budget" | "spent" | "bills" | "planned" | "days";
  cents: number;
  count?: number;
}

/** Everything the safe-to-spend surface needs, in integer cents. */
export interface SafeToSpend {
  state: SafeState;
  allowanceCents: number;
  leftTodayCents: number;
  spentTodayCents: number;
  daysLeft: number;
  overCents: number;
  lines: SafeLine[];
  suggestedBudgetCents: number | null;
  bills: ExpectedBill[];
  plans: LedgerPlan[];
  nextMonthPlans: LedgerPlan[];
}
