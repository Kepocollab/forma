import type { PromptOptions } from "@openuidev/lang-core";
import { createLibrary } from "@openuidev/react-lang";
import { CopySummary, PatchSurface } from "./actions";
import { PlanWindow } from "./compositionFunctions";
import {
  FormatCents,
  FormatMinutes,
  QuoteBestTotal,
  QuoteGap,
  QuoteWinner,
  RemainingMinutes,
  SumCents,
  SumMinutes,
} from "./contextFunctions";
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
  DataTable,
  MatrixCandidate,
  MatrixCriterion,
  OptionRow,
  SelectControl,
  SliderControl,
  TableRow,
  TimelineBoard,
  ToggleSwitch,
  TimelineItem,
  WeightedMatrix,
} from "./components/InteractiveComponents";
import { PlanIdea, PlanTask, ProjectPlan, StoryBoard, StoryShot } from "./components/PlanComponents";
import { formaPromptExamples } from "./promptExamples";
import { QuoteDecision } from "./components/quotes/QuoteDecision";
import { EvidenceGrid, EvidenceSummary } from "./components/evidence/EvidenceGrid";
import { AssignmentBoard } from "./components/composition/AssignmentBoard";
import { PlaceBoard } from "./components/geography/PlaceBoard";
import { Disclosure } from "./components/ContainerBlocks";
import { MonthlyLedger } from "@/ledger/MonthlyLedger";
import { DayPlanner } from "@/day/DayPlanner";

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
    QuoteDecision,
    EvidenceGrid,
    AssignmentBoard,
    PlaceBoard,
    Disclosure,
    DayPlanner,
    MonthlyLedger,
    SurfaceHeader,
    MetricStrip,
    MetricTile,
    ProjectionChart,
    SparkBar,
    SliderControl,
    ChoiceBar,
    SelectControl,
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
    ToggleSwitch,
    DataTable,
    TableRow,
    ProjectPlan,
    PlanTask,
    PlanIdea,
    StoryBoard,
    StoryShot,
  ],
  componentGroups: [
    {
      name: "Surface",
      components: ["Surface", "SurfaceHeader"],
      notes: ["Start at root = Surface([...]). Use one heading at most; stand-alone boards supply their own."],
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
      components: ["SliderControl", "ChoiceBar", "SelectControl", "ToggleSwitch", "ControlPanel", "SectionGrid"],
      notes: [
        "Bind SliderControl, ChoiceBar, SelectControl and ToggleSwitch values to $variables so reads stay live.",
        "Use SelectControl for 4-12 discrete choices and ChoiceBar for 2-4 primary modes; ToggleSwitch for boolean on/off settings.",
      ],
    },
    {
      name: "Decisions",
      components: [
        "WeightedMatrix",
        "QuoteDecision",
        "EvidenceGrid",
        "MonthlyLedger",
        "DayPlanner",
        "MatrixCriterion",
        "MatrixCandidate",
        "ComparisonBoard",
        "OptionRow",
        "TimelineBoard",
        "TimelineItem",
        "ChecklistBoard",
        "CheckItem",
        "DataTable",
        "TableRow",
      ],
      notes: [
        "MatrixCriterion and MatrixCandidate only inside WeightedMatrix; OptionRow only inside ComparisonBoard.",
        "TimelineItem only inside TimelineBoard; CheckItem only inside ChecklistBoard; TableRow only inside DataTable.",
        "DataTable sorts numerically on header click and shows a filter box at 5+ rows; bind selected to a $variable and give rows @Set onSelect actions.",
      ],
    },
    {
      name: "Projects",
      components: ["ProjectPlan", "PlanTask", "PlanIdea", "StoryBoard", "StoryShot"],
      notes: [
        "For a project, launch or schedule with durations use root = Surface([plan]) with one ProjectPlan and no SurfaceHeader: diagram, planning, blocks, Kanban, calendar and mind map are views of the same plan.",
        "Declare $d<Id> (days) and $s<Id> (\"todo\" | \"doing\" | \"done\") before each PlanTask; dependencies are task ids. A launch or release is a fixed one-day PlanTask (fixed true, literal 1 day) after the tasks it waits for.",
        "Start is the real ISO date of day 1; baseline is the release date computed from the initial durations; $view starts at \"diagram\" and $order at \"\".",
        "For a storyboard use root = Surface([board]) with one StoryBoard; StoryShot time ranges are contiguous from 0 to the total in seconds.",
      ],
    },
    {
      name: "Actions",
      components: ["ActionStrip", "ActionButton"],
      notes: ["ActionButton only inside ActionStrip; use at most one primary per strip."],
    },
  ],
  functions: [
    EvidenceSummary,
    FormatCurrency,
    Percent,
    CompoundTotal,
    CompoundSeries,
    LinearSeries,
    MonthlyAmount,
    HoursPerDay,
    OffsetSeries,
    FormatCents,
    SumCents,
    QuoteWinner,
    QuoteBestTotal,
    QuoteGap,
    SumMinutes,
    RemainingMinutes,
    FormatMinutes,
    PlanWindow,
  ],
  actions: [CopySummary, PatchSurface],
});

