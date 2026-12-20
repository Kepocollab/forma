/* Canonical single-source-of-truth catalog for all 38 Trait-drawn OpenUI tools. */
import { ALL_OUTIL_IDS, OUTIL_META, type OutilId } from "./outilsCatalog";
import { ALL_GIT_OUTIL_IDS, GIT_OUTIL_META, type GitOutilId } from "./gitOutilsIntent";
import { ALL_WORKSPACE_IDS, WORKSPACE_META, type WorkspaceToolId } from "./workspaceIntent";
import { ALL_MONID_IDS, MONID_META, type MonidToolId } from "./monidIntent";
import { ALL_SYSTEM_IDS, SYSTEM_META, type SystemToolId } from "./systemOutilsIntent";

export type DrawableToolId = OutilId | GitOutilId | WorkspaceToolId | MonidToolId | SystemToolId;
export type ToolFamily = "temps" | "argent" | "maison" | "vivant" | "git" | "github" | "workspace" | "monid" | "system";
export type ToolInk = "amber" | "prussian" | "terra" | "forest" | "verm";

export interface ToolCatalogEntry {
  readonly id: DrawableToolId;
  readonly component: string;
  readonly family: ToolFamily;
  readonly ink: ToolInk;
  readonly titleFr: string;
  readonly titleEn: string;
  readonly stateVar: string;
  readonly requiresConnector?: "gmail" | "drive" | "calendar" | "github" | "git" | "monid";
  /** Concise English routing rule: exact user intent that maps to this tool (<= 110 chars). */
  readonly whenToUse: string;
  /** Concise English anti-confusion rule: similar asks that belong elsewhere (<= 85 chars). */
  readonly notWhen: string;
}

interface ToolGuide {
  readonly whenToUse: string;
  readonly notWhen: string;
}

