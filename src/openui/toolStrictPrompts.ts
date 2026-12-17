/* STRICT tool-scoped OpenUI Lang prompts for all 36 Trait-drawn tools, plus lazy-chunk preloading. */
import { TOOL_CATALOG_BY_ID, type DrawableToolId } from "@/engine/toolCatalog";
import { OUTIL_META, type OutilId } from "@/engine/outilsCatalog";
import { GIT_OUTIL_META, type GitOutilId } from "@/engine/gitOutilsIntent";
import { WORKSPACE_META, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { MONID_META, type MonidToolId } from "@/engine/monidIntent";
import { preloadGitOutilChunks } from "@/openui/lazyGitOutils";
import { preloadWorkspaceChunks } from "@/openui/lazyWorkspaceOutils";
import { preloadMonidChunks } from "@/openui/lazyMonidOutils";

type Lang = "fr" | "en";

interface ToolPromptSpec {
  readonly sig: string;
  readonly note: string;
  readonly call: (lang: Lang, stateVar: string) => string;
}

const J = JSON.stringify;

const TOOL_SPECS: Readonly<Record<DrawableToolId, ToolPromptSpec>> = {
  /* ── Temps (5) ── */
  minuteur: {
    sig: "KitchenTimer(title, minutes, $state, lang)",
    note: 'title: string; minutes: integer 1..60; lang: "fr" | "en".',
    call: (l, s) => `KitchenTimer(${J(l === "fr" ? "Pâtes" : "Pasta")}, 9, ${s}, ${J(l)})`,
  },
  routine: {
    sig: "MorningRoutine(departure, steps, $state, lang)",
    note: 'departure: "HH:MM"; steps: array of "Label:minutes" (each 1..90 min).',
    call: (l, s) => `MorningRoutine("08:15", [${J(l === "fr" ? "Douche:8" : "Shower:8")}, ${J(l === "fr" ? "Petit-déj:10" : "Breakfast:10")}], ${s}, ${J(l)})`,
  },
  partir: {
    sig: "LeaveWhen(event, at, mode, margin, $state, lang)",
    note: 'event: string; at: "HH:MM" or ""; mode: "walk"|"bike"|"bus"|"car"; margin: 0|5|10|15.',
    call: (l, s) => `LeaveWhen(${J(l === "fr" ? "Dentiste" : "Dentist")}, "14:30", "bus", 10, ${s}, ${J(l)})`,
  },
  sommeil: {
    sig: "SleepCycles(wake, mode, $state, lang)",
    note: 'wake: "HH:MM"; mode: "wake" or "now".',
    call: (l, s) => `SleepCycles("07:00", "wake", ${s}, ${J(l)})`,
  },
  rebours: {
    sig: "CountdownBlock(events, $state, lang)",
    note: 'events: array of "Label:YYYY-MM-DD".',
    call: (l, s) => `CountdownBlock([${J(`${l === "fr" ? "Vacances" : "Trip"}:2027-07-10`)}], ${s}, ${J(l)})`,
  },
  /* ── Argent (5) ── */
  enveloppes: {
    sig: "WeeklyEnvelopes(envelopes, $state, lang)",
    note: 'envelopes: array of "Name:budget:left" (numbers, no currency symbol).',
    call: (l, s) => `WeeklyEnvelopes([${J(`${l === "fr" ? "Courses" : "Groceries"}:90:55`)}, ${J(`${l === "fr" ? "Sorties" : "Fun"}:40:18`)}], ${s}, ${J(l)})`,
  },
  addition: {
    sig: "BillSplit(place, people, items, tip, $state, lang)",
    note: 'place: string; people: names[]; items: "Dish:price:mask" where mask "1,0,1" matches people order (if user gives only a total like 84€ for 3, emit ["Addition:84:1,1,1"] — NEVER []); tip: number 0..25.',
    call: (l, s) => `BillSplit(${J(l === "fr" ? "Bistrot" : "Bistro")}, ["Alex", "Sam"], ["Pizza:14:1,1", "Salade:9:0,1"], 10, ${s}, ${J(l)})`,
  },
  abonnements: {
    sig: "SubDial(subs, $state, lang)",
    note: 'subs: array of "Name:day:price" (day 1..31).',
    call: (l, s) => `SubDial([${J(`${l === "fr" ? "Musique" : "Music"}:12:10.99`)}, ${J(`${l === "fr" ? "Salle" : "Gym"}:1:29.90`)}], ${s}, ${J(l)})`,
  },
  tirelire: {
    sig: "SavingsJar(goal, target, saved, weekly, $state, lang)",
    note: "goal: string; target>=10; saved>=0; weekly: integer 5..100.",
    call: (l, s) => `SavingsJar(${J(l === "fr" ? "Vélo" : "Bike")}, 600, 120, 25, ${s}, ${J(l)})`,
  },
  kilo: {
    sig: "UnitPriceScale(itemA, itemB, $state, lang)",
    note: 'each item: "Name:price:qty:unit" with unit g|kg|cl|l|pièce.',
    call: (l, s) => `UnitPriceScale("Café 250g:4.20:250:g", "Café 1kg:13.90:1:kg", ${s}, ${J(l)})`,
  },
  /* ── Maison (5) ── */
  courses: {
    sig: "ShoppingList(title, items, $state, lang)",
    note: "title: string; items: array of item strings.",
    call: (l, s) => `ShoppingList(${J(l === "fr" ? "Courses" : "Groceries")}, [${J(l === "fr" ? "Pain" : "Bread")}, ${J(l === "fr" ? "Lait" : "Milk")}], ${s}, ${J(l)})`,
  },
  menu: {
    sig: "WeeklyMenu(meals, $state, lang)",
    note: 'meals: array of "Day meal: Dish" with French day prefixes (e.g. "Lun. soir: ...", "Mar. midi: ..."). If user asks for meal ideas/a weekly menu, fill 5-7 balanced meals.',
    call: (l, s) => `WeeklyMenu([${J(`${l === "fr" ? "Lun. soir" : "Lun. dinner"}: ${l === "fr" ? "Curry lentilles" : "Lentil curry"}`)}, ${J(`${l === "fr" ? "Mar. midi" : "Mar. lunch"}: ${l === "fr" ? "Salade" : "Salad"}`)}], ${s}, ${J(l)})`,
  },
  recette: {
    sig: "RecipeCard(title, servings, ingredients, steps, $state, lang)",
    note: "title: string; servings: integer 1..12; ingredients[]: strings; steps[]: strings. If user names a dish (e.g. crêpes pour 6), fill real concise ingredients scaled to servings and 3-5 short steps.",
    call: (l, s) => `RecipeCard(${J(l === "fr" ? "Crêpes" : "Pancakes")}, 4, ["250 g farine", "50 cl lait", "3 œufs"], ["Mélanger", "Cuire 2 min"], ${s}, ${J(l)})`,
  },
  corvees: {
    sig: "ChoreWheel(people, chores, $state, lang)",
    note: "people: names[]; chores: task strings[].",
    call: (l, s) => `ChoreWheel(["Alex", "Sam"], [${J(l === "fr" ? "Vaisselle" : "Dishes")}, ${J(l === "fr" ? "Poubelles" : "Trash")}], ${s}, ${J(l)})`,
  },
  prets: {
    sig: "LoanTags(loans, $state, lang)",
    note: 'loans: array of "Item:Person:days:out|in".',
    call: (l, s) => `LoanTags([${J(`${l === "fr" ? "Perceuse" : "Drill"}:Sam:5:out`)}], ${s}, ${J(l)})`,
  },
  /* ── Vivant (5) ── */
  pilulier: {
    sig: "PillBox(slots, $state, lang)",
    note: 'slots: "matin"|"midi"|"soir" (append ":off" to disable) or "day:row=HH:MM".',
    call: (l, s) => `PillBox([${J(l === "fr" ? "matin" : "morning")}, ${J(l === "fr" ? "soir" : "evening")}], ${s}, ${J(l)})`,
  },
  eau: {
    sig: "WaterGlass(goalMl, drinks, $state, lang)",
    note: "goalMl: integer 500..5000; drinks: number[] of ml portions.",
    call: (l, s) => `WaterGlass(2000, [250, 500], ${s}, ${J(l)})`,
  },
  habitudes: {
    sig: "HabitGrid(habits, $state, lang)",
    note: 'habits: array of "Label:priorDays:0111001" (7-bit mask optional).',
    call: (l, s) => `HabitGrid([${J(`${l === "fr" ? "Marcher 20 min" : "Walk 20 min"}:4:1110000`)}], ${s}, ${J(l)})`,
  },
  arrosage: {
    sig: "PlantWatering(plants, $state, lang)",
    note: 'plants: array of "Name:everyDays:daysAgo:kind" kind monstera|basil|cactus|pothos.',
    call: (l, s) => `PlantWatering([${J("Monstera:7:3:monstera")}, ${J(`${l === "fr" ? "Basilic" : "Basil"}:2:1:basil`)}], ${s}, ${J(l)})`,
  },
  frigo: {
    sig: "FridgeMagnets(items, $state, lang)",
    note: 'items: array of "Name:daysLeft" (0 or negative means urgent).',
    call: (l, s) => `FridgeMagnets([${J(`${l === "fr" ? "Poulet" : "Chicken"}:2`)}, ${J(`${l === "fr" ? "Yaourt" : "Yogurt"}:1`)}], ${s}, ${J(l)})`,
  },
  /* ── Git & GitHub (10) ── */
  "git-commit": {
    sig: "GitCommitBox(repo, branch, files, $state, lang)",
    note: "repo, branch: strings; files: array of file path strings ([] if none).",
    call: (l, s) => `GitCommitBox("mon-projet", "main", ["README.md", "app.ts"], ${s}, ${J(l)})`,
  },
  "git-temps": {
    sig: "GitTimeMachine(repo, $state, lang)",
    note: "repo: string.",
    call: (l, s) => `GitTimeMachine("mon-projet", ${s}, ${J(l)})`,
  },
  "git-branches": {
    sig: "GitBranchSwitch(repo, activeBranch, $state, lang)",
    note: "repo, activeBranch: strings.",
    call: (l, s) => `GitBranchSwitch("mon-projet", "main", ${s}, ${J(l)})`,
  },
  "git-pont": {
    sig: "GitSyncBridge(repo, ahead, behind, $state, lang)",
    note: "repo: string; ahead, behind: integers >= 0.",
    call: (l, s) => `GitSyncBridge("mon-projet", 2, 1, ${s}, ${J(l)})`,
  },
  "git-conflit": {
    sig: "GitConflictArbiter(branch, $state, lang)",
    note: "branch: string.",
    call: (l, s) => `GitConflictArbiter("main", ${s}, ${J(l)})`,
  },
  "gh-pr": {
    sig: "GitHubPrGate(title, route, $state, lang)",
    note: 'title: string; route: "source → target".',
    call: (l, s) => `GitHubPrGate(${J(l === "fr" ? "Ajout du panier" : "Add cart")}, "feature → main", ${s}, ${J(l)})`,
  },
  "gh-diff": {
    sig: "GitHubDiffLens(title, mode, $state, lang)",
    note: 'title: string; mode: "curtain"|"summary"|"lines".',
    call: (l, s) => `GitHubDiffLens(${J(l === "fr" ? "Modifications" : "Changes")}, "lines", ${s}, ${J(l)})`,
  },
  "gh-issues": {
    sig: "GitHubIssuesBoard(title, items, $state, lang)",
    note: 'title: string; items: array of "Title|repo" strings ([] if none).',
    call: (l, s) => `GitHubIssuesBoard(${J(l === "fr" ? "Tickets ouverts" : "Open issues")}, [${J(`${l === "fr" ? "Bug connexion" : "Login bug"}|mon-projet`)}], ${s}, ${J(l)})`,
  },
  "gh-ci": {
    sig: "GitHubCiBench(repo, failingStep, $state, lang)",
    note: 'repo: string; failingStep: "workflow::job" string.',
    call: (l, s) => `GitHubCiBench("mon-projet", "tests::unit", ${s}, ${J(l)})`,
  },
  "gh-depot": {
    sig: "GitHubRepoShelf(repo, $state, lang)",
    note: "repo: string.",
    call: (l, s) => `GitHubRepoShelf("mon-projet", ${s}, ${J(l)})`,
  },
  /* ── Workspace (3) ── */
  gmail: {
    sig: "GmailStack(filter, query, $state, lang)",
    note: 'filter: "inbox"|"unread"|"archive"|"trash"|"spam"|"all"; query: search string or "".',
    call: (l, s) => `GmailStack("unread", "", ${s}, ${J(l)})`,
  },
  drive: {
    sig: "DriveTray(query, focusFirst, $state, lang)",
    note: 'query: search string or ""; focusFirst: boolean true|false.',
    call: (l, s) => `DriveTray("budget", true, ${s}, ${J(l)})`,
  },
  calendar: {
    sig: "CalendarPlanner(day, $state, lang)",
    note: 'day: "YYYY-MM-DD".',
    call: (l, s) => `CalendarPlanner("2026-12-16", ${s}, ${J(l)})`,
  },
  /* ── Monid (3) ── */
  "monid-trend": {
    sig: "MonidTrendPulse(topic, platform, entries, sourceNote, $state, lang)",
    note: 'platform: "TikTok"|"YouTube"|"X"; entries: "Platform|Title|Volume|Growth|p1,p2,…|videos"; [] shows the host seed trends.',
    call: (l, s) => `MonidTrendPulse(${J(l === "fr" ? "IA & Design" : "AI & Design")}, "TikTok", [], "", ${s}, ${J(l)})`,
  },
  "monid-review": {
    sig: "MonidReviewGauge(subject, score, reviewCount, pros, cons, sourceNote, $state, lang, imageUrl, offers)",
    note: 'score 0..100; pros/cons: "Text|Source|https://…"; offers: "Store|Price|https://…"; imageUrl "" lets the host fetch a photo.',
    call: (l, s) => `MonidReviewGauge(${J("Sony WH-1000XM5")}, 84, 142, [], [], "", ${s}, ${J(l)}, "", [])`,
  },
  "monid-signal": {
    sig: "MonidSignalSheet(title, domain, metrics, findings, sourceNote, $state, lang)",
    note: 'metrics: "Label|Value"; findings: "Headline|Detail|Source|https://…"; domain: "web"|"news"|"market".',
    call: (l, s) => `MonidSignalSheet(${J(l === "fr" ? "Veille marché" : "Market watch")}, "market", [], [], "", ${s}, ${J(l)})`,
  },
};

function stmtIdFor(toolId: DrawableToolId): string {
  const family = TOOL_CATALOG_BY_ID[toolId].family;
  if (family === "monid") return MONID_META[toolId as MonidToolId].stmtId;
  if (family === "workspace") return WORKSPACE_META[toolId as WorkspaceToolId].stmtId;
  if (family === "git" || family === "github") return GIT_OUTIL_META[toolId as GitOutilId].stmtId;
  return OUTIL_META[toolId as OutilId].stmtId;
}

/** Builds a STRICT tool-scoped OpenUI prompt replacing the generic 48 KB prompt in live transport. */
export function buildToolStrictPrompt(toolId: DrawableToolId, lang: "fr" | "en"): string {
  const entry = TOOL_CATALOG_BY_ID[toolId];
  const spec = TOOL_SPECS[toolId];
  const stmtId = stmtIdFor(toolId);
  const stateVar = entry.stateVar;
  const example = [`root = Surface([${stmtId}])`, `${stateVar} = ""`, `${stmtId} = ${spec.call(lang, stateVar)}`].join("\n");
  return [
    "STRICT: Output ONLY valid OpenUI Lang 1.0 (NO markdown fences, NO prose, NO comments). Emit EXACTLY these 3 statements:",
    `root = Surface([${stmtId}])`,
    `${stateVar} = ""`,
    `${stmtId} = ${entry.component}(...)`,
    "",
    `Tool: ${entry.component} — ${spec.sig}`,
    `Format: ${spec.note}`,
    `Example (${lang}):`,
    example,
    "",
    "Rules:",
    "- Extract the user's EXACT items, numbers, prices, quantities, names, times, dates, and titles from their message.",
    "- Keep strings concise (<= 44 chars) and valid JSON double-quoted strings.",
    '- NEVER invent unrequested filler items if the user didn\'t mention them; pass [] or "" for unmentioned optional arrays/strings (or keep defaults only when required, like minutes 1..60).',
    "- Respect exact numeric bounds (KitchenTimer minutes 1..60, BillSplit tip 0..25, SavingsJar weekly 5..100, RecipeCard servings 1..12, WaterGlass goalMl 500..5000).",
    `- Use ${J(lang)} for the final lang argument.`,
  ].join("\n");
}

/** Builds a populated, directly manipulable WeightedMatrix fallback for `A vs B` desktop comparisons. */
export function buildDesktopCompareFallback(prompt: string, lang: Lang): string | null {
  const cleaned = prompt.trim().replace(/^(?:compare(?:r|-moi)?|choisi[rs]?|j['’]h[ée]site\s+entre|which\s+is\s+better|between|entre)\s+/i, "").replace(/\s+(?:pour|for)\s+[^?!.]+$/i, "").replace(/[?!.]+$/, "");
  let parts = cleaned.split(/\s+(?:vs\.?|versus|contre)\s+/i).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 48);
  if (parts.length < 2 && /\b(?:compar|h[ée]site|entre|between|better)\b/i.test(prompt)) {
    parts = cleaned.split(/\s+(?:et|ou|and|or)\s+/i).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 48);
  }
  if (parts.length < 2) return null;
  const opts = parts.slice(0, 4);
  const fr = lang !== "en";
  const title = opts.join(" vs ");
  const crits = fr
    ? [["c0", "perf", "Performance", 40], ["c1", "auto", "Autonomie & mobilité", 35], ["c2", "prix", "Rapport qualité-prix", 25]] as const
    : [["c0", "perf", "Performance", 40], ["c1", "auto", "Battery & mobility", 35], ["c2", "prix", "Value", 25]] as const;
  const presets = [[85, 88, 79], [82, 78, 76], [79, 82, 84], [76, 80, 80]];
  const rows = opts.map((name, i) => {
    const id = `opt${i}`, sc = presets[i % presets.length]!;
    const sub = fr ? `Option ${String.fromCharCode(65 + i)}` : `Option ${String.fromCharCode(65 + i)}`;
    const pro = fr ? "Pondère chaque critère selon ton usage" : "Weight each criterion to match your priority";
    const con = fr ? "Ajuste les curseurs pour départager" : "Tune weights to compare trade-offs";
    return `o${i} = MatrixCandidate(${J(id)}, ${J(name)}, ${J(sub)}, [${sc.join(", ")}], ${J(pro)}, ${J(con)}, ${J(sub)}, @Set($pick, ${J(id)}))`;
  });
  return [
    "root = Surface([head, board])",
    '$pick = "opt0"',
    ...crits.map(([, , , w], i) => `$w${i} = ${w}`),
    `head = SurfaceHeader(${J(title)}, ${J(fr ? "Pondération interactive" : "Interactive weighting")})`,
    `board = WeightedMatrix(${J(fr ? "Critères de décision" : "Decision criteria")}, $pick, [${crits.map(([id]) => id).join(", ")}], [${opts.map((_, i) => `o${i}`).join(", ")}])`,
    ...crits.map(([id, key, label], i) => `${id} = MatrixCriterion(${J(key)}, ${J(label)}, $w${i})`),
    ...rows,
  ].join("\n");
}

/** Warms the lazy chunk that renders the given tool so streaming paints on the first frame. */
export function preloadToolChunk(toolId: DrawableToolId): void {
  const family = TOOL_CATALOG_BY_ID[toolId].family;
  if (family === "monid") { preloadMonidChunks(); return; }
  if (family === "workspace") { preloadWorkspaceChunks(); return; }
  if (family === "git" || family === "github") { preloadGitOutilChunks(); return; }
  if (family === "temps") { void import("./components/outils/temps"); return; }
  if (family === "argent") { void import("./components/outils/argent"); return; }
  if (family === "maison") { void import("./components/outils/maison"); return; }
  void import("./components/outils/vivant");
}
