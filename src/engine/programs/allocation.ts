export const allocationProgram = {
  title: "Allocation Breakdown",
  code: `root = Surface([header, metrics, grid, actions])
$stocks = 60
$bonds = 25
$cash = 15
$contribution = 1250
$a1 = true
$a2 = false
$a3 = false
$a4 = false
header = SurfaceHeader("Allocation Breakdown", "Money", "Copy split", @CopySummary("Allocation", $stocks + " stocks, " + $bonds + " bonds, " + $cash + " cash."))
metrics = MetricStrip([mTotal, mInvested, mRisk])
mTotal = MetricTile("Total allocated", $stocks + $bonds + $cash + "%", "Must equal 100%", $stocks + $bonds + $cash == 100 ? "positive" : "warning")
mInvested = MetricTile("Invested this year", @FormatCurrency($contribution * 12), "At " + @FormatCurrency($contribution) + " per month", "signal")
mRisk = MetricTile("Equity share", $stocks + "%", "Cap at 70% for this horizon", $stocks > 70 ? "warning" : "neutral")
grid = SectionGrid("2", [controls, guardPanel])
controls = BudgetSplit("Split the portfolio", $contribution, " / mo", [slStocks, slBonds, slCash], "$")
slStocks = BudgetSlice("stocks", "Stocks", $stocks, 60, "signal")
slBonds = BudgetSlice("bonds", "Bonds", $bonds, 25, "positive")
slCash = BudgetSlice("cash", "Cash", $cash, 15, "neutral")
guardPanel = ControlPanel("Rebalance guardrails", [spark, guardList])
spark = SparkBar("Equity share vs 70% cap", $stocks, 70, "Trim stocks if the bar passes the cap")
guardList = ChecklistBoard("Before you rebalance", [ra1, ra2, ra3, ra4])
ra1 = CheckItem("concentration", "No single position above 25%", $a1, "Concentration guard")
ra2 = CheckItem("horizon", "Money needed within 3 years stays in bonds", $a2, "Horizon match")
ra3 = CheckItem("fees", "Blended expense ratio below 0.15%", $a3, "Cost guard")
ra4 = CheckItem("drift", "Rebalance when drift exceeds 5%", $a4, "Drift band")
actions = ActionStrip([aBack, aDefaults])
aBack = ActionButton("Back to savings runway", "primary", @ToAssistant("Back to savings runway", { scenario: "savings" }))
aDefaults = ActionButton("Reset split", "secondary", Action([@Set($stocks, 60), @Set($bonds, 25), @Set($cash, 15)]))
`,
} as const;
