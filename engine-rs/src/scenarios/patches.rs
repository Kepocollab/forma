//! In-place `mergeStatements` delta patches (changed statements only).

use super::Patch;

/// Swap the base yield for a +2% stress yield and redraw the chart as 8.5% vs 6.5%.
pub const SAVINGS_STRESS_PROGRAM: &str = r#"mBalance = MetricTile("Balance in " + $months + " months", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months)), "8.5% stress yield", "positive")
metrics = MetricStrip([mSave, mBalance, mStress, mRunway])
mStress = MetricTile("Upside vs base", @FormatCurrency(@CompoundTotal(@MonthlyAmount($income, $rate), 8.5, $months) - @CompoundTotal(@MonthlyAmount($income, $rate), 6.5, $months)), "+2% yield over the horizon", "signal")
chart = ProjectionChart("Stress-test (8.5% yield) vs 6.5% base", @CompoundSeries(@MonthlyAmount($income, $rate), 8.5, $months), $months + " months", null, @CompoundSeries(@MonthlyAmount($income, $rate), 6.5, $months), "$")
"#;

/// Drop the over-budget ThinkPad and tighten the ceiling to $1,500.
pub const LAPTOP_BUDGET_PROGRAM: &str = r#"$selected = "air-m4"
mBudget = MetricTile("Budget ceiling", "$1,500", "ThinkPad X1 is over budget", "warning")
board = WeightedMatrix("Finalists under $1,500", $selected, [wBattery, wValue, wPortability], [rowAir, rowFramework])
"#;

/// Keep the sprint but move every milestone to a mornings-only frame.
pub const SPRINT_PROTECT_PROGRAM: &str = r#"m2 = TimelineItem("batching", "Wed–Thu", "Keep afternoons meeting-free", "No batching window", $c2, "Protected calendar")
m3 = TimelineItem("shipping", "Thursday", "Ship the slice by Thursday noon", "Mornings-only deadline", $c3, "Early release")
planPanel = ControlPanel("Mornings only", [spark, sprintList])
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
