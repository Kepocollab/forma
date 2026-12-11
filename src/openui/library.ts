import type { PromptOptions } from "@openuidev/lang-core";
import { createLibrary } from "@openuidev/react-lang";
import { CopySummary, PatchSurface } from "./actions";
import {
  CompoundSeries,
  CompoundTotal,
  FormatCurrency,
  HoursPerDay,
  LinearSeries,
  MonthlyAmount,
  OffsetSeries,
  Percent,
} from "./functions";
import {
  ActionButton,
  ActionStrip,
  ControlPanel,
  MetricStrip,
  MetricTile,
  ProjectionChart,
  SectionGrid,
  SparkBar,
  Surface,
  SurfaceHeader,
} from "./components/LayoutComponents";
import {
  BudgetSlice,
  BudgetSplit,
  CheckItem,
  ChecklistBoard,
  ChoiceBar,
  ComparisonBoard,
  MatrixCandidate,
  MatrixCriterion,
  OptionRow,
  SliderControl,
  TimelineBoard,
  TimelineItem,
  WeightedMatrix,
} from "./components/InteractiveComponents";

/**
 * Forma's real OpenUI library: calm layout blocks, reactive controls, pure
 * `@Functions` and host-delivered `@Actions`. This is the single contract used
 * by both the browser `<Renderer />` and the system prompt.
 */
export const formaLibrary = createLibrary({
  id: "forma-slow-burn",
  root: "Surface",
  components: [
    Surface,
    SurfaceHeader,
    MetricStrip,
    MetricTile,
    ProjectionChart,
    SparkBar,
    SliderControl,
    ChoiceBar,
    ComparisonBoard,
    OptionRow,
    WeightedMatrix,
    MatrixCriterion,
    MatrixCandidate,
    BudgetSplit,
    BudgetSlice,
    TimelineBoard,
    TimelineItem,
    ChecklistBoard,
    CheckItem,
    ActionStrip,
    ActionButton,
    ControlPanel,
    SectionGrid,
  ],
  componentGroups: [
    {
      name: "Surface",
      components: ["Surface", "SurfaceHeader"],
      notes: ["Start every program at root = Surface([...]) with one SurfaceHeader first."],
    },
    {
      name: "Numbers",
      components: ["MetricStrip", "MetricTile", "ProjectionChart", "SparkBar", "BudgetSplit", "BudgetSlice"],
      notes: [
        "MetricTile only inside MetricStrip; pass tiles most important first.",
        "Use ProjectionChart with @CompoundSeries and @LinearSeries for live horizon curves.",
        "Use BudgetSplit with BudgetSlice rows for live proportional money or time allocations.",
      ],
    },
    {
      name: "Controls",
      components: ["SliderControl", "ChoiceBar", "ControlPanel", "SectionGrid"],
      notes: ["Bind SliderControl and ChoiceBar values to $variables so reads stay live."],
    },
    {
      name: "Decisions",
      components: [
        "WeightedMatrix",
        "MatrixCriterion",
        "MatrixCandidate",
        "ComparisonBoard",
        "OptionRow",
        "TimelineBoard",
        "TimelineItem",
        "ChecklistBoard",
        "CheckItem",
      ],
      notes: [
        "MatrixCriterion and MatrixCandidate only inside WeightedMatrix; OptionRow only inside ComparisonBoard.",
        "TimelineItem only inside TimelineBoard; CheckItem only inside ChecklistBoard.",
      ],
    },
    {
      name: "Actions",
      components: ["ActionStrip", "ActionButton"],
      notes: ["ActionButton only inside ActionStrip; use at most one primary per strip."],
    },
  ],
  functions: [
    FormatCurrency,
    Percent,
    CompoundTotal,
    CompoundSeries,
    LinearSeries,
    MonthlyAmount,
    HoursPerDay,
    OffsetSeries,
  ],
  actions: [CopySummary, PatchSurface],
});

