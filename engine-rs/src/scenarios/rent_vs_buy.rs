//! Scenario 5 — Rent vs Buy Home Simulator (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$rent = 2400
$price = 480000
$downPct = 20
$years = 10
$rateMode = "6.5%"
header = SurfaceHeader("Rent vs Buy Home Simulator", $rateMode + " mortgage rate", "Copy verdict", @CopySummary("Rent vs buy verdict", "Renting at " + @FormatCurrency($rent) + " versus buying at " + @FormatCurrency($price) + " after closing costs."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Housing inputs", [slRent, slPrice, slDown, slYears, rateChoice])
slRent = SliderControl("rent", "Monthly rent", $rent, 800, 6000, 100, "$", "/ mo")
slPrice = SliderControl("price", "Home price", $price, 150000, 1200000, 10000, "$", null)
slDown = SliderControl("downPct", "Down payment", $downPct, 5, 40, 1, null, "%")
slYears = SliderControl("years", "Horizon", $years, 3, 20, 1, null, " years")
rateChoice = ChoiceBar("rateMode", "Mortgage rate", $rateMode, ["5.5%", "6.5%", "7.5%"])
visualPanel = ControlPanel($years + "-year wealth path", [metrics, chart, spark])
metrics = MetricStrip([mEquity, mRent, mDown])
mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), $rateMode == "5.5%" ? 6.0 : ($rateMode == "7.5%" ? 3.2 : 4.8), $years * 12) - @Round($price * 0.05, 0)), "After 5% closing costs", "positive")
mRent = MetricTile("Renter portfolio", @FormatCurrency(@CompoundTotal(@Round($rent * 0.42, 0), 6.5, $years * 12)), "Rent saved and invested", "signal")
mDown = MetricTile("Down payment", @FormatCurrency(@MonthlyAmount($price, $downPct)), @Percent($downPct, 100) + " of price", "neutral")
chart = ProjectionChart("Buy net wealth vs renter portfolio", @OffsetSeries(@CompoundSeries(@Round($rent * 0.56, 0), $rateMode == "5.5%" ? 6.0 : ($rateMode == "7.5%" ? 3.2 : 4.8), $years * 12), -@Round($price * 0.05, 0)), $years + " years", null, @CompoundSeries(@Round($rent * 0.42, 0), 6.5, $years * 12), "$")
spark = SparkBar("Down payment vs 20% target", $downPct, 20, "20% avoids private mortgage insurance")
actions = ActionStrip([aStress, aSave])
aStress = ActionButton("Stress-test +1.5% rate", "secondary", @PatchSurface("rent-stress", "Stress-test +1.5% rate"))
aSave = ActionButton("Model down payment savings", "primary", @ToAssistant("Model down payment savings", { scenario: "savings" }))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "rent-vs-buy",
    title: "Rent vs Buy Home Simulator",
    prompt: "Compare renting and buying a home over ten years",
    tag: "Housing",
    keywords: &[
        "rent vs buy",
        "rent or buy",
        "rent",
        "renting",
        "buy a home",
        "buying a home",
        "mortgage",
        "down payment",
        "house",
        "housing",
        "property",
        "home equity",
    ],
    program: PROGRAM,
};
