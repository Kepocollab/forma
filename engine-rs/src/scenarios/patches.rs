//! In-place `mergeStatements` delta patches (changed statements only).

use super::Patch;

/// Swap the base yield for a +2% stress yield and redraw the balance, runway
/// and curve in place. No statement is added, so nothing can be orphaned.
pub const SAVINGS_STRESS_PROGRAM: &str = r#"mBalance = MetricTile("Balance in " + $months + " months", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months)), "8.5% stress yield", "positive")
mRunway = MetricTile("Runway covered", @Round(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months) / 3900, 1) + " months", "At $3,900 monthly spend", "neutral")
chart = ProjectionChart("Stress-test (8.5% yield) vs 6.5% base", @CompoundSeries(@MonthlyAmount($income, $rate), 8.5, $months), $months + " months", null, @CompoundSeries(@MonthlyAmount($income, $rate), 6.5, $months), "$")
"#;

/// Keep all three finalists, swap the ThinkPad for a certified refurb under the
/// new cap and tighten the badge. Updating rowX1 keeps every statement reachable.
pub const LAPTOP_BUDGET_PROGRAM: &str = r#"$selected = "air-m4"
header = SurfaceHeader("Laptop & Gear Decision Matrix", "Cap: $1,500", "Copy shortlist", @CopySummary("Shortlist", "MacBook Air 14 leads on battery and silence."))
board = WeightedMatrix("Finalists under $1,500", $selected, [wBattery, wValue, wPortability], [rowAir, rowX1, rowFramework])
rowX1 = MatrixCandidate("x1-carbon", "ThinkPad X1 (Refurb)", @FormatCurrency(1389), [82, 88, 95], "Certified refurb under $1,500 cap", "1-year refurbished warranty", "Under cap", @Set($selected, "x1-carbon"))
"#;

/// Keep the sprint but move every milestone to a mornings-only frame.
pub const SPRINT_PROTECT_PROGRAM: &str = r#"header = SurfaceHeader("Weekly Deep-Work Sprint Planner", "Mornings only", "Copy sprint", @CopySummary("Sprint plan", $mode + " mode, " + $focus + " deep-work hours."))
m2 = TimelineItem("batching", "Wed–Thu", "Keep afternoons meeting-free", "No batching window", $c2, "Protected calendar")
m3 = TimelineItem("shipping", "Thursday", "Ship the slice by Thursday noon", "Mornings-only deadline", $c3, "Early release")
"#;

/// Trim the travel budget by 15% and pull the fixed-booking share back to 60%.
pub const TRAVEL_CUT_PROGRAM: &str = r#"$budget = 3060
$pFlights = 30
$pStay = 30
"#;

/// Stress the buy path at 8.0% mortgage (3.0% net equity growth, after the
/// 5% closing drag) and redraw net wealth versus the renter portfolio.
pub const RENT_STRESS_PROGRAM: &str = r#"mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), 3.0, $years * 12) - @Round($price * 0.05, 0)), "Stress-test at 8.0% mortgage", "warning")
chart = ProjectionChart("Stress-test +1.5% rate vs base", @OffsetSeries(@CompoundSeries(@Round($rent * 0.56, 0), 3.0, $years * 12), -@Round($price * 0.05, 0)), $years + " years", null, @CompoundSeries(@Round($rent * 0.42, 0), 6.5, $years * 12), "$")
"#;

/// Apply a 20% trim to the monthly stack and tick the first two cuts.
pub const SUB_TRIM_PROGRAM: &str = r#"$monthlyBurn = 336
$k1 = true
$k2 = true
"#;

pub const SAVINGS_STRESS: Patch = Patch {
    id: "savings-stress",
    title: "Stress-test +2% yield",
    program: SAVINGS_STRESS_PROGRAM,
};

pub const LAPTOP_BUDGET: Patch = Patch {
    id: "laptop-budget",
    title: "Tighten budget under $1,500",
    program: LAPTOP_BUDGET_PROGRAM,
};

pub const SPRINT_PROTECT: Patch = Patch {
    id: "sprint-protect",
    title: "Protect mornings only",
    program: SPRINT_PROTECT_PROGRAM,
};

pub const TRAVEL_CUT: Patch = Patch {
    id: "travel-cut",
    title: "Trim fixed bookings",
    program: TRAVEL_CUT_PROGRAM,
};

pub const RENT_STRESS: Patch = Patch {
    id: "rent-stress",
    title: "Stress-test +1.5% rate",
    program: RENT_STRESS_PROGRAM,
};

pub const SUB_TRIM: Patch = Patch {
    id: "sub-trim",
    title: "Apply 20% trim plan",
    program: SUB_TRIM_PROGRAM,
};