const GUIDES: Readonly<Record<DrawableToolId, ToolGuide>> = {
  minuteur: {
    whenToUse: "Short countdown: cooking, eggs, pasta, pomodoro, 1-60 min or break timer.",
    notWhen: "Multi-day date countdowns, alarms, or departure time calculations.",
  },
  routine: {
    whenToUse: "Ordered morning steps working backward from a target departure hour.",
    notWhen: "Single leave-time commute or full calendar/day schedule.",
  },
  partir: {
    whenToUse: "Compute what time to leave for one appointment using travel mode and margin.",
    notWhen: "Multi-step morning routine or multi-event daily agenda.",
  },
  sommeil: {
    whenToUse: "Pick bedtime or wake-up time around 90-minute sleep cycles.",
    notWhen: "Countdown timers, habit streaks, or general health advice.",
  },
  rebours: {
    whenToUse: "Days remaining until future dates: trips, exams, deadlines, birthdays.",
    notWhen: "Short 1-60 minute kitchen timers or alarm clocks.",
  },
  enveloppes: {
    whenToUse: "Split weekly or monthly cash into spending envelopes (groceries, fun) and daily left.",
    notWhen: "Splitting one restaurant bill or tracking monthly subscriptions.",
  },
  addition: {
    whenToUse: "Split one shared restaurant bill by person, items, tip and who owes what.",
    notWhen: "Weekly cash envelopes or recurring monthly subscriptions.",
  },
  abonnements: {
    whenToUse: "List recurring monthly subscriptions, their totals, and cancellation priorities.",
    notWhen: "One-off bill split, weekly cash budget, or savings goal.",
  },
  tirelire: {
    whenToUse: "Savings goal jar: target amount, already saved, weekly deposit projection.",
    notWhen: "Recurring subscriptions, weekly envelopes, or unit price comparison.",
  },
  kilo: {
    whenToUse: "Compare unit price per kg or L between two products or pack sizes.",
    notWhen: "Total restaurant bill or savings goal progress.",
  },
  courses: {
    whenToUse: "Simple shopping list or buy-list to check off at the store.",
    notWhen: "Weekly meal plan, cooking recipe, or fridge expiry tracking.",
  },
  menu: {
    whenToUse: "Plan meals for each day of the week (breakfast, lunch, dinner).",
    notWhen: "One detailed recipe or grocery buy-list alone.",
  },
  recette: {
    whenToUse: "Cooking recipe card with ingredients and steps, scaling servings up/down.",
    notWhen: "General food trivia, weekly meal plan, or restaurant bill split.",
  },
  corvees: {
    whenToUse: "Rotate household chores fairly among roommates or family members.",
    notWhen: "Paid loans, cleaning product shopping list, or project tasks.",
  },
  prets: {
    whenToUse: "Track objects lent to or borrowed from friends: who has what, how long.",
    notWhen: "Bank loans, mortgage comparisons, or shared expenses.",
  },
  pilulier: {
    whenToUse: "Medication pill box schedule: doses by time of day and days taken.",
    notWhen: "Water intake, habit streaks, or general medical diagnosis.",
  },
  eau: {
    whenToUse: "Daily water intake tracker toward a ml/litre hydration goal.",
    notWhen: "Medication schedule, plant watering, or swimming pool volume.",
  },
  habitudes: {
    whenToUse: "7-day habit grid tracking daily streaks for recurring routines.",
    notWhen: "One-off timer, medication pill box, or water-only tracker.",
  },
  arrosage: {
    whenToUse: "Houseplant watering schedule: which plants to water and when.",
    notWhen: "Code bugs/crashes, garden design, or pet feeding.",
  },
  frigo: {
    whenToUse: "Fridge inventory showing what expires soon to avoid food waste.",
    notWhen: "Grocery shopping list, weekly menu, or full recipe steps.",
  },
  "git-commit": {
    whenToUse: "Local Git repository status (git status): modified/untracked/staged files (read-only).",
    notWhen: "Past commit history, branch list, GitHub stars/releases, or PR review.",
  },
  "git-temps": {
    whenToUse: "Browse commit history and past versions (read-only).",
    notWhen: "Uncommitted file status or remote sync status.",
  },
  "git-branches": {
    whenToUse: "List or compare local branches and current HEAD (read-only).",
    notWhen: "Commit history across versions or merge conflict detail.",
  },
  "git-pont": {
    whenToUse: "Compare local vs remote ahead/behind status and explain push or pull.",
    notWhen: "Viewing branch list or inspecting changed files.",
  },
  "git-conflit": {
    whenToUse: "Inspect and explain merge conflicts between changed lines or files.",
    notWhen: "Sync ahead/behind status or listing branches.",
  },
  "gh-pr": {
    whenToUse: "Review pull requests: changes, review notes, and merge readiness.",
    notWhen: "Line-by-line diff view of one file or CI build logs.",
  },
  "gh-diff": {
    whenToUse: "Visual before/after line diff of code changes in one file or PR.",
    notWhen: "Overall PR readiness or issue ticket board.",
  },
  "gh-issues": {
    whenToUse: "List open bugs, tickets, or issues and their labels/status.",
    notWhen: "Pull requests, code diff, or CI test failures.",
  },
  "gh-ci": {
    whenToUse: "Show failing tests, red builds, and GitHub Actions check results.",
    notWhen: "Open issue tickets or branch comparison.",
  },
  "gh-depot": {
    whenToUse: "GitHub account/repo overview: stars, releases, versions, activity.",
    notWhen: "Local git status/files (use git-commit), PR review, or single file diff.",
  },
  gmail: {
    whenToUse: "Search inbox emails, unread messages, senders, and attachments.",
    notWhen: "Google Drive files/docs or calendar meetings.",
  },
  drive: {
    whenToUse: "Find Google Drive files, Docs, Sheets, and recent shared documents.",
    notWhen: "Local PC file explorer, emails inbox, or calendar events.",
  },
  calendar: {
    whenToUse: "Check Google Calendar schedule, meetings, and free time slots.",
    notWhen: "Morning routine, project Gantt, or weekly meal plan.",
  },
  "monid-trend": {
    whenToUse: "Live TikTok, YouTube or X trends: what buzzes now, viral videos, top topics.",
    notWhen: "Product reviews, prices, or general news/market watch.",
  },
  "monid-review": {
    whenToUse: "Product reviews, pros/cons, scores and best prices before buying anything.",
    notWhen: "Social trends or news/market watch on companies.",
  },
  "monid-signal": {
    whenToUse: "Live web & news watch: market, company or tech news, media coverage.",
    notWhen: "Product price comparison or social video trends.",
  },
  "sys-monitor": {
    whenToUse: "RAM/CPU/GPU monitor, slow/lagging Mac or PC, loud fans, /boost, heavy processes.",
    notWhen: "Disk storage full, cache cleanup, hardware buying reviews, or OS shutdown.",
  },
  "disk-map": {
    whenToUse: "Disk/SSD full, out of storage space, large files, /disk, dev caches cleanup.",
    notWhen: "RAM/CPU lag, Google Drive cloud files, or deleting personal documents.",
  },
};

