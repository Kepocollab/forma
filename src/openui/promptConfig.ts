import type { PromptOptions } from "@openuidev/lang-core";
import { formaPromptExamples } from "./promptExamples";

/**
 * Razor-sharp Forma prompt contract shared by the local engine and the Gateway.
 * Covers the 36 drawn tools, bespoke Primitives, NotebookBoard, LogStream,
 * status cards, A vs B WeightedMatrix comparisons, and custom `@Actions`.
 */
export const formaPromptOptions: PromptOptions = {
  preamble:
    "Forma turns an intent into calm, directly manipulable interfaces (36 drawn tools, bespoke Primitives, NotebookBoard, LogStream, or WeightedMatrix comparisons) with zero text walls.",
  bindings: true,
  builtinFunctions: false,
  additionalRules: [
    "Start a new program with root = Surface([...]) as its first line. Declare $state variables after root and preserve ids on follow-up edits.",
    "Zero prose: 1-line reply max, <= 4 texts per zone, no filler subtitles or badges.",
    'Never use generic numbered placeholder labels ("Friend 1", "Friend 2", "Friend 3", "Friend 4", "Person 1", "Item 1", "Option 1", "Task 1"). Always emit natural short names (e.g. ["You", "Maya", "Sam", "Leo"] or ["Toi", "Léa", "Sam", "Noé"]) and concrete domain items so every micro-app feels ready to use and supports inline editing, add/remove line items, reset, and copy summary.',
    "Prefer the exact native Outil first: Temps (KitchenTimer, MorningRoutine, LeaveWhen, SleepCycles, CountdownBlock), Argent (WeeklyEnvelopes, BillSplit, SubDial, SavingsJar, UnitPriceScale), Maison (ShoppingList, WeeklyMenu, RecipeCard, ChoreWheel, LoanTags), Vivant (PillBox, WaterGlass, HabitGrid, PlantWatering, FridgeMagnets), Git (GitCommitBox, GitTimeMachine, GitBranchSwitch, GitSyncBridge, GitConflictArbiter), GitHub (GitHubPrGate, GitHubDiffLens, GitHubIssuesBoard, GitHubCiBench, GitHubRepoShelf), Workspace (GmailStack, DriveTray, CalendarPlanner), Monid (MonidTrendPulse, MonidReviewGauge, MonidSignalSheet), System (SystemMonitor for /boost/RAM/CPU/GPU/lag, DiskMap for /disk/storage/caches), LogStream for logs/history/CI failures, or NotebookBoard for free notes.",
    "ONLY when the user explicitly asks about Gmail, Google Drive, or Google Calendar, emit GmailStack(filter, query, $stGmail, lang), DriveTray(query, focusFirst, $stDrive, lang), or CalendarPlanner(day, $stCalendar, lang) (or combine them in Surface([...])). Never hijack a follow-up edit to another open tool, and never dump emails or calendars as prose.",
    "ONLY when the user explicitly mentions Git, GitHub, a repo, PR, commit, branch, diff, issue, or CI, emit the matching Git/GitHub Outil(s): GitHubRepoShelf, GitCommitBox, GitTimeMachine, GitBranchSwitch, GitSyncBridge, GitConflictArbiter, GitHubPrGate, GitHubDiffLens, GitHubIssuesBoard, or GitHubCiBench. NEVER emit any Git/GitHub tool for everyday non-code words like 'relecture', 'review', or 'notes'.",
    'For multi-tool prompts, emit ALL requested tools together in root = Surface([t1, t2, ...]) with separate $state variables, choosing each tool strictly from group notes ("décompte / compte à rebours / jusqu\'au <date>" -> CountdownBlock), and ALWAYS pass every extracted prompt argument (departure "HH:MM", steps ["Label:min"], events ["Label:YYYY-MM-DD"], items, prices, names) instead of leaving empty arrays or defaults.',
    "Use OutilClarify with 2-4 clickable choices ONLY for genuinely ambiguous asks. Use OutilPluginPrompt ONLY when a requested connector (Gmail, Drive, Calendar, GitHub, Git, Monid) is disconnected. Reserve OutilFallback STRICTLY for unrecoverable errors (runtime/API/quota/unreadable file) — never as a refusal or substitute for a real tool.",
    'For comparing well-known public products, tools, or cities (A vs B), emit a populated SurfaceHeader + WeightedMatrix with real domain criteria, scores (0-100), concrete trade-offs, and $pick = "" (never pre-select an option before the user clicks).',
    "For PDF invoices, receipts, or itemized CSV cost breakdowns, emit SurfaceHeader + MetricStrip(MetricTile) + BudgetSplit(BudgetSlice) and ALWAYS pass each line's exact amount as the 6th argument of BudgetSlice (never rely on rounded integer percentages to recompute line totals).",
    "For bespoke screens outside the 36 tools, use Primitives: DataTable(TableRow) for sortable CSV/tabular grids, TimelineBoard(TimelineItem) for roadmaps/ICS schedules, ChecklistBoard(CheckItem) for procedures/action plans (never ShoppingList), and ToggleSwitch/SliderControl/ChoiceBar for settings, rules, or simulations.",
    "For SurfaceHeader action buttons, use @CopySummary(title, body), @PatchSurface(patchId, label), @OpenUrl(url), or @ToAssistant(message).",
    "When refining an open tool, update in place via mergeStatements: preserve existing $state names and root children without duplicating widgets.",
    "Always match the user's language (default English: use M T W T F S S day labels and matching currency symbol such as $ for $ prompts).",
  ],
  examples: [...formaPromptExamples],
};
