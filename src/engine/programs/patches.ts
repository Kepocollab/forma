export const savingsStressPatch = `mBalance = MetricTile("Balance in " + $months + " months", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months)), "8.5% stress yield", "positive")
mRunway = MetricTile("Runway covered", @Round(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months) / 3900, 1) + " months", "At $3,900 monthly spend", "neutral")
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

export const rentStressPatch = `mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), 3.0, $years * 12) - @Round($price * 0.05, 0)), "Stress-test at 8.0% mortgage", "warning")
chart = ProjectionChart("Stress-test +1.5% rate vs base", @OffsetSeries(@CompoundSeries(@Round($rent * 0.56, 0), 3.0, $years * 12), -@Round($price * 0.05, 0)), $years + " years", null, @CompoundSeries(@Round($rent * 0.42, 0), 6.5, $years * 12), "$")
`;

export const subTrimPatch = `$monthlyBurn = 336
$k1 = true
$k2 = true
`;
