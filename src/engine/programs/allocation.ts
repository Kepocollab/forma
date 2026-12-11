export const allocationProgram = {
  title: "Allocation stress-test",
  code: `root = Surface([header, summary, grid, actions])
$essentials = 50
$buffer = 30
$growth = 20
header = SurfaceHeader("Allocation stress-test", "What if income drops?", "Copy split", @CopySummary("Allocation", allocationText))
allocationText = "Essentials " + $essentials + "%, buffer " + $buffer + "%, growth " + $growth + "%."
summary = MetricStrip([essentialsTile, bufferTile, growthTile, totalTile])
essentialsTile = MetricTile("Essentials", @Percent($essentials, 100), "rent, food, transport", "neutral")
bufferTile = MetricTile("Buffer", @Percent($buffer, 100), "runway for surprises", "positive")
growthTile = MetricTile("Growth", @Percent($growth, 100), "long-term investing", "signal")
totalTile = MetricTile("Allocated", @Percent($essentials + $buffer + $growth, 100), "keep this at 100%", "warning")
grid = SectionGrid("3", [essentialsSlider, bufferSlider, growthSlider])
essentialsSlider = SliderControl("essentials", "Essentials", $essentials, 30, 70, 5, null, "%")
bufferSlider = SliderControl("buffer", "Buffer", $buffer, 10, 50, 5, null, "%")
growthSlider = SliderControl("growth", "Growth", $growth, 0, 40, 5, null, "%")
actions = ActionStrip([rebalanceButton, backButton])
rebalanceButton = ActionButton("Rebalance to 50 / 30 / 20", "primary", Action([@Set($essentials, 50), @Set($buffer, 30), @Set($growth, 20)]))
backButton = ActionButton("Back to simulator", "ghost", @ToAssistant("Open my savings simulator", { scenario: "savings" }))
`,
} as const;
