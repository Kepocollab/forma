//! Scenario 2 — Laptop & Gear Decision Matrix.

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, metrics, grid, actions])
$priority = "Battery"
$selected = "air-m4"
$wBattery = 45
$wValue = 30
$wPortability = 25
header = SurfaceHeader("Laptop & Gear Decision Matrix", "3 finalists", "Copy shortlist", @CopySummary("Shortlist", "MacBook Air 14 leads on battery and silence."))
metrics = MetricStrip([mFinalist, mBudget, mBattery])
mFinalist = MetricTile("Finalist", $selected == "air-m4" ? "MacBook Air 14" : ($selected == "x1-carbon" ? "ThinkPad X1 Carbon" : "Framework 13"), "Tap any row to switch", "signal")
mBudget = MetricTile("Budget ceiling", "$1,800", "One click tightens it under $1,500", "neutral")
mBattery = MetricTile("Focus: " + $priority, $priority == "Battery" ? "18 h" : ($priority == "Price" ? "$1,299" : ($priority == "Portability" ? "1.1 kg" : "93 / 100")), $priority == "Portability" ? "ThinkPad X1 Carbon" : "MacBook Air 14", "positive")
grid = SectionGrid("2", [board, controls])
controls = ControlPanel("Weight the decision", [priority, spark])
priority = ChoiceBar("priority", "What matters most", $priority, ["Battery", "Price", "Portability", "Performance"])
spark = SparkBar($priority + " fit score", $priority == "Battery" ? 94 : ($priority == "Price" ? 89 : ($priority == "Portability" ? 91 : 86)), 100, "Updates live as you change priority")
board = WeightedMatrix("Three finalists, one pick", $selected, [wBattery, wValue, wPortability], [rowAir, rowX1, rowFramework])
wBattery = MatrixCriterion("w-battery", "Battery", $wBattery)
wValue = MatrixCriterion("w-value", "Value", $wValue)
wPortability = MatrixCriterion("w-portability", "Portability", $wPortability)
rowAir = MatrixCandidate("air-m4", "MacBook Air 14", @FormatCurrency(1299), [96, 92, 86], "18 h battery, fanless silent", "Base ships with 8 GB memory", "Best battery", @Set($selected, "air-m4"))
rowX1 = MatrixCandidate("x1-carbon", "ThinkPad X1 Carbon", @FormatCurrency(1649), [84, 78, 95], "Best keyboard, 1.1 kg carbon", "Louder under sustained load", "Keyboard", @Set($selected, "x1-carbon"))
rowFramework = MatrixCandidate("framework-13", "Framework 13", @FormatCurrency(1419), [80, 88, 82], "Modular ports and easy upgrades", "Battery trails by about 3 h", "Repairable", @Set($selected, "framework-13"))
actions = ActionStrip([aLock, aBudget, aCopy])
aLock = ActionButton("Lock finalist checklist", "primary", @ToAssistant("Lock finalist checklist", { scenario: "laptop-checklist" }))
aBudget = ActionButton("Tighten budget under $1,500", "secondary", @PatchSurface("laptop-budget", "Tighten budget under $1,500"))
aCopy = ActionButton("Copy shortlist", "ghost", @CopySummary("Shortlist", "MacBook Air 14 at $1,299 leads on battery, silence and price."))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "laptop",
    title: "Laptop & Gear Decision Matrix",
    prompt: "Compare laptops and pick the right gear",
    tag: "Purchase",
    keywords: &[
        "laptop",
        "macbook",
        "thinkpad",
        "framework",
        "gear",
        "computer",
        "compare",
        "purchase",
        "buy",
        "decision matrix",
        "battery",
    ],
    program: PROGRAM,
};
