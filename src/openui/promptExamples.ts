/**
 * Few-shot OpenUI Lang programs for the Forma system prompt: one finance
 * surface and four non-finance surfaces proving the library speaks every
 * domain (kilometres, minutes, hours) without forcing currency formatting.
 * Every program here parses with zero errors against `formaLibrary`.
 */

export const runwayExample = `$monthly = 9800
$plan = "hold"
root = Surface([head, metrics, coverage, burn, choices, next])
head = SurfaceHeader("Runway", "Plan", "Refine", @ToAssistant("Refine my runway plan", { surface: "runway" }))
metrics = MetricStrip([MetricTile("Cash on hand", @FormatCurrency(184200), "Across 2 accounts", "neutral"), MetricTile("Monthly burn", @FormatCurrency($monthly), "Drag to test", "neutral"), MetricTile("Runway", @Round(184200 / $monthly, 1) + " mo", "Target is 24 months", "positive")])
coverage = SparkBar("Runway vs 24-month target", @Round(184200 / $monthly, 1), 24, "Grows as the burn falls")
burn = SliderControl("burn", "Monthly burn", $monthly, 6000, 16000, 100, "$", "/ mo")
choices = ComparisonBoard("Hold or hire", $plan, [OptionRow("hold", "Hold the team", @FormatCurrency(9800) + " / mo", 82, "Ships the current roadmap on time", "No senior hire before June", "Balanced", @ToAssistant("Hold the team", { surface: "runway" })), OptionRow("hire", "Hire one senior", @FormatCurrency(12800) + " / mo", 64, "Two tracks ship in parallel", "Runway drops to 14.4 months", "Faster", @ToAssistant("Hire one senior", { surface: "runway" }))])
next = ActionStrip([ActionButton("Copy plan", "primary", @CopySummary("Runway plan", "Hold the team at $9,800 per month.")), ActionButton("Compare scenarios", "secondary", @PatchSurface("runway-compare", "Compare scenarios"))])`;

export const trainingExample = `$weeklyKm = 32
$level = "Base"
$phase = "All"
$t1 = true
$t2 = false
$t3 = false
$t4 = false
root = Surface([head, metrics, controls, plan, next])
head = SurfaceHeader("Half-marathon · 10 weeks", "10-week plan", "Copy plan", @CopySummary("Half-marathon plan", "Base phase at " + $weeklyKm + " km per week."))
metrics = MetricStrip([mKm, mLong, mLevel])
mKm = MetricTile("Weekly distance", $weeklyKm + " km", "Peak is 48 km", "signal")
mLong = MetricTile("Long run", @Round($weeklyKm * 0.35, 0) + " km", "Sunday long run", "neutral")
mLevel = MetricTile("Phase", $level, "Current training block", "positive")
controls = ControlPanel("Shape the block", [slKm, level, spark])
slKm = SliderControl("weeklyKm", "Weekly kilometres", $weeklyKm, 18, 55, 2, null, " km")
level = SelectControl("level", "Experience level", $level, ["Beginner", "Base", "Build", "Peak"])
spark = SparkBar("Weekly load vs peak week", $weeklyKm, 48, "48 km peak week")
plan = TimelineBoard("10-week plan", $phase, [t1, t2, t3, t4])
t1 = TimelineItem("easy", "Base", "Easy aerobic runs three times a week", "Mon · Wed · Fri", $t1, "30-45 min at a comfortable effort")
t2 = TimelineItem("long", "Base", "Sunday long run plus strides", "Sunday", $t2, "Build to 90 minutes")
t3 = TimelineItem("tempo", "Build", "Threshold session with warm-up", "Wednesday", $t3, "20 min at threshold effort")
t4 = TimelineItem("taper", "Taper", "Short shakeout runs, fresh legs", "Race week", $t4, "Trust the work, rest well")
next = ActionStrip([aCopy, aAdd])
aCopy = ActionButton("Copy training plan", "primary", @CopySummary("Half-marathon plan", "Weekly distance " + $weeklyKm + " km, phase " + $level + "."))
aAdd = ActionButton("Add threshold session", "secondary", @PatchSurface("add-train-option", "Add threshold session"))`;

export const cityChoiceExample = `$pick = "lisbon"
$wCommute = 45
$wCalm = 30
$wSun = 25
root = Surface([head, board, next])
head = SurfaceHeader("Choose your base city", "3 cities", "Copy shortlist", @CopySummary("City shortlist", "Lisbon leads on calm and short commutes."))
board = WeightedMatrix("City trade-offs", $pick, [wCommute, wCalm, wSun], [lis, por, val])
wCommute = MatrixCriterion("commute", "Commute", $wCommute)
wCalm = MatrixCriterion("calm", "Calm streets", $wCalm)
wSun = MatrixCriterion("sun", "Sunshine", $wSun)
lis = MatrixCandidate("lisbon", "Lisbon", "25 min commute", [88, 76, 92], "Ocean light and walkable hills", "Summer rents move fast", "Calm", @Set($pick, "lisbon"))
por = MatrixCandidate("porto", "Porto", "40 min commute", [72, 84, 74], "River views, quieter evenings", "Fewer direct flights", "Quieter", @Set($pick, "porto"))
val = MatrixCandidate("valencia", "Valencia", "Remote · GMT+1", [80, 68, 95], "Beach mornings, mild winters", "Midday heat in August", "Sunniest", @Set($pick, "valencia"))
next = ActionStrip([aCopy, aAdd])
aCopy = ActionButton("Copy city shortlist", "primary", @CopySummary("City shortlist", "Lisbon for balance, Valencia for sun."))
aAdd = ActionButton("Add a city", "secondary", @PatchSurface("add-city-option", "Add a city"))`;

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
next = ActionStrip([aCopy, aRebalance])
aCopy = ActionButton("Copy triage plan", "primary", @CopySummary("Incident triage", "Live handling first, then fix and review."))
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
next = ActionStrip([aCopy, aCompare])
aCopy = ActionButton("Copy choice", "primary", @CopySummary("Database choice", "PostgreSQL by default, Redis for read speed."))
aCompare = ActionButton("Compare two", "secondary", @PatchSurface("compare-databases", "Compare two"))`;

/** All few-shot programs, finance first, in prompt order. */
export const formaPromptExamples = [runwayExample, trainingExample, cityChoiceExample, incidentExample, databaseExample];
