//! Scenario 6 — Recurring Burn & Subscription Audit (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$monthlyBurn = 420
$cap = 300
$sCloud = 35
$sTools = 30
$sMedia = 20
$sOther = 15
$k1 = false
$k2 = true
$k3 = false
$k4 = false
header = SurfaceHeader("Recurring Burn & Subscription Audit", "Monthly audit", "Copy audit", @CopySummary("Subscription audit", "Monthly burn " + @FormatCurrency($monthlyBurn) + " against a " + @FormatCurrency($cap) + " cap."))
grid = SectionGrid("2", [stackCol, auditCol])
stackCol = ControlPanel("Monthly stack", [slBurn, split])
slBurn = SliderControl("monthlyBurn", "Monthly subscriptions", $monthlyBurn, 100, 1000, 10, "$", "/ mo")
split = BudgetSplit("Where the burn goes", $monthlyBurn, " / mo", [bCloud, bTools, bMedia, bOther], "$")
bCloud = BudgetSlice("cloud", "Cloud and hosting", $sCloud, 35, "signal")
bTools = BudgetSlice("tools", "Work tools", $sTools, 30, "positive")
bMedia = BudgetSlice("media", "Media and streaming", $sMedia, 20, "neutral")
bOther = BudgetSlice("other", "Everything else", $sOther, 15, "warning")
auditCol = ControlPanel("Burn target & cuts", [metrics, slCap, spark, cuts])
metrics = MetricStrip([mAnnual, mCap, mSave])
mAnnual = MetricTile("Annual burn", @FormatCurrency($monthlyBurn * 12), "12-month burn", "warning")
mCap = MetricTile("Target cap", @FormatCurrency($cap), "Monthly ceiling", "neutral")
mSave = MetricTile("Annual savings", @FormatCurrency(@Round(($monthlyBurn - $cap) * 12, 0)), "Yearly savings", "positive")
slCap = SliderControl("cap", "Monthly cap", $cap, 50, 800, 10, "$", "/ mo")
spark = SparkBar("Monthly burn vs cap", $monthlyBurn, $cap, @FormatCurrency($cap) + " monthly cap")
cuts = ChecklistBoard("Trim and downgrade", [k1, k2, k3, k4])
k1 = CheckItem("cancel", "Cancel duplicate cloud storage", $k1, "Single provider")
k2 = CheckItem("downgrade", "Downgrade unused work tools", $k2, "Annual tier")
k3 = CheckItem("pause", "Pause one streaming service", $k3, "Rotate monthly")
k4 = CheckItem("renewals", "Audit annual auto-renewals", $k4, "Calendar alert")
actions = ActionStrip([aSavings, aTrim])
aSavings = ActionButton("Route savings to runway", "primary", @ToAssistant("Route savings to runway", { scenario: "savings" }))
aTrim = ActionButton("Apply 20% trim plan", "secondary", @PatchSurface("sub-trim", "Apply 20% trim plan"))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "subscriptions",
    title: "Recurring Burn & Subscription Audit",
    prompt: "Audit recurring subscriptions and cap the monthly burn",
    tag: "Spend",
    keywords: &[
        "subscription",
        "subscriptions",
        "recurring",
        "burn",
        "saas",
        "streaming",
        "downgrade",
        "audit",
        "cancel",
    ],
    program: PROGRAM,
};