/** Prompt options shared by the local engine and the Gateway proxy. */
export const formaPromptOptions: PromptOptions = {
  preamble:
    "Forma builds personal interactive software from an intent. Identify the objects, what the person wants to do to them, and the verifiable result of that action. Produce the smallest surface that makes the task possible.",
  bindings: true,
  builtinFunctions: true,
  additionalRules: [
    "One Surface. Start with the object the person will work on; charts and metrics only when they help the task. ProjectPlan, StoryBoard and DayPlanner have their own heading. MonthlyLedger, QuoteDecision, AssignmentBoard and PlaceBoard are host-composed from local inputs. Do not generate or redefine their private spec, source records or geographic data. No greeting or closing summary.",
    "Declare state above root ($monthly = 9800, $focus = \"Deep work\") and bind it: SliderControl(..., $monthly, ...), ChoiceBar(..., $focus, ...), SelectControl(..., $cadence, ...), ToggleSwitch(..., $compact, ...), ComparisonBoard(..., $plan, ...), DataTable(..., $pick), CheckItem(..., $pricing, ...). Every read of the same $variable updates live.",
    "Match the user's domain and units verbatim: NEVER force $ or currency formatting on non-financial prompts (use plain units like h, km, pts, weeks, kcal, or the user's currency like €, £, ¥). Use SelectControl for 4–12 discrete choices (currency, region, cadence, category, difficulty) and ChoiceBar for 2–4 primary modes.",
    "Every @PatchSurface(id, label) button works live in place: give id a descriptive kebab-case slug matching the mutation (e.g. add-train-option, switch-to-euros, stress-test-rate).",
    "Format numbers with @FormatCurrency, @Percent, @MonthlyAmount, @CompoundTotal or @HoursPerDay; build reactive curve series with @CompoundSeries and @LinearSeries, and shift a series by closing costs or initial capital with @OffsetSeries. String props take formatted strings; number props take raw numbers.",
    "MetricTile only inside MetricStrip; ActionButton only inside ActionStrip; OptionRow only inside ComparisonBoard; CheckItem only inside ChecklistBoard; MatrixCriterion/MatrixCandidate only inside WeightedMatrix; BudgetSlice only inside BudgetSplit; TimelineItem only inside TimelineBoard; TableRow only inside DataTable (header clicks sort numerically, filter appears at 5+ rows). Lists always use [ ... ], even for one item.",
    "Match the gesture to the task. Move or place the object directly for spatial or scheduling tasks. Use a click for a discrete choice, exact input for an exact value, and a slider only for useful continuous exploration. Keep several views linked to one $state. Use columns only if they aid comparison.",
    "Do not invent addresses, coordinates, travel times, availability or scores. Keep unknown data unknown, label estimates and explain assumptions only where they change the next action. When a capability or key detail is missing, show the next real input or one short question, not a fake result.",
    "Copy is short and factual. No emoji, no marketing adjectives, no invented numbers.",
    "When comparing named options with unknown values, use EvidenceGrid with a blank $evidence string. Never invent scores, rankings, summaries or winners. Apply every hard constraint before ranking. A missing value is not zero. Never generate QuoteDecision without verified local input.",
    "Zero filler subtitles: let headings, labels, and numbers speak. Omit MetricTile delta unless it is a live numeric delta (e.g. '+$240/mo' or '40%'); omit SparkBar caption when the label already states the target; keep option labels crisp without prose paragraphs.",
    "At most 4 text elements per visual zone (card, header, row, strip): a label, its value, one short note, then stop. No filler subtitles or captions, no status dots, and no 'AI mode' badges in generated surfaces.",
    "One action dominates above the fold. A list is not a timeline, and a point-in-time comparison is not a trend. Every editable input must change the result or be removed. Do not repeat a title, number, action or default status. Preserve existing sources, values and selection when refining.",
  ],
  examples: formaPromptExamples,
};
