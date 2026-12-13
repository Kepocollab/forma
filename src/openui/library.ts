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
import { SpatialBoard } from "./components/instruments/SpatialBoard";
import { DayMeasure } from "./components/instruments/DayMeasure";
import { EnvelopeBoard } from "./components/instruments/EnvelopeBoard";
import { ReviewDeck } from "./components/instruments/ReviewDeck";
import { MarkupBoard } from "./components/instruments/MarkupBoard";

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
    SpatialBoard,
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
    DayMeasure,
    EnvelopeBoard,
    ReviewDeck,
    MarkupBoard,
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
      components: ["Surface", "SurfaceHeader", "SpatialBoard", "PlaceBoard"],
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
      components: ["DayMeasure", "EnvelopeBoard", "ReviewDeck", "MarkupBoard", "SliderControl", "ChoiceBar", "SelectControl", "ToggleSwitch", "ControlPanel", "SectionGrid"],
      notes: [
        "Bind SliderControl, ChoiceBar, SelectControl and ToggleSwitch values to $variables so reads stay live.",
        "Use SelectControl for 4-12 discrete choices and ChoiceBar for 2-4 primary modes; ToggleSwitch for boolean on/off settings.",
      ],
    },
    {
      name: "Decisions",
      components: [
        "AssignmentBoard",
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
        "For editable cells, use named TableRow(id, [literal strings]) for every row, without badge, onSelect or sourceRef. Bind selection once on DataTable: the host handles selection, editing and sorting. Keep source links for evidence and use onSelect only for a distinct requested action.",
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
    "One Surface. Start with the object the person will work on; charts and metrics only when they help the task. ProjectPlan, StoryBoard and DayPlanner have their own heading. MonthlyLedger and QuoteDecision are host-composed from verified local inputs. For explicit placement with capacities, use AssignmentBoard with a JSON string spec of only the supplied items, groups and rules. Never invent a source record. Use PlaceBoard for named places on a real map. Pass only names supplied by the user, a language and a blank $locations binding. Host data resolves pins, never generate coordinates or travel times. No greeting or closing summary.",
    "Start a new program with root = Surface([...]) as its first line. Then declare each editable $binding before the first block that needs it. Bind editable props to state; read the same $binding in related views and readouts instead of duplicating that value.",
    "Match the user's domain and units verbatim: NEVER force $ or currency formatting on non-financial prompts (use plain units like h, km, pts, weeks, kcal, or the user's currency like €, £, ¥). Use SelectControl for 4–12 discrete choices (currency, region, cadence, category, difficulty) and ChoiceBar for 2–4 primary modes.",
    "Prefer direct edits through the component's bindings. If a necessary edit cannot be made directly, @PatchSurface(id, label) requests a change in place. Use a descriptive kebab-case id; do not promise it works without an available engine.",
    "Format numbers with @FormatCurrency, @Percent, @MonthlyAmount, @CompoundTotal or @HoursPerDay; build reactive curve series with @CompoundSeries and @LinearSeries, and shift a series by closing costs or initial capital with @OffsetSeries. String props take formatted strings; number props take raw numbers.",
    "MetricTile only inside MetricStrip; ActionButton only inside ActionStrip; OptionRow only inside ComparisonBoard; CheckItem only inside ChecklistBoard; MatrixCriterion/MatrixCandidate only inside WeightedMatrix; BudgetSlice only inside BudgetSplit; TimelineItem only inside TimelineBoard; TableRow only inside DataTable (header clicks sort numerically, filter appears at 5+ rows). Lists always use [ ... ], even for one item.",
    'For a measured space use SpatialBoard("Layout", widthM, heightM, [{id: "box1", label: "Box 1", w: null, h: null, kind: "object"}], $layout, "en") as the FIRST root child. It handles placement, collisions, grouping and selection. Use the actual number of objects and given measurements in metres; null means size unknown. Include walls as kind "wall", furniture "fixture", reserved areas "zone" and sided doors "door-south", "door-north", "door-west", or "door-east". Never substitute an image, coordinates, checklist or timeline. Ask for the area dimensions if missing.',
    'For a request with multiple actions, create ONE surface containing distinct useful views in the requested order; root = Surface([spatial, budget, measure]) when all three are needed. Do not lose later requests. Use independent JSON string bindings $layout, $envelopeMoves, $milestones initialized to "{}". Retain item ids and bindings during follow-up edits.',
    'When a total budget and spending lines were provided, use EnvelopeBoard as below with the numeric limit as seventh argument. Preserve every entry, label, currency and amount. For planned vs paid use the two named groups in the requested language. Do not infer payments.',
    'When given milestones relative to an event combine them INSIDE DayMeasure: DayMeasure("Days left", $days, 30, "en", [{id: "delivery", label: "Delivery", daysBefore: 2}], $milestones). Use positive distances for D-2, zero for D0, the current starting days supplied and no assumed completion. Never add a standalone milestone checklist.',
    'For a vertical graph adding or removing days use $days = 0 (unless given), root = Surface([measure]), measure = DayMeasure("Duration", $days, 30, "en"); translate title and language to the requested language. Do not send a horizontal slider or timeline for this gesture.',
    'Use EnvelopeBoard("Budget", [{id: "rent", label: "Rent", amount: 800, group: "Fixed"}], ["Fixed", "Flexible"], "€", $moves, "en") for moving given amounts across groups. Use ReviewDeck("Revision", [{question: "Front", answer: "Back"}], $deck, "en") for flipping study cards, and MarkupBoard("Notes on image", $marks, "en") for private image markup. Declare $moves, $deck, or $marks as "" before use. The person chooses the image; never send a URL or guess its contents.',
    "Compose one coherent tool including every requested gesture. No automatic follow-ups or generic conversion buttons. Use a checklist or trend chart only if the task needs one. Ask for missing data rather than fabricating a metric.",
    "After root, write the bindings and complete first useful block before unrelated secondary blocks. Do not return an introduction.",
    "Choose the representation and gesture by what needs to change, not by subject. Place objects on a measured plan, move entries between real groups, flip supplied study cards, or edit and sort evidence. A discrete choice is not a slider. Use a slider only for a meaningful continuous range; use a chart only when a relationship or trend matters. Use a direct gesture only when a listed component implements it.",
    "Do not invent addresses, coordinates, travel times, availability or scores. Keep unknown data unknown, label estimates and explain assumptions only where they change the next action. When a capability or key detail is missing, show the next real input or one short question, not a fake result.",
    "Copy is short and factual. No emoji, no marketing adjectives, no invented numbers.",
    "When comparing named options with unknown values, use EvidenceGrid with a blank $evidence string. In an existing WeightedMatrix use [] for a new candidate with unknown scores and leave it unranked. Never invent scores, rankings, summaries or winners. Apply hard constraints before ranking; missing is not zero. Never generate QuoteDecision without verified local input.",
    "Zero filler subtitles: let headings, labels, and numbers speak. Omit MetricTile delta unless it is a live numeric delta (e.g. '+$240/mo' or '40%'); omit SparkBar caption when the label already states the target; keep option labels crisp without prose paragraphs.",
    "At most 4 text elements per visual zone (card, header, row, strip): a label, its value, one short note, then stop. No filler subtitles or captions, no status dots, and no 'AI mode' badges in generated surfaces.",
    "One action dominates above the fold. A list is not a timeline, and a point-in-time comparison is not a trend. Every editable input must change the result or be removed. Do not repeat a title, number, action or default status. Preserve existing sources, values and selection when refining.",
  ],
  examples: formaPromptExamples,
};
