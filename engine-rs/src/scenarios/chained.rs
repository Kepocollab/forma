//! Chained screens reached through `@ToAssistant` buttons.

use super::Scenario;

pub const ALLOCATION_PROGRAM: &str = r#"root = Surface([header, metrics, grid, actions])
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
"#;

pub const LAPTOP_CHECKLIST_PROGRAM: &str = r#"root = Surface([header, calc, verify, actions])
$selected = "air-m4"
$tradeIn = 420
$v1 = true
$v2 = false
$v3 = false
$v4 = false
selectedName = $selected == "x1-carbon" ? "ThinkPad X1 Carbon" : ($selected == "framework-13" ? "Framework 13" : "MacBook Air 14")
selectedPrice = $selected == "x1-carbon" ? 1649 : ($selected == "framework-13" ? 1419 : 1299)
header = SurfaceHeader("Finalist Checklist", "Purchase", "Copy checklist", @CopySummary("Finalist checklist", selectedName + " with a " + @FormatCurrency($tradeIn) + " trade-in."))
calc = ControlPanel("Trade-in calculator", [slTrade, calcMetrics])
slTrade = SliderControl("tradeIn", "Trade-in credit", $tradeIn, 0, 700, 20, "$", null)
calcMetrics = MetricStrip([cPrice, cCredit, cNet])
cPrice = MetricTile(selectedName, @FormatCurrency(selectedPrice), "16 GB memory / 512 GB storage", "neutral")
cCredit = MetricTile("Trade-in credit", @FormatCurrency($tradeIn), "Quote locked for 14 days", "positive")
cNet = MetricTile("Net cost", @FormatCurrency(selectedPrice - $tradeIn), "Before tax and AppleCare", "signal")
verify = ChecklistBoard("Verify before you pay", [v1, v2, v3, v4])
v1 = CheckItem("memory", "Confirm 16 GB unified memory", $v1, "Avoid the 8 GB base")
v2 = CheckItem("battery", "Battery cycle count under 30", $v2, "Refurbishment gate")
v3 = CheckItem("returns", "14-day return window in writing", $v3, "Escape hatch")
v4 = CheckItem("tradein", "Lock the trade-in quote for 14 days", $v4, "Price protection")
actions = ActionStrip([aBack])
aBack = ActionButton("Back to the matrix", "primary", @ToAssistant("Back to the matrix", { scenario: "laptop" }))
"#;

pub const ALLOCATION: Scenario = Scenario {
    id: "allocation",
    title: "Allocation Breakdown",
    prompt: "Open the allocation breakdown for my portfolio",
    tag: "Money",
    keywords: &[
        "allocation",
        "portfolio",
        "split",
        "stocks",
        "bonds",
        "diversify",
        "rebalance",
        "asset",
    ],
    program: ALLOCATION_PROGRAM,
};

pub const LAPTOP_CHECKLIST: Scenario = Scenario {
    id: "laptop-checklist",
    title: "Finalist Checklist",
    prompt: "Lock the finalist checklist with trade-in math",
    tag: "Purchase",
    keywords: &[
        "finalist",
        "checklist",
        "trade in",
        "trade-in",
        "verify",
        "verification",
        "warranty",
        "returns",
    ],
    program: LAPTOP_CHECKLIST_PROGRAM,
};
