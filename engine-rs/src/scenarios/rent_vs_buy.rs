//! Scenario 5 — Rent vs Buy Home Simulator (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$rent = 2400
$price = 480000
$downPct = 20
$horizon = "10 yr"
years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))
$rateMode = "6.5%"
header = SurfaceHeader("Rent vs Buy Home Simulator", $rateMode + " mortgage rate", "Copy verdict", @CopySummary("Rent vs buy verdict", "Renting at " + @FormatCurrency($rent, "$") + " versus buying at " + @FormatCurrency($price, "$") + " after closing costs."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Housing inputs", [slRent, slPrice, slDown, horizonPick, rateChoice])
slRent = SliderControl("rent", "Monthly rent", $rent, 800, 6000, 100, "$", "/ mo")
slPrice = SliderControl("price", "Home price", $price, 150000, 1200000, 10000, "$", null)
slDown = SliderControl("downPct", "Down payment", $downPct, 5, 40, 1, null, "%")
horizonPick = ChoiceBar("horizon", "Horizon", $horizon, ["5 yr", "10 yr", "15 yr", "20 yr"])
rateChoice = ChoiceBar("rateMode", "Mortgage rate", $rateMode, ["5.5%", "6.5%", "7.5%"])
visualPanel = ControlPanel(years + "-year wealth path", [metrics, chart])
metrics = MetricStrip([mEquity, mRent])
mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), $rateMode == "5.5%" ? 6.0 : ($rateMode == "7.5%" ? 3.2 : 4.8), years * 12) - @Round($price * 0.05, 0), "$"), "5% closing costs", "positive")
mRent = MetricTile("Renter portfolio", @FormatCurrency(@CompoundTotal(@Round($rent * 0.42, 0), 6.5, years * 12), "$"), "Invested at 6.5%", "signal")
chart = ProjectionChart("Buy net wealth vs renter portfolio", @OffsetSeries(@CompoundSeries(@Round($rent * 0.56, 0), $rateMode == "5.5%" ? 6.0 : ($rateMode == "7.5%" ? 3.2 : 4.8), years * 12), -@Round($price * 0.05, 0)), years + " years", null, @CompoundSeries(@Round($rent * 0.42, 0), 6.5, years * 12), "$")
actions = ActionStrip([aStress, aSave])
aStress = ActionButton("Stress-test at 8.0%", "secondary", @PatchSurface("rent-stress", "Stress-test at 8.0%"))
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
        "loyer",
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
