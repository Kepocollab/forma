export const sprintProgram = {
  title: "Sprint planner",
  code: `root = Surface([header, metrics, controls, plan, actions])
$hours = 40
$days = 5
$scope = "core"
$phase = "All"
$deepWork = true
$buffer = false
$review = true
header = SurfaceHeader("Sprint planner", "Week 1 of 2", "Copy plan", @CopySummary("Sprint plan", sprintText))
sprintText = "Capacity " + $hours + " hours over " + $days + " days, scope set to " + $scope + "."
metrics = MetricStrip([capacityTile, focusTile, scopeTile])
capacityTile = MetricTile("Weekly capacity", $hours + " h", "across " + $days + " working days", "neutral")
focusTile = MetricTile("Focus per day", @HoursPerDay($hours, $days), "deep-work ceiling", "positive")
scopeTile = MetricTile("Scope", $scope, "tap a segment to switch", "signal")
controls = ControlPanel("Capacity", [hoursSlider, daysSlider, scopeBar])
hoursSlider = SliderControl("hours", "Committed hours", $hours, 20, 60, 5, null, " h")
daysSlider = SliderControl("days", "Working days", $days, 3, 7, 1, null, " d")
scopeBar = ChoiceBar("scope", "Sprint scope", $scope, ["core", "stretch", "polish"])
plan = TimelineBoard("Sprint timeline", $phase, [deepItem, bufferItem, reviewItem])
deepItem = TimelineItem("deep", "Mon–Tue", "Two uninterrupted deep-work blocks", "09:00–12:00", $deepWork, "Notifications off")
bufferItem = TimelineItem("buffer", "Daily", "Hold 20% for unplanned work", "Reserve 1.5 h", $buffer, "Book the buffer before the sprint starts")
reviewItem = TimelineItem("review", "Friday", "Friday demo and retro", "15:00–15:30", $review, "30 minutes with the whole team")
actions = ActionStrip([protectButton, nextButton])
protectButton = ActionButton("Protect focus time", "primary", @PatchSurface("sprint-protect", "Protect focus time"))
nextButton = ActionButton("Plan the next sprint", "secondary", @ToAssistant("Plan my next two-week sprint with balanced scope", { scenario: "sprint" }))
`,
} as const;
