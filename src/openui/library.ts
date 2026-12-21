import { createLibrary } from "@openuidev/react-lang";
import { CopySummary, PatchSurface } from "./actions";
import { MetricStrip, MetricTile, Surface, SurfaceHeader } from "./components/LayoutComponents";
import { BudgetSlice, BudgetSplit } from "./components/interactive/BudgetSplit";
import { MatrixCandidate, MatrixCriterion, WeightedMatrix } from "./components/interactive/WeightedMatrix";
import { ToggleSwitch } from "./components/interactive/ToggleSwitch";
import { SliderControl } from "./components/interactive/SliderControl";
import { ChoiceBar } from "./components/interactive/ChoiceBar";
import { CheckItem, ChecklistBoard } from "./components/interactive/ChecklistBoard";
import { DataTable, TableRow } from "./components/interactive/DataTable";
import { TimelineBoard, TimelineItem } from "./components/interactive/TimelineBoard";
import { ALL_CANVAS_COMPONENTS, CANVAS_COMPONENT_NAMES } from "./components/canvas";
import { NotebookBoard } from "@/openui/lazyBoards";
import { ALL_OUTIL_COMPONENTS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_COMPONENTS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_COMPONENTS } from "@/openui/lazyWorkspaceOutils";
import { ALL_MONID_COMPONENTS } from "@/openui/lazyMonidOutils";
import { ALL_SYSTEM_COMPONENTS } from "@/openui/lazySystemOutils";
import { LogStream } from "@/openui/lazyLogs";

export { formaPromptOptions } from "./promptConfig";

/**
 * Forma's Trait-first OpenUI library: Surface, SurfaceHeader, WeightedMatrix
 * (for A vs B desktop comparisons), BudgetSplit, minimal custom Primitives
 * (ToggleSwitch, SliderControl, ChoiceBar, ChecklistBoard, DataTable,
 * TimelineBoard), NotebookBoard, LogStream, all 36 drawn tools, the 3 quiet
 * status cards, and custom `@Actions`.
 */
