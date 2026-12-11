export const savingsStressPatch = `stressText = "If income drops 25%, essentials still clear and the buffer holds."
stressTile = MetricTile("Stress floor", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income * 0.75, $rate), 4, $months)), "-25% income scenario", "warning")
header = SurfaceHeader("Savings simulator", "Stress-tested", "Copy plan", @CopySummary("Stress-tested plan", stressText))
metrics = MetricStrip([monthlyTile, totalTile, goalTile, stressTile])
chart = ProjectionChart("Stress-tested balance (-25% income) vs base", @CompoundSeries(@MonthlyAmount($income * 0.75, $rate), 4, $months), $months + " months", $goal, @CompoundSeries(@MonthlyAmount($income, $rate), 4, $months), "$")
projection = SparkBar("Emergency fund path", @CompoundTotal(@MonthlyAmount($income * 0.75, $rate), 4, $months), $goal, "Stress case: essentials still funded, growth paused.")
`;

export const laptopBudgetPatch = `budgetText = "Budget guard active: tax and accessories must fit inside " + @FormatCurrency($budget) + "."
budgetTile = MetricTile("Budget ceiling", @FormatCurrency($budget), "tax and accessories included", "warning")
guardTile = MetricTile("Over-budget picks", "1", "ProSlate 15 exceeds the ceiling", "warning")
header = SurfaceHeader("Laptop decision", "Budget guard", "Copy verdict", @CopySummary("Laptop shortlist", budgetText))
metrics = MetricStrip([budgetTile, bestTile, scoreTile, guardTile])
proSlate = MatrixCandidate("proslate", "ProSlate 15", @FormatCurrency(1899), [62, 70, 66], "Fastest chip and best display", "Over budget by " + @FormatCurrency(399), "Fastest", @Set($pick, "proslate"))
`;

export const sprintProtectPatch = `$off = false
capacityText = "Focus protected: 90-minute blocks before noon, buffer held at 20%."
capacityTile = MetricTile("Weekly capacity", $hours + " h", "focus blocks protected", "positive")
protectTile = MetricTile("Protected focus", @HoursPerDay($hours, $days), "per day before noon", "signal")
header = SurfaceHeader("Sprint planner", "Focus protected", "Copy plan", @CopySummary("Sprint plan", capacityText))
metrics = MetricStrip([capacityTile, focusTile, protectTile])
plan = TimelineBoard("Sprint timeline", $phase, [deepItem, bufferItem, reviewItem, offItem])
offItem = TimelineItem("off", "Every day", "Shut down notifications before the first block", "Until noon", $off, "Slack and mail off until noon")
`;
