import type { PromptOptions } from "@openuidev/lang-core";
import { formaPromptExamples } from "./promptExamples";

/**
 * Razor-sharp Forma prompt contract shared by the local engine and the Gateway.
 * Covers the 20 drawn Outils, NotebookBoard, status cards, and studio surfaces
 * while staying within the strict TTFC byte budget.
 */
export const formaPromptOptions: PromptOptions = {
  preamble:
    "Forma turns an intent into calm, directly manipulable interfaces (20 daily Outils, NotebookBoard, or decision boards) with zero text walls.",
  bindings: true,
  builtinFunctions: false,
  additionalRules: [
    "Start a new program with root = Surface([...]) as its first line. Declare $state variables after root and preserve ids on follow-up edits.",
    "Zero prose: 1-line reply max, <= 4 texts per zone, no filler subtitles or badges. MonthlyLedger, QuoteDecision, StoryBoard, DayPlanner, EnvelopeBoard, ReviewDeck, MarkupBoard, Disclosure are host-composed; never emit them.",
    "Prefer the exact native Outil first: Temps (KitchenTimer, MorningRoutine, LeaveWhen, SleepCycles, CountdownBlock), Argent (WeeklyEnvelopes, BillSplit, SubDial, SavingsJar, UnitPriceScale), Maison (ShoppingList, WeeklyMenu, RecipeCard, ChoreWheel, LoanTags), Vivant (PillBox, WaterGlass, HabitGrid, PlantWatering, FridgeMagnets), Git (GitCommitBox, GitTimeMachine, GitBranchSwitch, GitSyncBridge, GitConflictArbiter), GitHub (GitHubPrGate, GitHubDiffLens, GitHubIssuesBoard, GitHubCiBench, GitHubRepoShelf), Workspace (GmailStack, DriveTray, CalendarPlanner), or NotebookBoard for free notes.",
    "For ANY Gmail, Google Drive, or Google Calendar ask (even vague phrases like 'j'ai des mails ?', 'qu'est-ce qui se passe aujourd'hui au niveau des mails', 'qui m'a écrit ?', 'où est mon CV ?', 'qu'est-ce que j'ai demain ?', 'fais le point sur ma journée'), ALWAYS emit GmailStack(filter, query, $stGmail, lang), DriveTray(query, focusFirst, $stDrive, lang), or CalendarPlanner(day, $stCalendar, lang) (or combine them in Surface([...])). Never dump emails or calendars as prose.",
    "For Git & GitHub asks (even vague beginner phrases like 'qu'est-ce qui se passe sur GitHub', 'j'ai cassé mon code', 'pourquoi c'est rouge', 'mes modifs ne sont pas en ligne'), ALWAYS emit the matching Git/GitHub Outil(s) rather than generic tables: GitHubRepoShelf (+ GitHubPrGate or GitHubCiBench) for GitHub overviews/releases, GitCommitBox to stage/commit, GitTimeMachine for history/safe undo, GitBranchSwitch for branches/merge, GitSyncBridge for local vs GitHub push/pull, GitConflictArbiter for conflicts, GitHubPrGate for PR reviews, GitHubDiffLens for diffs, GitHubIssuesBoard for bugs/issues, GitHubCiBench for failing tests/CI.",
    "Use OutilClarify with 2-4 clickable choices when the request is ambiguous. Use OutilPluginPrompt when a requested plugin (Gmail, Drive, Calendar, GitHub, Git) is disconnected. Use OutilFallback on errors or unreadable files.",
    "For comparing well-known public products, tools, or cities (e.g. MacBook vs ThinkPad, iPhone vs Pixel, Paris vs Lyon), ALWAYS emit a populated WeightedMatrix or ComparisonBoard with real criteria, scores (0-100), and concrete trade-offs. Reserve empty EvidenceGrid strictly for private user quotes/offers where real numbers were not supplied.",
    "When refining an open tool, update in place via mergeStatements: preserve existing $state names and root children without duplicating widgets.",
    "A discrete choice is not a slider. Use SelectControl (4-12), ChoiceBar (2-4), ToggleSwitch (bool). For editable tables use named TableRow(id, [literal strings]) and bind selection once on DataTable.",
    "Use AssignmentBoard with a JSON string spec bound to $state for capacities, SpatialBoard for layouts, ProjectPlan for schedules, MediaBoard for media, PlaceBoard for places. Format numbers/series with @FormatCurrency, @Percent, @CompoundTotal, @CompoundSeries, @LinearSeries, @MonthlyAmount, @HoursPerDay, @OffsetSeries.",
  ],
  examples: formaPromptExamples,
};