export const formaLibrary = createLibrary({
  id: "trait-openui",
  root: "Surface",
  components: [
    Surface,
    SurfaceHeader,
    MetricStrip,
    MetricTile,
    BudgetSplit,
    BudgetSlice,
    WeightedMatrix,
    MatrixCriterion,
    MatrixCandidate,
    ToggleSwitch,
    SliderControl,
    ChoiceBar,
    ChecklistBoard,
    CheckItem,
    DataTable,
    TableRow,
    TimelineBoard,
    TimelineItem,
    ...ALL_CANVAS_COMPONENTS,
    NotebookBoard,
    LogStream,
    ...ALL_OUTIL_COMPONENTS,
    ...ALL_GIT_OUTIL_COMPONENTS,
    ...ALL_WORKSPACE_COMPONENTS,
    ...ALL_MONID_COMPONENTS,
    ...ALL_SYSTEM_COMPONENTS,
  ],
  componentGroups: [
    {
      name: "Surface",
      components: ["Surface", "SurfaceHeader", "NotebookBoard"],
      notes: [
        "Start at root = Surface([...]). Combine multiple tools inside Surface([...]) when requested together.",
        "Use NotebookBoard ONLY for free-form notes, brain-dumps, outlines, or drafting — never when a dedicated tool fits.",
      ],
    },
    {
      name: "Status",
      components: ["OutilClarify", "OutilPluginPrompt", "OutilFallback"],
      notes: [
        "OutilClarify: clickable disambiguation ONLY for genuinely ambiguous asks.",
        "OutilPluginPrompt: ONLY when a requested connector (Gmail, Drive, Calendar, GitHub, Git, Monid) is disconnected.",
        "OutilFallback: STRICTLY reserved for unrecoverable errors (runtime/API/quota/unreadable file) — NEVER as a refusal, generic card, or substitute for a real tool.",
      ],
    },
    {
      name: "Breakdown",
      components: ["MetricStrip", "MetricTile", "BudgetSplit", "BudgetSlice"],
      notes: [
        "MetricTile only inside MetricStrip; BudgetSlice only inside BudgetSplit.",
        "Invoices, receipts & itemized CSV cost breakdowns: use SurfaceHeader + MetricStrip(MetricTile) + BudgetSplit(BudgetSlice) and ALWAYS pass each line's exact monetary amount as the 6th argument of BudgetSlice so exact line totals (e.g. 49.00, 18.50) render verbatim without percentage rounding error.",
      ],
    },
    {
      name: "Decisions",
      components: ["WeightedMatrix", "MatrixCriterion", "MatrixCandidate"],
      notes: [
        "MatrixCriterion and MatrixCandidate only inside WeightedMatrix.",
        "Comparisons: use WeightedMatrix for multi-criteria weighted trade-offs (A vs B) with real domain criteria & 0-100 scores — NOT UnitPriceScale (grocery €/kg or €/L packages) and NOT MonidReviewGauge (live web buyer reviews & cheapest store offers for one named product).",
      ],
    },
    {
      name: "Primitives",
      components: ["ToggleSwitch", "SliderControl", "ChoiceBar", "ChecklistBoard", "CheckItem", "DataTable", "TableRow", "TimelineBoard", "TimelineItem"],
      notes: [
        "CheckItem only inside ChecklistBoard; TableRow only inside DataTable; TimelineItem only inside TimelineBoard.",
        "Use ONLY for bespoke screens outside the 36 tools: DataTable (CSV/tabular grids), TimelineBoard (roadmaps/ICS schedules), ChecklistBoard (procedures/action plans, not ShoppingList), ToggleSwitch/SliderControl/ChoiceBar (rules, settings, simulation controls).",
      ],
    },
    {
      name: "Logs",
      components: ["LogStream"],
      notes: [
        'Use LogStream (read-only host-fed feed) for logs, recent commits, CI failures, or "what happened" history — never fabricate log lines yourself.',
      ],
    },
    {
      name: "Temps",
      components: ["KitchenTimer", "MorningRoutine", "LeaveWhen", "SleepCycles", "CountdownBlock"],
      notes: [
        'KitchenTimer: short countdown dial (1-60 min). MorningRoutine: backward step ribbon before a departure time — always pass the user\'s exact departure ("HH:MM") and every step (["Label:min"]). LeaveWhen: single appointment departure time with travel mode & margin. SleepCycles: 90-min bedtime/wake cycles. CountdownBlock: multi-day future date countdowns ("décompte", "compte à rebours", "countdown", "jusqu\'au <date>", "until <date>") — always pass ["Label:YYYY-MM-DD"].',
      ],
    },
    {
      name: "Argent",
      components: ["WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale"],
      notes: [
        'Budget disambiguation: WeeklyEnvelopes for weekly or monthly spending split across category envelopes (pass "month" as 4th arg for monthly budgets); SavingsJar for one savings goal & weekly deposit; BillSplit for shared restaurant/group receipt split; SubDial for recurring monthly subscriptions on a 31-day dial.',
        "UnitPriceScale: strictly grocery €/kg or €/L unit-price comparison between two packages (use WeightedMatrix for multi-criteria A vs B, MonidReviewGauge for live product reviews & store offers).",
      ],
    },
    {
      name: "Maison",
      components: ["ShoppingList", "WeeklyMenu", "RecipeCard", "ChoreWheel", "LoanTags"],
      notes: [
        "ShoppingList: aisle-sorted grocery checklist. WeeklyMenu: 7-day meal grid sending ingredients to ShoppingList. RecipeCard: single dish ingredients, scaling & steps. ChoreWheel: rotating household chores across people. LoanTags: lent/borrowed items tracker.",
      ],
    },
    {
      name: "Vivant",
      components: ["PillBox", "WaterGlass", "HabitGrid", "PlantWatering", "FridgeMagnets"],
      notes: [
        "PillBox: weekly medication slots. WaterGlass: daily ml hydration tracker. HabitGrid: 7-day habit streaks. PlantWatering: potted plant watering schedule. FridgeMagnets: fridge food expiry tracker.",
      ],
    },
    {
      name: "Git",
      components: ["GitCommitBox", "GitTimeMachine", "GitBranchSwitch", "GitSyncBridge", "GitConflictArbiter"],
      notes: [
        "Local repository work ONLY (ONLY when the user explicitly mentions Git, a repo, commit, branch, diff, or merge conflict): GitCommitBox (stage/commit), GitTimeMachine (history/revert), GitBranchSwitch (branches/HEAD), GitSyncBridge (push/pull ahead-behind), GitConflictArbiter (merge conflicts). Use GitHub group for remote PRs, issues, or CI.",
      ],
    },
    {
      name: "GitHub",
      components: ["GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf"],
      notes: [
        "Remote GitHub work ONLY (NEVER emit without explicit mention of GitHub, PR/pull request, repo, code diff, issue, or CI — everyday words like 'relecture' or 'review' for notes/products are NOT GitHub): GitHubPrGate (PR readiness/merge), GitHubDiffLens (code diff review), GitHubIssuesBoard (issues/bugs), GitHubCiBench (Actions CI failures), GitHubRepoShelf (repo overview/releases). Use Git group for local repo work.",
      ],
    },
    {
      name: "Workspace",
      components: ["GmailStack", "DriveTray", "CalendarPlanner"],
      notes: [
        "Use GmailStack, DriveTray, or CalendarPlanner ONLY when the user explicitly asks about Gmail, Google Drive, or Google Calendar (combine in Surface([...]) when asked together). NEVER hijack a follow-up edit to another open tool and never dump emails or calendars as prose.",
      ],
    },
    {
      name: "Monid",
      components: ["MonidTrendPulse", "MonidReviewGauge", "MonidSignalSheet"],
      notes: [
        "Live web intelligence: MonidTrendPulse (TikTok/YouTube/X rising trends), MonidReviewGauge (live web buyer reviews & cheapest store offers for a named product — NOT WeightedMatrix A vs B or grocery UnitPriceScale), MonidSignalSheet (web/news market watch).",
      ],
    },
    {
      name: "Canvas",
      components: [...CANVAS_COMPONENT_NAMES],
      notes: [
        "Everyday visual TRAIT Canvas primitives (TranslateCard, GlossCard, InkScene+InkPath+InkCallout, ScatterPlot+ScatterPoint, StepFlow+FlowNode, AnnotatedExcerpt+TextSpan, AxisCompare+AxisRow, LiveFormula+FormulaVar) used via dedicated Tracé & Link STRICT prompts.",
      ],
    },
    {
      name: "System",
      components: ["SystemMonitor", "DiskMap"],
      notes: [
        "Local macOS/Windows diagnostics: SystemMonitor (/boost, RAM/CPU/GPU dials, slow Mac/PC, fans, heavy processes) and DiskMap (/disk, storage full, large files, dev cache cleanup). Combine both inside Surface([sMon, sDisk]) when the user asks about lag AND disk space.",
      ],
    },
  ],
  actions: [CopySummary, PatchSurface],
});
