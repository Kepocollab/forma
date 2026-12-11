//! Scenario 5 — Rent vs Buy Home Simulator (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$rent = 2400
$price = 480000
$downPct = 20
$years = 10
$rateMode = "6.5%"
header = SurfaceHeader("Rent vs Buy Home Simulator", "6.5% rate", "Copy comparison", @CopySummary("Housing comparison", "Renting at " + @FormatCurrency($rent) + " versus buying at " + @FormatCurrency($price) + "."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Housing inputs", [slRent, slPrice, slDown, slYears, rateChoice])
slRent = SliderControl("rent", "Monthly rent", $rent, 800, 6000, 100, "$", "/ mo")
slPrice = SliderControl("price", "Home price", $price, 150000, 1200000, 10000, "$", null)
slDown = SliderControl("downPct", "Down payment", $downPct, 5, 40, 1, null, "%")
slYears = SliderControl("years", "Horizon", $years, 3, 20, 1, null, " years")
rateChoice = ChoiceBar("rateMode", "Mortgage rate", $rateMode, ["5.5%", "6.5%", "7.5%"])
visualPanel = ControlPanel("10-year wealth path", [metrics, chart, spark])
metrics = MetricStrip([mDown, mEquity, mGap])
mDown = MetricTile("Down payment", @FormatCurrency(@MonthlyAmount($price, $downPct)), @Percent($downPct, 100) + " of price", "neutral")
mEquity = MetricTile("Buy equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.55, 0), $rateMode == "5.5%" ? 5.2 : ($rateMode == "7.5%" ? 3.2 : 4.2), $years * 12)), "Appreciation plus principal", "positive")
mGap = MetricTile("Invested rent gap", @FormatCurrency(@CompoundTotal(@Round($rent * 0.35, 0), 6.5, $years * 12)), "Rent saved and invested", "signal")
chart = ProjectionChart("Projected home equity vs invested rent savings", @CompoundSeries(@Round($rent * 0.55, 0), $rateMode == "5.5%" ? 5.2 : ($rateMode == "7.5%" ? 3.2 : 4.2), $years * 12), $years + " years", null, @CompoundSeries(@Round($rent * 0.35, 0), 6.5, $years * 12), "$")
spark = SparkBar("Down payment vs 20% target", $downPct, 20, "20% avoids private mortgage insurance")
actions = ActionStrip([aSavings, aStress])
aSavings = ActionButton("Model down payment savings", "primary", @ToAssistant("Model down payment savings", { scenario: "savings" }))
aStress = ActionButton("Stress-test +1.5% rate", "secondary", @PatchSurface("rent-stress", "Stress-test +1.5% rate"))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "rent-vs-buy",
    title: "Rent vs Buy Home Simulator",
    prompt: "Should I rent or buy a home over the next ten years",
    tag: "Housing",
    keywords: &[
        "rent vs buy",
        "rent or buy",
        "rent",
        "buy a home",
        "mortgage",
        "down payment",
        "house",
        "housing",
        "property",
        "home equity",
    ],
    program: PROGRAM,
};
