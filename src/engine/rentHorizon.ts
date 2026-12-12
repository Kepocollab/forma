export const RENT_HORIZON_DEFAULT = 10;

interface RentHorizonInput {
  code?: string;
  state?: Record<string, unknown>;
}

export function isRentScenario(id: string): boolean {
  return id === "rent-vs-buy" || id === "rent_vs_buy" || id === "rentvsbuy";
}

/** Old saves may contain an integer, a digit string or a ChoiceBar label. */
export function parseRentHorizonValue(value: unknown): number | null {
  const digits = typeof value === "string" ? /^(\d+)(?:\s+yr)?$/i.exec(value.trim())?.[1] : undefined;
  const years = typeof value === "number" ? value : Number(digits);
  return Number.isInteger(years) && years >= 1 && years <= 40 ? years : null;
}

// Match whole literal declarations only. Copy and derived expressions can
// contain the same tokens, and patches can redeclare a previous default.
const HORIZON = /^[ \t]*\$horizon[ \t]*=[ \t]*(?:"([^"\r\n]*)"|(\d+))[ \t]*$/gm;
const LEGACY_YEARS = /^[ \t]*\$years[ \t]*=[ \t]*(\d+)[ \t]*$/gm;

function lastLiteral(code: string, pattern: RegExp): number | null {
  let years: number | null = null;
  for (const match of code.matchAll(pattern)) {
    years = parseRentHorizonValue(match[1] ?? match[2]) ?? years;
  }
  return years;
}

export const readCodeRentHorizonYears = (code: string) => lastLiteral(code, HORIZON);
export const readCodeLegacyYears = (code: string) => lastLiteral(code, LEGACY_YEARS);

export function readRentBuyHorizonYears({ state = {}, code = "" }: RentHorizonInput): number {
  const selected = parseRentHorizonValue(state.$horizon) ?? parseRentHorizonValue(state.horizon);
  if (selected !== null) return selected;
  // An invalid saved label falls through the chart's expression to 10.
  if (state.$horizon === undefined && state.horizon === undefined) {
    const initial = readCodeRentHorizonYears(code);
    if (initial !== null) return initial;
  }
  return parseRentHorizonValue(state.$years) ?? parseRentHorizonValue(state.years)
    ?? readCodeLegacyYears(code) ?? RENT_HORIZON_DEFAULT;
}
