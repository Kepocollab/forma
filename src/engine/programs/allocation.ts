export const allocationProgram = {
  title: "Allocation stress-test",
  code: `root = Surface([header, summary, split, actions])
$essentials = 50
$buffer = 30
$growth = 20
$income = 4200
header = SurfaceHeader("Allocation stress-test", "What if income drops?", "Copy split", @CopySummary("Allocation", allocationText))
allocationText = "Essentials " + $essentials + "%, buffer " + $buffer + "%, growth " + $growth + "%."
summary = MetricStrip([essentialsTile, bufferTile, growthTile, totalTile])
essentialsTile = MetricTile("Essentials", @Percent($essentials, 100), "rent, food, transport", "neutral")
bufferTile = MetricTile("Buffer", @Percent($buffer, 100), "runway for surprises", "positive")
growthTile = MetricTile("Growth", @Percent($growth, 100), "long-term investing", "signal")
totalTile = MetricTile("Allocated", @Percent($essentials + $buffer + $growth, 100), "keep this at 100%", "warning")
split = BudgetSplit("Split the portfolio", $income, " / mo", [essentialsSlice, bufferSlice, growthSlice], "$")
essentialsSlice = BudgetSlice("essentials", "Essentials", $essentials, 50, "neutral")
bufferSlice = BudgetSlice("buffer", "Buffer", $buffer, 30, "positive")
growthSlice = BudgetSlice("growth", "Growth", $growth, 20, "signal")
actions = ActionStrip([rebalanceButton, backButton])
rebalanceButton = ActionButton("Rebalance to 50 / 30 / 20", "primary", Action([@Set($essentials, 50), @Set($buffer, 30), @Set($growth, 20)]))
backButton = ActionButton("Back to simulator", "ghost", @ToAssistant("Open my savings simulator", { scenario: "savings" }))
`,
} as const;
