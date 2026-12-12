import { resolveProgramState } from "./openuiParser";
import { readRentBuyHorizonYears } from "./rentHorizon";

function numberState(state: Record<string, unknown>, name: string): number | null {
  const value = state[name];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const DEFAULT_INCOME = 5200;
const DEFAULT_RATE = 24;
const DEFAULT_ALLOCATION_CONTRIBUTION = 1250;

/**
 * Carries meaning between chained screens: allocation receives the monthly
 * contribution, the purchase checklist and the matrix keep the selected
 * finalist, cancelled subscriptions / a trip / a down-payment goal raise the
 * savings rate, and a changed allocation contribution flows back as a rate.
 * Source screens without `$income`/`$rate` (subscriptions, travel, rent)
 * fall back to the savings defaults instead of inventing new state symbols.
 */
export function deriveChainedState(
  fromScenarioId: string,
  toScenarioId: string,
  edits: Record<string, unknown>,
  code?: string,
): Record<string, unknown> {
  const derived: Record<string, unknown> = {};
  const state = code ? resolveProgramState(code, edits) : edits;
  const income = numberState(state, "$income");
  const rate = numberState(state, "$rate");
  const effectiveIncome = income !== null && income > 0 ? income : DEFAULT_INCOME;
  const baseRate = rate !== null ? rate : DEFAULT_RATE;

  if (fromScenarioId === "savings" && toScenarioId === "allocation") {
    if (income !== null && rate !== null && income > 0) {
      derived.$contribution = Math.round((income * rate) / 100);
    }
  }

  const laptopPair =
    (fromScenarioId === "laptop" && toScenarioId === "laptop-checklist") ||
    (fromScenarioId === "laptop-checklist" && toScenarioId === "laptop");
  if (laptopPair) {
    const selected = state.$selected;
    if (typeof selected === "string" && selected.length > 0) derived.$selected = selected;
  }

  if (fromScenarioId === "subscriptions" && toScenarioId === "savings") {
    const burn = numberState(state, "$monthlyBurn");
    const cap = numberState(state, "$cap");
    if (burn !== null && cap !== null) {
      const saved = Math.max(0, Math.round(burn - cap));
      if (saved > 0) {
        derived.$rate = clamp(
          Math.round(((effectiveIncome * baseRate) / 100 + saved) / effectiveIncome * 100),
          5,
          60,
        );
      }
    }
  }

  if (fromScenarioId === "travel" && toScenarioId === "savings") {
    const budget = numberState(state, "$budget");
    const days = numberState(state, "$days");
    if (budget !== null && budget > 0 && days !== null && days > 0) {
      const neededRate = (budget / 12 / effectiveIncome) * 100;
      derived.$rate = clamp(Math.round(baseRate + neededRate), 10, 60);
      derived.$months = 12;
    }
  }

  if (fromScenarioId === "rent-vs-buy" && toScenarioId === "savings") {
    const price = numberState(state, "$price");
    const downPct = numberState(state, "$downPct");
    if (price !== null && price > 0 && downPct !== null && downPct > 0) {
      const years = readRentBuyHorizonYears({ state });
      const months = clamp(Math.round(years * 12), 6, 60);
      const downPayment = price * (downPct / 100);
      const neededRate = (downPayment / months / effectiveIncome) * 100;
      derived.$months = months;
      derived.$rate = clamp(Math.round(baseRate + neededRate), 5, 60);
    }
  }

  if (fromScenarioId === "allocation" && toScenarioId === "savings") {
    const contribution = numberState(state, "$contribution");
    if (contribution !== null && contribution > 0 && contribution !== DEFAULT_ALLOCATION_CONTRIBUTION) {
      derived.$rate = clamp(Math.round((contribution / DEFAULT_INCOME) * 100), 5, 60);
    }
  }

  return derived;
}
