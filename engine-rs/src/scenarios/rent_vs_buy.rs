//! Scenario 5 — Rent vs Buy Home Simulator (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid])
$rent = 2400
$price = 480000
$downPct = 20
$horizon = "10 yr"
years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))
$rateMode = "6.5%"
growth = $rateMode == "8.0%" ? 3.0 : ($rateMode == "5.5%" ? 6.0 : ($rateMode == "7.5%" ? 3.2 : 4.8))
cash = @Round($price * $downPct / 100, 0) + @Round($price * 0.05, 0)
header = SurfaceHeader("Illustrative comparison", "", "Copy assumptions", @CopySummary("Rent vs buy · example model", @FormatCurrency($rent, "$") + " rent vs " + @FormatCurrency($price, "$") + " purchase over " + years + " years. " + ($rateMode == "8.0%" ? "Stress-test at 8.0%" : "Rate " + $rateMode) + ". Buy: 56% of rent at " + growth + "%/yr minus 5% closing costs. Rent: 42% at 6.5%/yr. Upfront only: " + @FormatCurrency(cash, "$") + " incl. fees. Not a loan calculation."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Housing inputs", [slRent, slPrice, horizonPick, rateChoice, slDown, entry])
slRent = SliderControl("rent", "Monthly rent", $rent, 800, 6000, 100, "$", "/ mo")
slPrice = SliderControl("price", "Home price", $price, 150000, 1200000, 10000, "$", null)
horizonPick = ChoiceBar("horizon", "Horizon", $horizon, ["5 yr", "10 yr", "15 yr", "20 yr"])
rateChoice = ChoiceBar("rateMode", "Mortgage rate", $rateMode, ["5.5%", "6.5%", "7.5%", "8.0%"])
slDown = SliderControl("downPct", "Upfront only · down payment", $downPct, 5, 40, 1, null, "%")
entry = MetricStrip([mCash])
mCash = MetricTile("Cash at purchase", @FormatCurrency(cash, "$"), "Includes 5% fees", "neutral")
visualPanel = ControlPanel(years + "-year wealth path", [chart, metrics])
chart = ProjectionChart("Buy · 56% of rent at " + growth + "%/yr", @OffsetSeries(@CompoundSeries(@Round($rent * 0.56, 0), growth, years * 12), -@Round($price * 0.05, 0)), years + " years", null, @CompoundSeries(@Round($rent * 0.42, 0), 6.5, years * 12), "$", "Buy", "Rent")
metrics = MetricStrip([mRent])
mRent = MetricTile("Renter portfolio", @FormatCurrency(@CompoundTotal(@Round($rent * 0.42, 0), 6.5, years * 12), "$"), "42% of rent at 6.5%/yr", "neutral")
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
