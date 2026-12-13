/**
 * Few-shot OpenUI Lang programs for the Forma system prompt: 8 distinct tool
 * archetypes unlocking the full Forma component library. Every example starts
 * with `root = Surface(...)` and parses with zero errors against `formaLibrary`.
 */

export const runwayExample = `$monthly = 9800
$plan = "hold"
root = Surface([head, metrics, coverage, burn, choices, next])
head = SurfaceHeader("Runway", "Plan", "Copy plan", @CopySummary("Runway plan", "Hold the team at $9,800 per month."))
metrics = MetricStrip([MetricTile("Cash on hand", @FormatCurrency(184200)), MetricTile("Monthly burn", @FormatCurrency($monthly)), MetricTile("Runway", @Round(184200 / $monthly, 1) + " mo")])
coverage = SparkBar("Runway vs 24-month target", @Round(184200 / $monthly, 1), 24)
burn = SliderControl("burn", "Monthly burn", $monthly, 6000, 16000, 100, "$", "/ mo")
choices = ComparisonBoard("Hold or hire", $plan, [OptionRow("hold", "Hold the team", @FormatCurrency(9800) + " / mo", 82, "Ships the current roadmap on time", "No senior hire before June", "Balanced", @ToAssistant("Hold the team", { surface: "runway" })), OptionRow("hire", "Hire one senior", @FormatCurrency(12800) + " / mo", 64, "Two tracks ship in parallel", "Runway drops to 14.4 months", "Faster", @ToAssistant("Hire one senior", { surface: "runway" }))])
next = ActionStrip([ActionButton("Compare scenarios", "secondary", @PatchSurface("runway-compare", "Compare scenarios"))])`;

export const trainingExample = `$weeklyKm = 32
$level = "Base"
$phase = "All"
$t1 = true
$t2 = false
$t3 = false
$t4 = false
root = Surface([head, grid, next])
head = SurfaceHeader("Half-marathon · 10 weeks", "10-week plan", "Copy plan", @CopySummary("Half-marathon plan", "Base phase at " + $weeklyKm + " km per week."))
grid = SectionGrid("2", [controls, visualPanel])
controls = ControlPanel("Shape the block", [slKm, level])
slKm = SliderControl("weeklyKm", "Weekly kilometres", $weeklyKm, 18, 55, 2, null, " km")
level = SelectControl("level", "Experience level", $level, ["Beginner", "Base", "Build", "Peak"])
visualPanel = ControlPanel("", [metrics, plan])
metrics = MetricStrip([mKm, mLong, mLevel])
mKm = MetricTile("Weekly distance", $weeklyKm + " km")
mLong = MetricTile("Long run", @Round($weeklyKm * 0.35, 0) + " km")
mLevel = MetricTile("Phase", $level)
plan = TimelineBoard("10-week plan", $phase, [t1, t2, t3, t4])
t1 = TimelineItem("easy", "Base", "Easy aerobic runs three times a week", "Mon · Wed · Fri", $t1, "30-45 min at a comfortable effort")
t2 = TimelineItem("long", "Base", "Sunday long run plus strides", "Sunday", $t2, "Build to 90 minutes")
t3 = TimelineItem("tempo", "Build", "Threshold session with warm-up", "Wednesday", $t3, "20 min at threshold effort")
t4 = TimelineItem("taper", "Taper", "Short shakeout runs, fresh legs", "Race week", $t4, "Trust the work, rest well")
next = ActionStrip([aAdd])
aAdd = ActionButton("Add threshold session", "secondary", @PatchSurface("add-train-option", "Add threshold session"))`;

