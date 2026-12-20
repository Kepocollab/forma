import { createLibrary } from "@openuidev/react-lang";
import { CopySummary, PatchSurface } from "./actions";
import { Surface } from "./components/LayoutComponents";
import { NotebookBoard } from "@/openui/lazyBoards";
import { ALL_OUTIL_COMPONENTS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_COMPONENTS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_COMPONENTS } from "@/openui/lazyWorkspaceOutils";
import { ALL_MONID_COMPONENTS } from "@/openui/lazyMonidOutils";
import { ALL_SYSTEM_COMPONENTS } from "@/openui/lazySystemOutils";
import { LogStream } from "@/openui/lazyLogs";

/**
 * Lightweight OpenUI library for Desktop & Outils Mode: Surface + NotebookBoard +
 * LogStream + all 36 drawn tools (20 daily + 5 Git + 5 GitHub + 3 Workspace + 3 Monid)
 * + 3 status cards (OutilClarify, OutilPluginPrompt, OutilFallback) + custom `@Actions`.
 */
export const notebookLibrary = createLibrary({
  id: "forma-notebook-only",
  root: "Surface",
  components: [
    Surface,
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
      name: "Notebook",
      components: ["Surface", "NotebookBoard"],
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
        "KitchenTimer: short countdown dial (1-60 min). MorningRoutine: backward step ribbon before a departure time. LeaveWhen: single appointment departure time with travel mode & margin. SleepCycles: 90-min bedtime/wake cycles. CountdownBlock: multi-day future date countdowns (YYYY-MM-DD).",
      ],
    },
    {
      name: "Argent",
      components: ["WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale"],
      notes: [
        'Budget disambiguation: WeeklyEnvelopes for weekly or monthly spending split across category envelopes (pass "month" as 4th arg for monthly budgets); SavingsJar for one savings goal & weekly deposit; BillSplit for shared restaurant/group receipt split; SubDial for recurring monthly subscriptions on a 31-day dial.',
        "UnitPriceScale: strictly grocery €/kg or €/L unit-price comparison between two packages (use MonidReviewGauge for live product reviews & store offers).",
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
        "Local repository work ONLY: GitCommitBox (stage/commit), GitTimeMachine (history/revert), GitBranchSwitch (branches/HEAD), GitSyncBridge (push/pull ahead-behind), GitConflictArbiter (merge conflicts). Use GitHub group for remote PRs, issues, or CI.",
      ],
    },
    {
      name: "GitHub",
      components: ["GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf"],
      notes: [
        "Remote GitHub work ONLY: GitHubPrGate (PR readiness/merge), GitHubDiffLens (code diff review), GitHubIssuesBoard (issues/bugs), GitHubCiBench (Actions CI failures), GitHubRepoShelf (repo overview/releases). Use Git group for local repo work.",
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
        "Live web intelligence: MonidTrendPulse (TikTok/YouTube/X rising trends), MonidReviewGauge (live web buyer reviews & cheapest store offers for a named product — NOT grocery UnitPriceScale), MonidSignalSheet (web/news market watch).",
      ],
    },
    {
      name: "System",
      components: ["SystemMonitor", "DiskMap"],
      notes: [
        "Local macOS/Windows diagnostics: SystemMonitor (/boost, RAM/CPU/GPU lag, heavy processes) and DiskMap (/disk, storage full, large files, dev caches).",
      ],
    },
  ],
  actions: [CopySummary, PatchSurface],
});
