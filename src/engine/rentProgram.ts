import { setStringState } from "./codeRewrite";
import type { PromptCurrency } from "./promptNumbers";
import { RENT_HORIZON_DEFAULT } from "./rentHorizon";

const PRESETS = [5, RENT_HORIZON_DEFAULT, 15, 20];

export function rentCurrency(code: string): PromptCurrency {
  const symbol = /^slRent\s*=\s*SliderControl\(.*?,\s*"([€£$])"/m.exec(code)?.[1];
  return symbol === "€" || symbol === "£" ? symbol : "$";
}

export function rentHorizonLabel(years: number): string {
  return `${years} yr`;
}

export function rentHorizonChoices(...extra: number[]): number[] {
  return [...new Set([...PRESETS, ...extra])].sort((a, b) => a - b);
}

export function rentHorizonControl(choices: readonly number[]): string {
  const options = choices.map((years) => JSON.stringify(rentHorizonLabel(years))).join(", ");
  return `ChoiceBar("horizon", "Horizon", $horizon, [${options}])`;
}

/** OpenUI recomputes a derived statement on each edit. A $state initializer runs once. */
export function rentYearsExpression(choices: readonly number[]): string {
  const branches = choices.filter((years) => years !== RENT_HORIZON_DEFAULT);
  return branches.reduceRight((fallback, years, index) => {
    const branch = `$horizon == "${rentHorizonLabel(years)}" ? ${years} : ${fallback}`;
    return index === 0 ? branch : `(${branch})`;
  }, String(RENT_HORIZON_DEFAULT));
}

export function applyRentHorizon(code: string, years: number): string {
  const next = setStringState(code, "horizon", rentHorizonLabel(years));
  if (PRESETS.includes(years)) return next;
  const choices = rentHorizonChoices(years);
  return next
    .replace(/^horizonPick = .*$/m, `horizonPick = ${rentHorizonControl(choices)}`)
    .replace(/^years = .*$/m, `years = ${rentYearsExpression(choices)}`);
}