const FAMILY_ORDER: readonly ToolFamily[] = [
  "temps", "argent", "maison", "vivant", "git", "github", "workspace", "monid", "system",
];

const dailyEntries: readonly ToolCatalogEntry[] = ALL_OUTIL_IDS.map((id) => {
  const meta = OUTIL_META[id];
  return {
    id,
    component: meta.component,
    family: meta.family,
    ink: meta.ink,
    titleFr: meta.titleFr,
    titleEn: meta.titleEn,
    stateVar: meta.stateVar,
    ...GUIDES[id],
  };
});

const gitEntries: readonly ToolCatalogEntry[] = ALL_GIT_OUTIL_IDS.map((id) => {
  const meta = GIT_OUTIL_META[id];
  return {
    id,
    component: meta.component,
    family: meta.domain,
    ink: meta.ink,
    titleFr: meta.titleFr,
    titleEn: meta.titleEn,
    stateVar: meta.stateVar,
    requiresConnector: meta.domain,
    ...GUIDES[id],
  };
});

const WORKSPACE_INKS: Readonly<Record<WorkspaceToolId, ToolInk>> = {
  gmail: "verm",
  drive: "prussian",
  calendar: "amber",
};

const workspaceEntries: readonly ToolCatalogEntry[] = ALL_WORKSPACE_IDS.map((id) => {
  const meta = WORKSPACE_META[id];
  return {
    id,
    component: meta.component,
    family: "workspace",
    ink: WORKSPACE_INKS[id],
    titleFr: meta.label,
    titleEn: meta.label,
    stateVar: meta.stateVar,
    requiresConnector: id,
    ...GUIDES[id],
  };
});

const monidEntries: readonly ToolCatalogEntry[] = ALL_MONID_IDS.map((id) => {
  const m = MONID_META[id];
  return { id, component: m.component, family: "monid", ink: m.ink, titleFr: m.titleFr, titleEn: m.titleEn, stateVar: m.stateVar, requiresConnector: "monid", ...GUIDES[id] };
});
const systemEntries: readonly ToolCatalogEntry[] = ALL_SYSTEM_IDS.map((id) => {
  const m = SYSTEM_META[id];
  return { id, component: m.component, family: "system", ink: m.ink, titleFr: m.titleFr, titleEn: m.titleEn, stateVar: m.stateVar, ...GUIDES[id] };
});

/** All 38 drawable tools in deterministic family order. */
export const TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  ...dailyEntries, ...gitEntries, ...workspaceEntries, ...monidEntries, ...systemEntries,
];

function indexCatalog(entries: readonly ToolCatalogEntry[]): Readonly<Record<DrawableToolId, ToolCatalogEntry>> {
  const byId = {} as Record<DrawableToolId, ToolCatalogEntry>;
  for (const entry of entries) byId[entry.id] = entry;
  return byId;
}

export const TOOL_CATALOG_BY_ID: Readonly<Record<DrawableToolId, ToolCatalogEntry>> = indexCatalog(TOOL_CATALOG);

export const ALL_DRAWABLE_TOOL_IDS: readonly DrawableToolId[] = TOOL_CATALOG.map((entry) => entry.id);

const DRAWABLE_ID_SET: ReadonlySet<string> = new Set(ALL_DRAWABLE_TOOL_IDS);

export function isDrawableToolId(raw: string): raw is DrawableToolId {
  return DRAWABLE_ID_SET.has(raw);
}

/** Compact LLM-scannable catalog grouped by family, used by the real AI router. */
export function formatToolCatalogForPrompt(): string {
  const lines: string[] = [];
  for (const family of FAMILY_ORDER) {
    lines.push(`[${family}]`);
    for (const entry of TOOL_CATALOG) {
      if (entry.family !== family) continue;
      lines.push(`- ${entry.id}: ${entry.whenToUse} (NOT: ${entry.notWhen})`);
    }
  }
  return lines.join("\n");
}
