export const laptopProgram = {
  title: "Laptop & Gear Decision Matrix",
  code: `root = Surface([header, board, actions])
$selected = "air-m4"
$wBattery = 45
$wValue = 30
$wPortability = 25
header = SurfaceHeader("Laptop & Gear Decision Matrix", "3 finalists", "Copy shortlist", @CopySummary("Shortlist", "MacBook Air 14 leads on battery and silence."))
board = WeightedMatrix("Weighted finalists", $selected, [wBattery, wValue, wPortability], [rowAir, rowX1, rowFramework])
wBattery = MatrixCriterion("w-battery", "Battery", $wBattery)
wValue = MatrixCriterion("w-value", "Value", $wValue)
wPortability = MatrixCriterion("w-portability", "Portability", $wPortability)
rowAir = MatrixCandidate("air-m4", "MacBook Air 14", @FormatCurrency(1299), [96, 92, 86], "18 h battery, fanless silent", "Base ships with 8 GB memory", "Best battery", @Set($selected, "air-m4"))
rowX1 = MatrixCandidate("x1-carbon", "ThinkPad X1 Carbon", @FormatCurrency(1649), [84, 78, 95], "Best keyboard, 1.1 kg carbon", "Louder under sustained load", "Keyboard", @Set($selected, "x1-carbon"))
rowFramework = MatrixCandidate("framework-13", "Framework 13", @FormatCurrency(1419), [80, 88, 82], "Modular ports and easy upgrades", "Battery trails by about 3 h", "Repairable", @Set($selected, "framework-13"))
actions = ActionStrip([aLock, aBudget])
aLock = ActionButton("Lock finalist checklist", "primary", @ToAssistant("Lock finalist checklist", { scenario: "laptop-checklist" }))
aBudget = ActionButton("Tighten budget under $1,500", "secondary", @PatchSurface("laptop-budget", "Tighten budget under $1,500"))
`,
} as const;

export const laptopChecklistProgram = {
  title: "Finalist Checklist",
  code: `root = Surface([header, calc, verify, actions])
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
`,
} as const;
