//! Scenario 6 — Recurring Burn & Subscription Audit (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, auditCol, mix])
$monthlyBurn = 420
$cap = 300
$sCloud = 35
$sTools = 30
$sMedia = 20
$sOther = 15
$cutPct = 0
$cutScope = "All"
share = $cutScope == "Cloud" ? $sCloud : ($cutScope == "Tools" ? $sTools : ($cutScope == "Media" ? $sMedia : ($cutScope == "Other" ? $sOther : 100)))
baseCents = @Round($monthlyBurn * 100, 0)
capCents = @Round($cap * 100, 0)
projectedCents = @Round(baseCents * (10000 - $cutPct * share) / 10000, 0)
gap = projectedCents - capCents
gapCents = gap < 0 ? 0 - gap : gap
cutCents = baseCents - projectedCents
yearCents = projectedCents * 12
categoryCents = @Round(baseCents * share / 100, 0)
baseText = baseCents == @Round(baseCents / 100, 0) * 100 ? @FormatCurrency(baseCents / 100, "$") : @FormatCents(baseCents, "$")
capText = capCents == @Round(capCents / 100, 0) * 100 ? @FormatCurrency(capCents / 100, "$") : @FormatCents(capCents, "$")
projectedText = projectedCents == @Round(projectedCents / 100, 0) * 100 ? @FormatCurrency(projectedCents / 100, "$") : @FormatCents(projectedCents, "$")
gapText = gapCents == @Round(gapCents / 100, 0) * 100 ? @FormatCurrency(gapCents / 100, "$") : @FormatCents(gapCents, "$")
cutText = cutCents == @Round(cutCents / 100, 0) * 100 ? @FormatCurrency(cutCents / 100, "$") : @FormatCents(cutCents, "$")
yearText = yearCents == @Round(yearCents / 100, 0) * 100 ? @FormatCurrency(yearCents / 100, "$") : @FormatCents(yearCents, "$")
categoryText = categoryCents == @Round(categoryCents / 100, 0) * 100 ? @FormatCurrency(categoryCents / 100, "$") : @FormatCents(categoryCents, "$")
header = SurfaceHeader("Monthly subscription plan", "Simulation only", "Copy plan", @CopySummary("Subscription simulation", "Current " + baseText + "/mo. Cut " + $cutPct + "% (" + $cutScope + "): " + projectedText + "/mo against a " + capText + " cap. No subscriptions changed."))
auditCol = ControlPanel("", [metrics, slBurn, slCap, trim])
mix = Disclosure("Model a single category · example shares", [scope, split])
metrics = MetricStrip([mProjection, mGap])
basis = $cutScope == "All" ? yearText + " / year" : $cutScope + ": " + categoryText
mProjection = MetricTile("Projected / mo", projectedText, $cutPct > 0 ? "Simulated cut " + cutText : basis, "neutral")
mGap = MetricTile(gap > 0 ? "Still to cut" : (gap < 0 ? "Room left" : "On budget"), gapText, "Per month", gap > 0 ? "warning" : "neutral")
slBurn = SliderControl("monthlyBurn", "Monthly subscriptions", $monthlyBurn, 0, 1000, 0.01, "$", "/ mo")
slCap = SliderControl("cap", "Monthly cap", $cap, 0, 1000, 0.01, "$", "/ mo")
scope = ChoiceBar("cutScope", "Apply reduction to", $cutScope, ["All", "Cloud", "Tools", "Media", "Other"])
trim = ActionStrip([ActionButton("Try a 20% reduction", "primary", @PatchSurface("sub-trim", "Try a 20% reduction"))])
split = BudgetSplit("Current mix · example shares", $monthlyBurn, " / mo", [bCloud, bTools, bMedia, bOther], "$")
bCloud = BudgetSlice("cloud", "Cloud and hosting", $sCloud, null, "signal")
bTools = BudgetSlice("tools", "Work tools", $sTools, null, "positive")
bMedia = BudgetSlice("media", "Media and streaming", $sMedia, null, "neutral")
bOther = BudgetSlice("other", "Everything else", $sOther, null, "warning")
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "subscriptions",
    title: "Recurring Burn & Subscription Audit",
    prompt: "Audit recurring subscriptions and cap the monthly burn",
    tag: "Spend",
    keywords: &[
        "subscription",
        "abonnement",
        "abonnements",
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
