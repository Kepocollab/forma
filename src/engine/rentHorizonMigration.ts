import {
  isRentScenario, parseRentHorizonValue, readCodeLegacyYears, readCodeRentHorizonYears, RENT_HORIZON_DEFAULT,
} from "./rentHorizon";
import { rentHorizonChoices, rentHorizonControl, rentHorizonLabel, rentYearsExpression } from "./rentProgram";
import type { SavedWorkspace } from "./workspaceStore";

const YEARS_STATE = /^[ \t]*\$years[ \t]*=[ \t]*(?:\d+|\$horizon[ \t]*==.*)[ \t]*$/m;
const DERIVED = /^[ \t]*years[ \t]*=[ \t]*\$horizon[ \t]*==.*$/m;
const HORIZON = /^[ \t]*\$horizon[ \t]*=.*$/m;
const PICKER = /^[ \t]*(horizonPick|slYears)\s*=\s*ChoiceBar\("horizon",.*$/m;
const SLIDER = /^[ \t]*slYears\s*=\s*SliderControl\("years",.*$/m;
const STRING_OR_YEARS = /"(?:\\.|[^"\\])*"|(?<![\w$])\$years\b/g;

function restoreSelection(workspace: SavedWorkspace, baked: number | null): number {
  const { code, state } = workspace;
  const saved = parseRentHorizonValue(state.$horizon) ?? parseRentHorizonValue(state.horizon);
  const initial = readCodeRentHorizonYears(code);
  const numeric = parseRentHorizonValue(state.$years) ?? parseRentHorizonValue(state.years);

  // The original slider wrote directly to $years. Later prompts froze a
  // number alongside a stock 10 yr picker. A changed picker (including an
  // exported selection baked into code) is stronger evidence than that number.
  if (initial === null) return saved ?? numeric ?? baked ?? RENT_HORIZON_DEFAULT;
  if (initial === RENT_HORIZON_DEFAULT && (saved === null || saved === initial)) {
    return baked ?? saved ?? numeric ?? initial;
  }
  return saved ?? initial;
}

function upgradeProgram(code: string, selected: number, choices: number[]): string {
  const declaration = `$horizon = "${rentHorizonLabel(selected)}"`;
  const derived = `years = ${rentYearsExpression(choices)}`;
  const hasHorizon = HORIZON.test(code);
  const hasDerived = DERIVED.test(code);
  const lines = [hasHorizon ? "" : declaration, hasDerived ? "" : derived].filter(Boolean);
  return code
    .replace(HORIZON, declaration)
    .replace(DERIVED, derived)
    .replace(YEARS_STATE, lines.join("\n"))
    .replace(SLIDER, `slYears = ${rentHorizonControl(choices)}`)
    .replace(PICKER, `$1 = ${rentHorizonControl(choices)}`)
    .replace(STRING_OR_YEARS, (token) => token === "$years" ? "years" : token);
}

/** Upgrade known catalog layouts on restore, leaving current saves and custom imports intact. */
export function migrateLegacyRentWorkspace(workspace: SavedWorkspace): SavedWorkspace {
  if (!isRentScenario(workspace.scenarioId)) return workspace;
  const { code, state } = workspace;
  const legacy = YEARS_STATE.test(code);
  if (!legacy && !DERIVED.test(code)) return workspace;

  const picker = PICKER.exec(code)?.[0];
  // Imported programs may coincidentally use the same financial fields.
  // Keep their controls writable unless we recognize the catalog binding.
  if (!picker && !SLIDER.test(code) && /^[ \t]*root\s*=/m.test(code)) return workspace;
  const stale = "$years" in state || "years" in state || "horizon" in state;
  if (!legacy && !stale) {
    if (state.$horizon === undefined) return workspace;
    const years = parseRentHorizonValue(state.$horizon);
    if (years && state.$horizon === rentHorizonLabel(years) && picker?.includes(`"${state.$horizon}"`)) return workspace;
  }

  const baked = readCodeLegacyYears(code);
  const selected = restoreSelection(workspace, baked);
  const existing = Array.from((picker ?? "").matchAll(/"(\d+) yr"/g), (match) => Number(match[1]));
  const choices = rentHorizonChoices(...existing, selected, ...(baked === null ? [] : [baked]));
  const next: Record<string, unknown> = { ...state, $horizon: rentHorizonLabel(selected) };
  delete next.$years;
  delete next.years;
  delete next.horizon;
  const upgraded = legacy || !existing.includes(selected) ? upgradeProgram(code, selected, choices) : code;
  if (!stale && upgraded === code && state.$horizon === next.$horizon) return workspace;
  return { ...workspace, code: upgraded, state: next };
}