export const cityChoiceExample = `root = Surface([head, board])
$pick = "lisbon"
$wCommute = 45
$wCalm = 30
$wSun = 25
head = SurfaceHeader("Choose a base city", "3 cities")
board = WeightedMatrix("City trade-offs", $pick, [wCommute, wCalm, wSun], [lis, por, val])
wCommute = MatrixCriterion("commute", "Commute", $wCommute)
wCalm = MatrixCriterion("calm", "Calm streets", $wCalm)
wSun = MatrixCriterion("sun", "Sunshine", $wSun)
lis = MatrixCandidate("lisbon", "Lisbon", "25 min commute", [88, 76, 92], "Walkable hills", "Summer rents", "Calm", @Set($pick, "lisbon"))
por = MatrixCandidate("porto", "Porto", "40 min commute", [72, 84, 74], "River views", "Fewer flights", "Quieter", @Set($pick, "porto"))
val = MatrixCandidate("valencia", "Valencia", "Remote · GMT+1", [80, 68, 95], "Mild winters", "August heat", "Sunniest", @Set($pick, "valencia"))`;

export const incidentExample = `$cadence = "Weekly"
$b1 = 30
$b2 = 45
$b3 = 25
$c1 = true
$c2 = false
$c3 = false
root = Surface([head, split, cadence, checks, next])
head = SurfaceHeader("Incident triage · this week", "20 h", "Copy triage", @CopySummary("Incident triage", "45% of the week on live incidents, 30% on fix work."))
split = BudgetSplit("Where the week goes", 20, " h", [slFix, slLive, slReview], null)
slFix = BudgetSlice("fix", "Fix and verify", $b1, 30, "signal")
slLive = BudgetSlice("live", "Live incident handling", $b2, 45, "warning")
slReview = BudgetSlice("review", "Post-incident review", $b3, 25, "positive")
cadence = SelectControl("cadence", "Review cadence", $cadence, ["Daily", "Weekly", "After each incident"])
checks = ChecklistBoard("Tonight", [c1, c2, c3])
c1 = CheckItem("logs", "Pin the failing deploy logs", $c1, "done")
c2 = CheckItem("comms", "Post the customer update", $c2, "due soon")
c3 = CheckItem("review", "Schedule the blameless review", $c3, "due Fri")
next = ActionStrip([aRebalance])
aRebalance = ActionButton("Rebalance hours", "secondary", @PatchSurface("rebalance-hours", "Rebalance hours"))`;

export const databaseExample = `$db = "postgres"
$compact = false
root = Surface([head, table, compact, next])
head = SurfaceHeader("Choose a cloud database", "6 options", "Copy choice", @CopySummary("Database choice", "PostgreSQL is the balanced default; Redis and SQLite lead on read speed."))
table = DataTable("Latency and throughput", ["Database", "p95 read", "Writes / s", "Home region"], [rPg, rMy, rLite, rMongo, rRedis, rClick], $db)
rPg = TableRow("postgres", ["PostgreSQL", "12 ms", "9,400 ops/s", "EU-Central"], "Default pick", @Set($db, "postgres"))
rMy = TableRow("mysql", ["MySQL", "18 ms", "11,200 ops/s", "EU-West"], null, @Set($db, "mysql"))
rLite = TableRow("sqlite", ["SQLite", "3 ms", "1,800 ops/s", "Edge"], "Embedded", @Set($db, "sqlite"))
rMongo = TableRow("mongodb", ["MongoDB", "9 ms", "10,600 ops/s", "Global"], null, @Set($db, "mongodb"))
rRedis = TableRow("redis", ["Redis", "1 ms", "48,000 ops/s", "In-memory"], null, @Set($db, "redis"))
rClick = TableRow("clickhouse", ["ClickHouse", "24 ms", "72,500 ops/s", "EU-Central"], "Analytics", @Set($db, "clickhouse"))
compact = ToggleSwitch("compact-rows", "Compact rows", $compact, "Denser rows for small screens")
next = ActionStrip([aCompare])
aCompare = ActionButton("Compare two", "secondary", @PatchSurface("compare-databases", "Compare two"))`;

export const projectionExample = `root = Surface([head, grid])
$monthlySave = 650
$years = "5"
months = $years == "10" ? 120 : ($years == "20" ? 240 : 60)
head = SurfaceHeader("Savings over time", "No interest assumption", "Copy plan", @CopySummary("Savings", @FormatCurrency(@CompoundTotal($monthlySave, 0, months), "$") + " over " + $years + " years"))
grid = SectionGrid("2", [chart, controls])
chart = ProjectionChart("Savings balance", @CompoundSeries($monthlySave, 0, months), $years + " years", null, null, "$")
controls = ControlPanel("Inputs", [horizonPick, slSave])
horizonPick = ChoiceBar("years", "Years", $years, ["5", "10", "20"])
slSave = SliderControl("monthlySave", "Monthly saving", $monthlySave, 200, 1500, 50, "$", "/ mo")`;

