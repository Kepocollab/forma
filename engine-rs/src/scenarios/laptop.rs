//! Scenario 2 — Laptop & Gear Decision Matrix (balanced cockpit board).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, board, actions])
$selected = "air-m4"
$wBattery = 45
$wValue = 30
$wPortability = 25
header = SurfaceHeader("Laptop & Gear Decision Matrix", "3 finalists", "Copy shortlist", @CopySummary("Shortlist", "MacBook Air 14 leads on battery and silence."))
board = WeightedMatrix("Weighted finalists", $selected, [wBattery, wValue, wPortability], [rowAir, rowX1, rowFramework])
wBattery = MatrixCriterion("w-battery", "Battery", $wBattery)
wValue = MatrixCriterion("w-value", "Value", $wValue)
wPortability = MatrixCriterion("w-portability", "Portability", $wPortability)
rowAir = MatrixCandidate("air-m4", "MacBook Air 14", @FormatCurrency(1299), [96, 92, 86], "18 h battery, fanless silent", "Base ships with 8 GB memory", "Best battery", @Set($selected, "air-m4"))
rowX1 = MatrixCandidate("x1-carbon", "ThinkPad X1 Carbon", @FormatCurrency(1649), [84, 78, 95], "Best keyboard, 1.1 kg carbon", "Louder under sustained load", "Keyboard", @Set($selected, "x1-carbon"))
rowFramework = MatrixCandidate("framework-13", "Framework 13", @FormatCurrency(1419), [80, 88, 82], "Modular ports and easy upgrades", "Battery trails by about 3 h", "Repairable", @Set($selected, "framework-13"))
actions = ActionStrip([aLock, aBudget])
aLock = ActionButton("Lock finalist checklist", "primary", @ToAssistant("Lock finalist checklist", { scenario: "laptop-checklist" }))
aBudget = ActionButton("Tighten budget under $1,500", "secondary", @PatchSurface("laptop-budget", "Tighten budget under $1,500"))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "laptop",
    title: "Laptop & Gear Decision Matrix",
    prompt: "Compare laptops under budget and pick the best fit",
    tag: "Decision",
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
