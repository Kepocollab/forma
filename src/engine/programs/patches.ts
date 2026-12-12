import { rentVsBuyProgram } from "./rentVsBuy";
import { subscriptionsProgram } from "./subscriptions";

export const savingsStressPatch = `mBalance = MetricTile("Balance in " + $months + " months", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months)), "8.5% stress yield", "positive")
mRunway = MetricTile("Runway covered", @Round(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months) / 3900, 1) + " mo", "At $3,900/mo spend", "neutral")
chart = ProjectionChart("Stress-test (8.5% yield) vs 6.5% base", @CompoundSeries(@MonthlyAmount($income, $rate), 8.5, $months), $months + " months", null, @CompoundSeries(@MonthlyAmount($income, $rate), 6.5, $months), "$")
`;

export const laptopBudgetPatch = `$selected = "air-m4"
header = SurfaceHeader("Laptop & Gear Decision Matrix", "Cap: $1,500", "Copy shortlist", @CopySummary("Shortlist", "MacBook Air 14 leads on battery and silence."))
board = WeightedMatrix("Finalists under $1,500", $selected, [wBattery, wValue, wPortability], [rowAir, rowX1, rowFramework])
rowX1 = MatrixCandidate("x1-carbon", "ThinkPad X1 (Refurb)", @FormatCurrency(1389), [82, 88, 95], "Certified refurb under $1,500 cap", "1-year refurbished warranty", "Under cap", @Set($selected, "x1-carbon"))
`;

export const sprintProtectPatch = `header = SurfaceHeader("Weekly Deep-Work Sprint Planner", "Mornings only", "Copy sprint", @CopySummary("Sprint plan", $mode + " mode, " + $focus + " deep-work hours."))
m2 = TimelineItem("batching", "Wed–Thu", "Keep afternoons meeting-free", "No batching window", $c2, "Protected calendar")
m3 = TimelineItem("shipping", "Thursday", "Ship the slice by Thursday noon", "Mornings-only deadline", $c3, "Early release")
`;

export const travelCutPatch = `$budget = 3060
$pFlights = 30
$pStay = 30
`;

export const rentStressPatch = `$rateMode = "8.0%"
`;

export const subTrimPatch = `$cutPct = 20
trim = SliderControl("cutPct", "Simulated reduction", $cutPct, 0, 100, 1, null, "%")
`;

// Saved examples keep their original inputs and any extra rows. Upgrade only
// the statements behind the old actions, never replace a user's whole tool.
function legacyAuditPatch(code: string): string {
  const symbol = /^slBurn\s*=\s*SliderControl\(.*?,\s*"([€£$])"/m.exec(code)?.[1] ?? "$";
  // Keep the exact same cent calculations as a new audit, without adding
  // a category selector or replacing any custom rows on an older surface.
  const formula = subscriptionsProgram.code.split("\n")
    .filter(line => /^(baseCents|capCents|projectedCents|gap|gapCents|projectedText|gapText|mGap) = /.test(line))
    .map(line => line.replace("$cutPct * share", "$cutPct * 100").replace(/^mGap = /, "mSave = "));
  const inputs = code.split("\n").filter(line => /^sl(?:Burn|Cap)\s*=\s*SliderControl\(/.test(line))
    .map(line => line.replace(/(\$(?:monthlyBurn|cap),\s*[\d.]+,\s*[\d.]+,\s*)[\d.]+,/, (_, input) => input + "0.01,"));
  return [
    "$cutPct = 20",
    ...inputs,
    ...formula,
    'mAnnual = MetricTile("Projected / mo", projectedText, "Simulation only", "neutral")',
    'aSavings = ActionButton("Reset simulation", "secondary", @Set($cutPct, 0))',
    'aTrim = ActionButton("Try a 20% reduction", "primary", @Set($cutPct, 20))',
  ].join("\n").replaceAll('"$"', '"' + symbol + '"');
}

function legacyRentPatch(code: string): string {
  const controls = rentVsBuyProgram.code.split("\n").filter(line => /^(growth|rateChoice|chart) = /.test(line));
  const patch = [
    rentStressPatch.trim(),
    ...controls,
    'mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), growth, years * 12) - @Round($price * 0.05, 0), "$"), "5% closing costs", "neutral")',
    'aStress = ActionButton("Reset rate", "secondary", @Set($rateMode, "6.5%"))',
  ].join("\n");
  return /^\$years\s*=/m.test(code) ? patch.replace(/\byears(?= \* 12| \+ " years")/g, "$years") : patch;
}

interface SimulationPatch { patchCode: string; stateChanges: Record<string, unknown> }

/** State updates must win over the value already in the hydrated store. */
export function simulationPatch(id: string, code: string): SimulationPatch | null {
  if (id === "sub-trim") {
    const legacy = /^aTrim\s*=\s*ActionButton\(/m.test(code) && !/^\$cutPct\s*=/m.test(code);
    return { patchCode: legacy ? legacyAuditPatch(code) : subTrimPatch, stateChanges: { $cutPct: 20 } };
  }
  if (id === "rent-stress") {
    const legacy = /^aStress\s*=\s*ActionButton\(/m.test(code) && !/^growth\s*=/m.test(code);
    return { patchCode: legacy ? legacyRentPatch(code) : rentStressPatch, stateChanges: { $rateMode: "8.0%" } };
  }
  return null;
}
