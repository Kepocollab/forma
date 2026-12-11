export const savingsProgram = {
  title: "Savings simulator",
  code: `root = Surface([header, metrics, chart, controls, projection, actions])
$income = 6400
$rate = 18
$months = 24
$goal = 25000
header = SurfaceHeader("Savings simulator", "Live model", "Copy plan", @CopySummary("Savings plan", summaryText))
summaryText = "Saving " + @FormatCurrency(@MonthlyAmount($income, $rate)) + " per month for " + $months + " months."
metrics = MetricStrip([monthlyTile, totalTile, goalTile, rateTile])
monthlyTile = MetricTile("Monthly saving", @FormatCurrency(@MonthlyAmount($income, $rate)), "from take-home pay", "neutral")
totalTile = MetricTile("Projected total", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 4, $months)), "at 4% annual growth", "positive")
goalTile = MetricTile("Goal progress", @Percent(@CompoundTotal(@MonthlyAmount($income, $rate), 4, $months), $goal), "target " + @FormatCurrency($goal), "signal")
rateTile = MetricTile("Savings rate", @Percent($rate, 100), "of monthly income", "neutral")
chart = ProjectionChart("Projected balance vs contributions", @CompoundSeries(@MonthlyAmount($income, $rate), 4, $months), $months + " months", $goal, @LinearSeries(@MonthlyAmount($income, $rate), $months), "$")
controls = ControlPanel("Tune the plan", [incomeSlider, rateSlider, monthsSlider])
incomeSlider = SliderControl("income", "Monthly take-home", $income, 2000, 15000, 100, "$")
rateSlider = SliderControl("rate", "Savings rate", $rate, 5, 45, 1, null, "%")
monthsSlider = SliderControl("months", "Horizon", $months, 6, 60, 3, null, " months")
projection = SparkBar("Emergency fund path", @CompoundTotal(@MonthlyAmount($income, $rate), 4, $months), $goal, "Six months of essentials is the stress-proof target.")
actions = ActionStrip([patchButton, planButton])
patchButton = ActionButton("Stress-test allocation", "primary", @PatchSurface("savings-stress", "Stress-test allocation"))
planButton = ActionButton("Plan the allocation", "secondary", @ToAssistant("Build my savings allocation across essentials, buffer and growth", { scenario: "allocation" }))
`,
} as const;
