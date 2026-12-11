import { createContext, useContext } from "react";
import { formatNumber } from "../../format";

export type BudgetTone = "neutral" | "positive" | "signal" | "warning";

export interface BudgetSliceEntry {
  id: string;
  label: string;
  pct: number;
  tone: BudgetTone;
}

export interface BudgetState {
  total: number;
  unit: string;
  symbol: string;
  slices: BudgetSliceEntry[];
  registerSlice: (entry: BudgetSliceEntry) => void;
  removeSlice: (id: string) => void;
}

/** Live allocation registry shared by BudgetSplit with its slice rows. */
export const BudgetContext = createContext<BudgetState | null>(null);

export function useBudget(): BudgetState | null {
  return useContext(BudgetContext);
}

/** Symbol-prefixed share when a symbol exists, otherwise amount plus unit. */
export function formatShare(amount: number, symbol: string, unit: string): string {
  const value = formatNumber(amount);
  return symbol ? `${symbol}${value}` : `${value}${unit}`;
}

export const budgetToneDot: Record<BudgetTone, string> = {
  neutral: "bg-[var(--accent)]",
  positive: "bg-[var(--positive)]",
  signal: "bg-[var(--signal)]",
  warning: "bg-[var(--warning)]",
};
