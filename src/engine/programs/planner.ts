export const plannerProgram = {
  title: "Daily planner",
  code: `root = Surface([header, metrics, controls, actions])
$priority = "balance"
$hours = 6
$bufferPct = 30
header = SurfaceHeader("Daily planner", "Draft for today", "Copy plan", @CopySummary("Daily plan", plannerText))
plannerText = "Plan " + $hours + " focused hours with a " + $bufferPct + "% buffer, priority " + $priority + "."
metrics = MetricStrip([focusTile, bufferTile, energyTile])
focusTile = MetricTile("Focus block", $hours + " h", "one task at a time", "positive")
bufferTile = MetricTile("Buffer", @Percent($bufferPct, 100), "kept free for surprises", "warning")
energyTile = MetricTile("Priority", $priority, "tap a segment to switch", "signal")
controls = ControlPanel("Shape the day", [hoursSlider, bufferSlider, priorityBar])
hoursSlider = SliderControl("hours", "Focused hours", $hours, 2, 10, 1, null, " h")
bufferSlider = SliderControl("buffer", "Buffer", $bufferPct, 10, 50, 5, null, "%")
priorityBar = ChoiceBar("priority", "Priority", $priority, ["ship", "balance", "recover"])
actions = ActionStrip([checklistButton])
checklistButton = ActionButton("Turn this into a checklist", "primary", @ToAssistant("Plan a shorter version of today with a checklist", { scenario: "planner" }))
`,
} as const;