export const savingsGoalExample = `root = Surface([head, grid])
$monthlySave = 650
$horizon = "5 yr"
$autoBoost = false
months = $horizon == "3 yr" ? 36 : ($horizon == "10 yr" ? 120 : 60)
rate = $autoBoost ? 7 : 5
head = SurfaceHeader("Savings goal", $horizon, "Copy plan", @CopySummary("Savings", @FormatCurrency(@CompoundTotal($monthlySave, rate, months), "$") + " in " + $horizon))
grid = SectionGrid("2", [visuals, controls])
visuals = ControlPanel("", [metrics, chart])
metrics = MetricStrip([mMonthly, mTotal, mTarget])
mMonthly = MetricTile("Monthly deposit", @FormatCurrency($monthlySave, "$"))
mTotal = MetricTile("Projected total", @FormatCurrency(@CompoundTotal($monthlySave, rate, months), "$"))
mTarget = MetricTile("Target", "$45,000")
chart = ProjectionChart("Projected balance", @CompoundSeries($monthlySave, rate, months), $horizon, 45000, @LinearSeries($monthlySave, months), "$", "Projected", "Deposits", $monthlySave, 200, 1500, "Monthly deposit")
controls = ControlPanel("Adjust plan", [horizonBar, slSave, boostToggle, goalBar])
horizonBar = ChoiceBar("horizon", "Horizon", $horizon, ["3 yr", "5 yr", "10 yr"])
slSave = SliderControl("monthlySave", "Monthly deposit", $monthlySave, 200, 1500, 50, "$", "/ mo")
boostToggle = ToggleSwitch("auto-boost", "High-yield index (7%)", $autoBoost, "Compares 7% vs 5% base yield")
goalBar = SparkBar("Progress toward $45,000 target", @CompoundTotal($monthlySave, rate, months), 45000)`;

export const allocationExample = `root = Surface([head, grid])
$income = 4000
$mode = "Balanced"
$bCore = 50
$bGrowth = 30
$bReserve = 20
$keepBuffer = true
targetGrowth = $mode == "Growth" ? 40 : ($mode == "Safe" ? 20 : 30)
head = SurfaceHeader("Monthly allocation", @FormatCurrency($income, "$"))
grid = SectionGrid("2", [split, controls])
split = BudgetSplit("Budget split", $income, " / mo", [slCore, slGrowth, slReserve], "$")
slCore = BudgetSlice("core", "Core essentials", $bCore, 50, "positive")
slGrowth = BudgetSlice("growth", "Savings & growth", $bGrowth, targetGrowth, "signal")
slReserve = BudgetSlice("reserve", "Buffer fund", $bReserve, $keepBuffer ? 20 : 10, "neutral")
controls = ControlPanel("Budget levers", [metrics, modeBar, slIncome, reserveToggle])
metrics = MetricStrip([mIncome, mGrowth])
mIncome = MetricTile("Monthly budget", @FormatCurrency($income, "$"))
mGrowth = MetricTile("Savings & growth", @FormatCurrency(@MonthlyAmount($income, $bGrowth), "$"))
modeBar = ChoiceBar("mode", "Strategy", $mode, ["Safe", "Balanced", "Growth"])
slIncome = SliderControl("income", "Monthly income", $income, 1500, 12000, 100, "$", "/ mo")
reserveToggle = ToggleSwitch("keep-buffer", "Keep 20% buffer", $keepBuffer, "Protects emergency runway")`;