const runwayExample = `$monthly = 9800
$plan = "hold"
root = Surface([head, metrics, coverage, burn, choices, next])
head = SurfaceHeader("Runway", "Plan", "Refine", @ToAssistant("Refine my runway plan", { surface: "runway" }))
metrics = MetricStrip([MetricTile("Cash on hand", @FormatCurrency(184200), "Across 2 accounts", "neutral"), MetricTile("Monthly burn", @FormatCurrency($monthly), "Drag to test", "neutral"), MetricTile("Runway", @Round(184200 / $monthly, 1) + " mo", "Target is 24 months", "positive")])
coverage = SparkBar("Runway vs 24-month target", @Round(184200 / $monthly, 1), 24, "Grows as the burn falls")
burn = SliderControl("burn", "Monthly burn", $monthly, 6000, 16000, 100, "$", "/ mo")
choices = ComparisonBoard("Hold or hire", $plan, [OptionRow("hold", "Hold the team", @FormatCurrency(9800) + " / mo", 82, "Ships the current roadmap on time", "No senior hire before June", "Balanced", @ToAssistant("Hold the team", { surface: "runway" })), OptionRow("hire", "Hire one senior", @FormatCurrency(12800) + " / mo", 64, "Two tracks ship in parallel", "Runway drops to 14.4 months", "Faster", @ToAssistant("Hire one senior", { surface: "runway" }))])
next = ActionStrip([ActionButton("Copy plan", "primary", @CopySummary("Runway plan", "Hold the team at $9,800 per month.")), ActionButton("Compare scenarios", "secondary", @PatchSurface("runway-compare", "Compare scenarios"))])`;

const weeklyExample = `$focus = "Deep work"
$pricing = false
$interviews = false
$review = true
root = Surface([head, focus, plan, next])
head = SurfaceHeader("Weekly reset", "3 items", "Copy summary", @CopySummary("Weekly reset", "Protect two deep-work mornings and ship the pricing page."))
focus = ChoiceBar("focus", "Primary focus", $focus, ["Deep work", "Shipping", "Hiring", "Recovery"])
plan = ChecklistBoard("This week", [CheckItem("pricing", "Ship the pricing page", $pricing, "due Thu"), CheckItem("interviews", "Run two interviews", $interviews, "due Fri"), CheckItem("review", "Review the roadmap", $review, "done")])
next = ActionStrip([ActionButton("Plan my week", "primary", @ToAssistant("Plan my week around " + $focus, { surface: "weekly" })), ActionButton("Adjust items", "ghost", @PatchSurface("weekly-items", "Adjust items"))])`;

/** Prompt options shared by the local engine and the Gateway proxy. */
export const formaPromptOptions: PromptOptions = {
  preamble:
    "Forma turns one answer into one calm, directly manipulable surface instead of a wall of text. Build the smallest surface that answers the question, then let the user drag, toggle and choose instead of asking again.",
  bindings: true,
  builtinFunctions: true,
  additionalRules: [
    "One Surface per answer: exactly one SurfaceHeader first, 2–4 metrics or one board, then at most one ActionStrip. No greeting, no closing summary.",
    "Declare state above root ($monthly = 9800, $focus = \"Deep work\") and bind it: SliderControl(..., $monthly, ...), ChoiceBar(..., $focus, ...), ComparisonBoard(..., $plan, ...), CheckItem(..., $pricing, ...). Every read of the same $variable updates live.",
    "Format numbers with @FormatCurrency, @Percent, @MonthlyAmount, @CompoundTotal or @HoursPerDay; build reactive curve series with @CompoundSeries and @LinearSeries, and shift a series by closing costs or initial capital with @OffsetSeries. String props take formatted strings; number props take raw numbers.",
    "MetricTile only inside MetricStrip; ActionButton only inside ActionStrip; OptionRow only inside ComparisonBoard; CheckItem only inside ChecklistBoard; MatrixCriterion/MatrixCandidate only inside WeightedMatrix; BudgetSlice only inside BudgetSplit; TimelineItem only inside TimelineBoard. Lists always use [ ... ], even for one item.",
    "Group related controls with ControlPanel; use SectionGrid(\"2\", [...]) or SectionGrid(\"3\", [...]) for columns. Never put a bordered board inside another bordered block.",
    "Copy is short and factual. No emoji, no marketing adjectives, no invented numbers.",
  ],
  examples: [runwayExample, weeklyExample],
};
