//! Scenario 4 — Trip & Travel Budget Planner (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$budget = 3600
$days = 10
$travelers = 2
$pFlights = 35
$pStay = 35
$pFood = 20
$pAct = 10
$t1 = true
$t2 = false
$t3 = false
header = SurfaceHeader("Trip & Travel Budget Planner", "2 travelers", "Copy plan", @CopySummary("Trip plan", @FormatCurrency($budget, "$") + " for " + $days + " days across " + $travelers + " travelers."))
grid = SectionGrid("2", [leftCol, rightCol])
leftCol = ControlPanel("Trip setup", [slBudget, slDays, slTravelers, prep])
slBudget = SliderControl("budget", "Trip budget", $budget, 500, 8000, 100, "$", null)
slDays = SliderControl("days", "Trip length", $days, 2, 30, 1, null, " days")
slTravelers = SliderControl("travelers", "Travelers", $travelers, 1, 6, 1, null, null)
prep = ChecklistBoard("Before departure", [c1, c2, c3])
c1 = CheckItem("passport", "Passport valid for 6+ months", $t1, "Entry requirement")
c2 = CheckItem("insurance", "Travel insurance covers the full window", $t2, "Medical and cancellation")
c3 = CheckItem("bookings", "Fixed bookings stay under 70%", $t3, "Keeps daily flexibility")
rightCol = ControlPanel("Daily pace & split", [metrics, split])
metrics = MetricStrip([mDay, mPerson, mTotal])
mDay = MetricTile("Per day", @FormatCurrency(@Round($budget / $days, 0), "$"), "Across " + $days + " days", "signal")
mPerson = MetricTile("Per person / day", @FormatCurrency(@Round($budget / ($days * $travelers), 0), "$"), $travelers + " travelers", "neutral")
mTotal = MetricTile("Total trip", @FormatCurrency($budget, "$"), "Allocated budget", "positive")
split = BudgetSplit("Budget split", $budget, " total", [bFlights, bStay, bFood, bAct], "$")
bFlights = BudgetSlice("flights", "Flights", $pFlights, 35, "signal")
bStay = BudgetSlice("stay", "Lodging", $pStay, 35, "positive")
bFood = BudgetSlice("food", "Food", $pFood, 20, "neutral")
bAct = BudgetSlice("activities", "Activities", $pAct, 10, "warning")
actions = ActionStrip([aSavings, aTrim])
aSavings = ActionButton("Fund from savings runway", "primary", @ToAssistant("Fund trip from savings", { scenario: "savings" }))
aTrim = ActionButton("Trim 15% off fixed costs", "secondary", @PatchSurface("travel-cut", "Trim fixed bookings"))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "travel",
    title: "Trip & Travel Budget Planner",
    prompt: "Plan a trip budget across flights, stays, food and activities",
    tag: "Travel",
    keywords: &[
        "travel",
        "trip",
        "flight",
        "hotel",
        "lodging",
        "vacation",
        "holiday",
        "itinerary",
        "destination",
        "days abroad",
    ],
    program: PROGRAM,
};