export const launchPlanExample = `root = Surface([plan])
plan = ProjectPlan("Launch plan", "2027-06-03", [tResearch, tDesign, tQa, tVideo, tLaunch], $view, $selected, "2027-06-12", "en", 8, $order)
$view = "diagram"
$selected = "design"
$order = ""
$dResearch = 3
$sResearch = "todo"
tResearch = PlanTask("research", "Research", $dResearch, [], $sResearch, "scan")
$dDesign = 4
$sDesign = "todo"
tDesign = PlanTask("design", "Design", $dDesign, ["research"], $sDesign, "box")
$dQa = 2
$sQa = "todo"
tQa = PlanTask("qa", "QA", $dQa, ["design"], $sQa, "flask-conical")
$dVideo = 5
$sVideo = "todo"
tVideo = PlanTask("video", "Video", $dVideo, ["research"], $sVideo, "clapperboard")
$sLaunch = "todo"
tLaunch = PlanTask("launch", "Launch", 1, ["qa", "video"], $sLaunch, "flag", true)`;

export const storyboardExample = `root = Surface([board])
board = StoryBoard("Film de lancement", "Forma en 15 s", 15, [shot1, shot2, shot3], "fr")
shot1 = StoryShot("La demande", 0, 3, "prompt", "Planifie ma sortie")
shot2 = StoryShot("Le diagramme", 3, 9, "diagram", "")
shot3 = StoryShot("Le planning", 9, 15, "schedule", "")`;

export const evidenceChoiceExample = `root = Surface([head, choices])
$evidence = ""
head = SurfaceHeader("Two venues", "", "Copy comparison", @CopySummary("Two venues", @EvidenceSummary(["A", "B"], "Venue for the rehearsal", "en", $evidence)))
choices = EvidenceGrid(["A", "B"], "Venue for the rehearsal", "en", $evidence)`;

export const spatialExample = `root = Surface([room])
$layout = "{}"
room = SpatialBoard("Workshop layout", 4, 3, [{id: "table", label: "Worktable", w: 1.2, h: 0.6, kind: "fixture"}, {id: "shelves", label: "Shelves", w: null, h: null, kind: "object"}], $layout, "en")`;

const reviewDeckExample = `root = Surface([deck])
$deck = ""
deck = ReviewDeck("Spanish travel phrases", [{question: "Where is the station?", answer: "¿Dónde está la estación?"}, {question: "The check, please", answer: "La cuenta, por favor"}, {question: "Two tickets", answer: "Dos billetes"}], $deck, "en")`;

const editableTableExample = `root = Surface([samples, controls])
$picked = ""
$medium = "Oil"
$finish = "Matte"
samples = DataTable("Nuancier", ["Pigment", "Volume"], [garance, indigo], $picked)
garance = TableRow("garance", ["Garance", "12 mL"])
indigo = TableRow("indigo", ["Indigo", "25 mL"])
controls = ControlPanel("Preparation", [mediumPick, finishBar])
mediumPick = SelectControl("medium", "Binder", $medium, ["Oil", "Acrylic", "Tempera", "Watercolor"])
finishBar = ChoiceBar("finish", "Finish", $finish, ["Matte", "Satin", "Gloss"])`;

const itineraryActionExample = `root = Surface([head, grid])
$locations = ""
$day = "All"
$p1 = true
$p2 = false
$c1 = true
$c2 = false
head = SurfaceHeader("Kyoto weekend", "3 stops")
grid = SectionGrid("2", [stops, planPanel])
stops = PlaceBoard(["Kyoto", "Nara", "Osaka"], "en", $locations)
planPanel = ControlPanel("", [itinerary, packing])
itinerary = TimelineBoard("Schedule", $day, [t1, t2])
t1 = TimelineItem("kyoto", "Day 1", "Arashiyama morning walk", "08:30", $p1)
t2 = TimelineItem("nara", "Day 2", "Nara park and temples", "10:00", $p2)
packing = ChecklistBoard("Packing", [c1, c2])
c1 = CheckItem("pass", "IC transit card", $c1, "ready")
c2 = CheckItem("charger", "Travel adapter", $c2, "pack")`;

/** 8 distinct tool archetypes unlocking the full Forma OpenUI component library. */
export const formaPromptExamples = [
  savingsGoalExample,
  cityChoiceExample,
  allocationExample,
  launchPlanExample,
  spatialExample,
  reviewDeckExample,
  editableTableExample,
  itineraryActionExample,
];
