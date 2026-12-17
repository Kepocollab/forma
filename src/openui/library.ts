import "@/styles/table-editor.css";
import "./components/interactive/measureEntry.css";
import "./components/geography/geography.css";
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
import { EvidenceSummary } from "./evidenceFn";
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
import { Disclosure } from "./components/ContainerBlocks";
import { DayMeasure } from "./components/instruments/DayMeasure";
import {
  AssignmentBoard,
  DayPlanner,
  EnvelopeBoard,
  EvidenceGrid,
  MarkupBoard,
  MediaBoard,
  MediaItem,
  MonthlyLedger,
  NotebookBoard,
  PlaceBoard,
  PlanIdea,
  PlanTask,
  ProjectPlan,
  QuoteDecision,
  ReviewDeck,
  SpatialBoard,
  StoryBoard,
  StoryShot,
} from "@/openui/lazyBoards";
import { ALL_OUTIL_COMPONENTS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_COMPONENTS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_COMPONENTS } from "@/openui/lazyWorkspaceOutils";
import { ALL_MONID_COMPONENTS } from "@/openui/lazyMonidOutils";
import { LogStream } from "@/openui/lazyLogs";

export { formaPromptOptions } from "./promptConfig";

/**
 * Forma's real OpenUI library: calm layout blocks, reactive controls, pure
 * `@Functions` and host-delivered `@Actions`. Heavy standalone boards load
 * lazily on demand via `lazyBoards` while keeping synchronous prompt schemas.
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
    MediaBoard,
    MediaItem,
    NotebookBoard,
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
    LogStream,
    ...ALL_OUTIL_COMPONENTS,
    ...ALL_GIT_OUTIL_COMPONENTS,
    ...ALL_WORKSPACE_COMPONENTS,
    ...ALL_MONID_COMPONENTS,
  ],
  componentGroups: [
    {
      name: "Surface",
      components: ["Surface", "SurfaceHeader", "SpatialBoard", "PlaceBoard", "NotebookBoard", "OutilClarify", "OutilPluginPrompt", "OutilFallback"],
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
        'Pair visuals and controls side-by-side with SectionGrid("2", [visuals, controls]) so sliders, presets, and toggles sit right beside charts and boards above the fold.',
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
        'Declare $d<Id> (days) and $s<Id> ("todo" | "doing" | "done") before each PlanTask; dependencies are task ids. A launch or release is a fixed one-day PlanTask (fixed true, literal 1 day) after the tasks it waits for.',
        'Start is the real ISO date of day 1; baseline is the release date computed from the initial durations; $view starts at "diagram" and $order at "".',
        "For a storyboard use root = Surface([board]) with one StoryBoard; StoryShot time ranges are contiguous from 0 to the total in seconds.",
      ],
    },
    {
      name: "Media",
      components: ["MediaBoard", "MediaItem"],
      notes: [
        "Use MediaBoard(title, [MediaItem(...)], $media, lang) for local photo & video boards, contact sheets, moodboards, or story reels. Never invent external URLs.",
      ],
    },
    {
      name: "Logs",
      components: ["LogStream"],
      notes: ['For logs, recent commits, CI failures or "what happened" questions use root = Surface([LogStream(...)]). The host reads the lines; never write log lines yourself.'],
    },
    {
      name: "Actions",
      components: ["ActionStrip", "ActionButton"],
      notes: ["ActionButton only inside ActionStrip; use at most one primary per strip."],
    },
    {
      name: "Temps",
      components: ["KitchenTimer", "MorningRoutine", "LeaveWhen", "SleepCycles", "CountdownBlock"],
      notes: [],
    },
    {
      name: "Argent",
      components: ["WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale"],
      notes: [],
    },
    {
      name: "Maison",
      components: ["ShoppingList", "WeeklyMenu", "RecipeCard", "ChoreWheel", "LoanTags"],
      notes: [],
    },
    {
      name: "Vivant",
      components: ["PillBox", "WaterGlass", "HabitGrid", "PlantWatering", "FridgeMagnets"],
      notes: [],
    },
    {
      name: "Git",
      components: ["GitCommitBox", "GitTimeMachine", "GitBranchSwitch", "GitSyncBridge", "GitConflictArbiter"],
      notes: [],
    },
    {
      name: "GitHub",
      components: ["GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf"],
      notes: [],
    },
    {
      name: "Workspace",
      components: ["GmailStack", "DriveTray", "CalendarPlanner"],
      notes: [
        "For ANY Gmail, Google Drive, or Google Calendar question (even broad/ambiguous ones like 'j'ai des mails ?', 'qu'est-ce qui se passe aujourd'hui ?', 'où est mon CV ?'), emit GmailStack, DriveTray, or CalendarPlanner (or combine them in Surface([...])). Never dump emails or calendars as prose.",
      ],
    },
    {
      name: "Monid",
      components: ["MonidTrendPulse", "MonidReviewGauge", "MonidSignalSheet"],
      notes: ["Use MonidTrendPulse for TikTok/YouTube/X trends, MonidReviewGauge for product reviews & best prices, MonidSignalSheet for live web/news market watch."],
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
