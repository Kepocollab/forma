/**
 * Representative root-first OpenUI Lang 1.0 few-shot examples shared by
 * Forma's direct and cloud system prompts.
 * Every example starts with `root = Surface([...])` on line 1 and parses
 * with zero errors, zero unresolved refs, and zero orphaned statements.
 */
export const formaPromptExamples: readonly string[] = [
  `root = Surface([timer])
$t = ""
timer = KitchenTimer("Pasta", 9, $t, "en")`,
  `root = Surface([head, board])
$pick = "opt0"
$w0 = 40
$w1 = 35
$w2 = 25
head = SurfaceHeader("MacBook Air vs ThinkPad", "2 finalists", "Copy summary", @CopySummary("MacBook Air vs ThinkPad", "Weighted laptop comparison"))
board = WeightedMatrix("Decision criteria", $pick, [c0, c1, c2], [o0, o1])
c0 = MatrixCriterion("perf", "Performance", $w0)
c1 = MatrixCriterion("auto", "Battery", $w1)
c2 = MatrixCriterion("prix", "Value", $w2)
o0 = MatrixCandidate("opt0", "MacBook Air", "1.24 kg · M3", [85, 92, 78], "All-day battery", "Fewer ports", "", @Set($pick, "opt0"))
o1 = MatrixCandidate("opt1", "ThinkPad", "1.38 kg · X1", [84, 79, 82], "Keyboard & ports", "Shorter battery", "", @Set($pick, "opt1"))`,
  `root = Surface([env])
$stEnv = ""
env = WeeklyEnvelopes(["Groceries:90:55", "Dining:40:18", "Transit:25:15"], $stEnv, "en")`,
  `root = Surface([bill])
$stBill = ""
bill = BillSplit("Bistro Central", ["You", "Maya", "Sam", "Leo"], ["Pasta:18:1,0,0,0", "Pizza:16:0,1,1,0", "Salad:12:0,0,0,1", "Wine:24:1,1,1,1"], 10, $stBill, "en")`,
  `root = Surface([commit])
$stCommit = ""
commit = GitCommitBox("forma-app", "feat/actions", ["src/openui/actions.ts", "src/desktop/DesktopOpenUiOverlay.tsx"], $stCommit, "en")`,
  `root = Surface([mail])
$stGmail = ""
mail = GmailStack("unread", "invoice", $stGmail, "en")`,
  `root = Surface([menu, shop])
$stMenu = ""
$stShop = ""
menu = WeeklyMenu(["Mon dinner: Lentil curry", "Tue dinner: Roast chicken", "Wed lunch: Zucchini gratin"], $stMenu, "en")
shop = ShoppingList("Week groceries", ["Red lentils", "2 avocados", "Plain yogurt", "Olive oil"], $stShop, "en")`,
  `root = Surface([routine, countdown])
$stRoutine = ""
$stCountdown = ""
routine = MorningRoutine("08:30", ["Douche:10", "Petit-déj:15", "Relecture dossier:20"], $stRoutine, "fr")
countdown = CountdownBlock(["Lancement:2027-03-15"], $stCountdown, "fr")`,
  `root = Surface([ask])
ask = OutilClarify("Which tool should I open for your week?", ["Weekly meal planner", "Weekly cash envelopes", "Habit tracker"], "en")`,
  `root = Surface([head, kpis, split])
$s0 = 86.96
$s1 = 9.47
$s2 = 3.57
head = SurfaceHeader("Invoice #2026-041", "Studio Atelier Nord", "Copy summary", @CopySummary("Invoice #2026-041", "Total 517.50 EUR: Design 450.00, Hosting 49.00, Support 18.50"))
kpis = MetricStrip([m0, m1, m2])
m0 = MetricTile("Total due", "517.50 EUR", "Paid")
m1 = MetricTile("Client", "Studio Atelier Nord")
m2 = MetricTile("Items", "3 lines")
split = BudgetSplit("Cost breakdown", 517.5, "", [b0, b1, b2], "€")
b0 = BudgetSlice("s0", "Design sprint", $s0, null, "signal", 450)
b1 = BudgetSlice("s1", "Cloud hosting", $s1, null, "positive", 49)
b2 = BudgetSlice("s2", "Priority support", $s2, null, "warning", 18.5)`,
];
