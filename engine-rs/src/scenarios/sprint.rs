//! Scenario 3 — Weekly Deep-Work Sprint Planner (2-column cockpit).

use super::Scenario;

pub const PROGRAM: &str = r#"root = Surface([header, grid, actions])
$focus = 22
$mode = "Maker"
$phase = "All"
$c1 = true
$c2 = false
$c3 = false
$c4 = false
header = SurfaceHeader("Weekly Deep-Work Sprint Planner", "Weekly sprint", "Copy sprint", @CopySummary("Sprint plan", $mode + " mode, " + $focus + " deep-work hours."))
grid = SectionGrid("2", [controls, sprintList])
controls = ControlPanel("Shape the week", [metrics, slFocus, mode, spark])
metrics = MetricStrip([mFocus, mDaily, mMode])
mFocus = MetricTile("Deep-work hours", $focus + " h", "32 h target", "signal")
mDaily = MetricTile("Per workday", @HoursPerDay($focus, 5), "5 workdays", "neutral")
mMode = MetricTile("Sprint mode", $mode, $mode == "Maker" ? "Maker blocks" : ($mode == "Manager" ? "Manager blocks" : "Balanced split"), "positive")
slFocus = SliderControl("focus", "Deep-work hours", $focus, 8, 40, 2, null, " h")
mode = ChoiceBar("mode", "Mode", $mode, ["Maker", "Manager", "Hybrid"])
spark = SparkBar("Focus hours vs 32 h target", $focus, 32, "32 h focus target")
sprintList = TimelineBoard("Sprint timeline", $phase, [m1, m2, m3, m4])
m1 = TimelineItem("mornings", "Mon–Tue", "Block two 90-minute maker mornings", "09:00–12:00", $c1, "Protected deep-work blocks")
m2 = TimelineItem("batching", "Wed–Thu", "Batch meetings into two afternoons", "13:30–16:30", $c2, "Keep mornings clear")
m3 = TimelineItem("shipping", "Friday", "Ship one shippable slice by Friday", "Demo ready", $c3, "Focus on one complete increment")
m4 = TimelineItem("shutdown", "Friday", "Write a 10-minute shutdown note", "17:30", $c4, "Close the loop cleanly")
actions = ActionStrip([aEnergy, aProtect, aReset])
aEnergy = ActionButton("Review weekly energy budget", "primary", @ToAssistant("Review weekly energy budget", { scenario: "savings" }))
aProtect = ActionButton("Protect mornings only", "secondary", @PatchSurface("sprint-protect", "Protect mornings only"))
aReset = ActionButton("Reset week", "ghost", Action([@Reset($c1), @Reset($c2), @Reset($c3), @Reset($c4)]))
"#;

pub const SCENARIO: Scenario = Scenario {
    id: "sprint",
    title: "Weekly Deep-Work Sprint Planner",
    prompt: "Plan a realistic sprint and protect daily deep work",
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
