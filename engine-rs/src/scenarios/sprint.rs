//! Scenario 3 — Weekly Deep-Work Sprint Planner.

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, metrics, grid, actions])
$focus = 22
$mode = "Maker"
$c1 = true
$c2 = false
$c3 = false
$c4 = false
header = SurfaceHeader("Weekly Deep-Work Sprint Planner", "Weekly sprint", "Copy sprint", @CopySummary("Sprint plan", $mode + " mode, " + $focus + " deep-work hours."))
metrics = MetricStrip([mFocus, mDaily, mMode])
mFocus = MetricTile("Deep-work hours", $focus + " h", "Weekly target: 32 h", "signal")
mDaily = MetricTile("Per workday", @HoursPerDay($focus, 5), "Across five workdays", "neutral")
mMode = MetricTile("Sprint mode", $mode, "Protect maker blocks first", "positive")
grid = SectionGrid("2", [controls, planPanel])
controls = ControlPanel("Shape the week", [slFocus, mode])
slFocus = SliderControl("focus", "Deep-work hours", $focus, 8, 40, 2, null, " h")
mode = ChoiceBar("mode", "Mode", $mode, ["Maker", "Manager", "Hybrid"])
planPanel = ControlPanel("This week", [spark, sprintList])
spark = SparkBar("Focus hours vs 32 h target", $focus, 32, "Protect the gap before meetings land")
sprintList = ChecklistBoard("Sprint milestones", [m1, m2, m3, m4])
m1 = CheckItem("mornings", "Block two 90-minute maker mornings", $c1, "Mon + Tue, 9:00")
m2 = CheckItem("batching", "Batch meetings into two afternoons", $c2, "Wed + Thu")
m3 = CheckItem("shipping", "Ship one shippable slice by Friday", $c3, "Demo ready")
m4 = CheckItem("shutdown", "Write a 10-minute shutdown note", $c4, "Friday, 17:30")
actions = ActionStrip([aProtect, aEnergy, aReset])
aProtect = ActionButton("Protect mornings only", "secondary", @PatchSurface("sprint-protect", "Protect mornings only"))
aEnergy = ActionButton("Review weekly energy budget", "primary", @ToAssistant("Review weekly energy budget", { scenario: "savings" }))
aReset = ActionButton("Reset week", "ghost", Action([@Reset($c1), @Reset($c2), @Reset($c3), @Reset($c4)]))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "sprint",
    title: "Weekly Deep-Work Sprint Planner",
    prompt: "Plan a focused deep-work sprint week",
    tag: "Focus",
    keywords: &[
        "sprint",
        "deep work",
        "focus",
        "weekly plan",
        "calendar",
        "energy",
        "maker",
        "schedule",
        "milestones",
    ],
    program: PROGRAM,
};
