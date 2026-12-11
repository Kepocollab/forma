//! Scenario 1 — Savings & Runway Simulator (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$income = 5200
$rate = 24
$months = 36
$risk = "Balanced"
$s1 = true
$s2 = false
$s3 = false
header = SurfaceHeader("Savings & Runway Simulator", "Live model", "Copy plan", @CopySummary("Savings plan", "Save " + $rate + "% of a " + @FormatCurrency($income) + " income."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Tune the plan", [slIncome, slRate, slHorizon, risk, plan])
slIncome = SliderControl("income", "Monthly income", $income, 2000, 12000, 100, "$", null)
slRate = SliderControl("rate", "Savings rate", $rate, 5, 60, 1, null, "%")
slHorizon = SliderControl("months", "Horizon", $months, 6, 60, 6, null, " months")
risk = ChoiceBar("risk", "Risk profile", $risk, ["Conservative", "Balanced", "Aggressive"])
plan = ChecklistBoard("Guardrails", [g1, g2, g3])
g1 = CheckItem("buffer", "Three months of expenses in cash", $s1, "Runway floor")
g2 = CheckItem("automate", "Automate transfers on payday", $s2, "Set and forget")
g3 = CheckItem("fees", "Platform fees under 0.25%", $s3, "Keep yields honest")
visualPanel = ControlPanel("Live projection", [metrics, chart, spark])
metrics = MetricStrip([mSave, mBalance, mRunway])
mSave = MetricTile("Monthly savings", @FormatCurrency(@MonthlyAmount($income, $rate)), @Percent($rate, 100) + " of income", "positive")
mBalance = MetricTile("Balance in " + $months + " months", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), $risk == "Conservative" ? 4.5 : ($risk == "Aggressive" ? 8.5 : 6.5), $months)), ($risk == "Conservative" ? "4.5%" : ($risk == "Aggressive" ? "8.5%" : "6.5%")) + " annual yield", "signal")
mRunway = MetricTile("Runway covered", @Round(@CompoundTotal(@MonthlyAmount($income, $rate), $risk == "Conservative" ? 4.5 : ($risk == "Aggressive" ? 8.5 : 6.5), $months) / 3900, 1) + " months", "At $3,900 monthly spend", "neutral")
chart = ProjectionChart("Projected balance vs contributions", @CompoundSeries(@MonthlyAmount($income, $rate), $risk == "Conservative" ? 4.5 : ($risk == "Aggressive" ? 8.5 : 6.5), $months), $months + " months", null, @LinearSeries(@MonthlyAmount($income, $rate), $months), "$")
spark = SparkBar("Monthly savings vs $1,500 target", @MonthlyAmount($income, $rate), 1500, "Move the rate slider to close the gap")
actions = ActionStrip([aAlloc, aStress])
aAlloc = ActionButton("Open allocation breakdown", "primary", @ToAssistant("Open allocation breakdown", { scenario: "allocation" }))
aStress = ActionButton("Stress-test +2% yield", "secondary", @PatchSurface("savings-stress", "Stress-test +2% yield"))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "savings",
    title: "Savings & Runway Simulator",
    prompt: "Model my monthly savings and project my emergency fund",
    tag: "Money",
    keywords: &[
        "savings",
        "save",
        "runway",
        "compound",
        "income",
        "invest",
        "retirement",
        "emergency fund",
        "monthly budget",
    ],
    program: PROGRAM,
};
