export const laptopProgram = {
  title: "Laptop decision matrix",
  code: `root = Surface([header, metrics, board, actions])
$pick = "framebook"
$budget = 1500
header = SurfaceHeader("Laptop decision", "4 shortlisted", "Copy verdict", @CopySummary("Laptop shortlist", verdictText))
verdictText = "Framebook 14 leads on value at " + @FormatCurrency(1299) + " with the strongest weighted score."
metrics = MetricStrip([budgetTile, bestTile, scoreTile, spreadTile])
budgetTile = MetricTile("Budget ceiling", @FormatCurrency($budget), "tax not included", "neutral")
bestTile = MetricTile("Best value", "Framebook 14", "92 / 100 weighted", "positive")
scoreTile = MetricTile("Battery winner", "Airbook 13", "14 h of light use", "signal")
spreadTile = MetricTile("Top spread", "11 points", "three options are close", "warning")
board = ComparisonBoard("Pick your next laptop", $pick, [framebook, airbook, proSlate, gamebook])
framebook = OptionRow("framebook", "Framebook 14", @FormatCurrency(1299), 92, "16 GB memory in the mid tier", "Base model ships with 8 GB", "Best value", @Set($pick, "framebook"))
airbook = OptionRow("airbook", "Airbook 13", @FormatCurrency(1099), 84, "14 h battery at 1.1 kg", "13-inch screen may feel small", "Lightest", @Set($pick, "airbook"))
proSlate = OptionRow("proslate", "ProSlate 15", @FormatCurrency(1899), 88, "Fastest chip and best display", "Pushes past the budget", "Fastest", @Set($pick, "proslate"))
gamebook = OptionRow("gamebook", "Gamebook 16", @FormatCurrency(1499), 79, "High-refresh 16-inch panel", "Battery lasts half a day", null, @Set($pick, "gamebook"))
actions = ActionStrip([checklistButton, rerankButton])
checklistButton = ActionButton("Build pre-purchase checklist", "primary", @ToAssistant("Build my laptop pre-purchase checklist", { scenario: "laptop-checklist" }))
rerankButton = ActionButton("Guard the budget", "secondary", @PatchSurface("laptop-budget", "Budget guard"))
`,
} as const;

export const laptopChecklistProgram = {
  title: "Laptop pre-purchase checklist",
  code: `root = Surface([header, progress, checklist, actions])
$budgetChecked = false
$specsChecked = false
$returnsChecked = false
$warrantyChecked = false
header = SurfaceHeader("Pre-purchase checklist", "Before checkout", "Copy list", @CopySummary("Laptop checklist", checklistText))
checklistText = "Verify budget, memory, returns and warranty before checkout."
progress = MetricStrip([progressTile])
progressTile = MetricTile("Checks complete", @Percent(($budgetChecked ? 1 : 0) + ($specsChecked ? 1 : 0) + ($returnsChecked ? 1 : 0) + ($warrantyChecked ? 1 : 0), 4), "four checks before checkout", "signal")
checklist = ChecklistBoard("Verify before checkout", [budgetItem, specsItem, returnsItem, warrantyItem])
budgetItem = CheckItem("budget", "Budget includes tax and accessories", $budgetChecked, "Framebook lands at $1,299 before tax.")
specsItem = CheckItem("specs", "Confirm memory and storage fit your work", $specsChecked, "16 GB memory, 512 GB storage target.")
returnsItem = CheckItem("returns", "Check the return window and restocking fee", $returnsChecked, "14 days preferred.")
warrantyItem = CheckItem("warranty", "Decide on extended warranty", $warrantyChecked, "Skip unless accidental damage is covered.")
actions = ActionStrip([doneButton, backButton])
doneButton = ActionButton("Finalize this pick", "primary", @ToAssistant("Finalize my laptop shortlist and compare checkout totals", { scenario: "laptop" }))
backButton = ActionButton("Back to the matrix", "ghost", @ToAssistant("Open my laptop decision matrix", { scenario: "laptop" }))
`,
} as const;
