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
    note: 'departure: "HH:MM"; steps: concrete array of "Label:minutes" (each 10..90 min, e.g. ["Shower:12", "Breakfast:15"], never "Task 1").',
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
    sig: "WeeklyEnvelopes(envelopes, $state, lang, period)",
    note: 'envelopes: concrete array of "Name:budget:left" (numbers, no currency symbol; e.g. ["Groceries:90:55", "Dining:40:18"], never "Item 1"); period: "month" for monthly budgets, "week" for weekly.',
    call: (l, s) => `WeeklyEnvelopes([${J(`${l === "fr" ? "Courses" : "Groceries"}:90:55`)}, ${J(`${l === "fr" ? "Sorties" : "Fun"}:40:18`)}], ${s}, ${J(l)}, "week")`,
  },
  addition: {
    sig: "BillSplit(place, people, items, tip, $state, lang)",
    note: 'place: short venue string; people: natural short names[] (e.g. ["You", "Maya", "Sam", "Leo"] or ["Toi", "Léa", "Sam", "Noé"] — NEVER "Friend 1".."Friend 4" or "Person 1"); items: concrete "Dish:price:mask" where mask "1,0,1" matches people order (if user gives only a total like $78.10 for 4, emit ["Dinner:78.10:1,1,1,1"] — NEVER []); tip: number 0..25.',
    call: (l, s) => `BillSplit(${J(l === "fr" ? "Bistrot" : "Dinner")}, ["You", "Alex", "Sam", "Maya"], [${J(l === "fr" ? "Salade:9:0,1,0,0" : "Salad:9:0,1,0,0")}, ${J("Pizza:14:1,1,1,1")}], 0, ${s}, ${J(l)})`,
  },
  abonnements: {
    sig: "SubDial(subs, $state, lang)",
    note: 'subs: concrete array of "Name:day:price" (day 1..31; e.g. ["Music:12:10.99", "Gym:1:29.90"], never "Item 1").',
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
    call: (l, s) => `UnitPriceScale(${J(l === "fr" ? "Café 250g:4.20:250:g" : "Coffee 250g:4.20:250:g")}, ${J(l === "fr" ? "Café 1kg:13.90:1:kg" : "Coffee 1kg:13.90:1:kg")}, ${s}, ${J(l)})`,
  },
  /* ── Maison (5) ── */
  courses: {
    sig: "ShoppingList(title, items, $state, lang)",
    note: 'title: string; items: concrete array of item strings (e.g. ["Sourdough bread", "Milk"], never "Item 1").',
    call: (l, s) => `ShoppingList(${J(l === "fr" ? "Courses" : "Groceries")}, [${J(l === "fr" ? "Pain" : "Bread")}, ${J(l === "fr" ? "Lait" : "Milk")}], ${s}, ${J(l)})`,
  },
  menu: {
    sig: "WeeklyMenu(meals, $state, lang)",
    note: 'meals: array of "Day meal: Dish" (e.g. "Mon. dinner: Lentil curry" or "Lun. soir: ..."). If user asks for meal ideas/a weekly menu, fill 5-7 balanced meals.',
    call: (l, s) => `WeeklyMenu([${J(`${l === "fr" ? "Lun. soir" : "Mon. dinner"}: ${l === "fr" ? "Curry lentilles" : "Lentil curry"}`)}, ${J(`${l === "fr" ? "Mar. midi" : "Tue. lunch"}: ${l === "fr" ? "Salade" : "Salad"}`)}], ${s}, ${J(l)})`,
  },
  recette: {
    sig: "RecipeCard(title, servings, ingredients, steps, $state, lang)",
    note: "title: string; servings: integer 1..12; ingredients[]: strings; steps[]: strings. If user names a dish (e.g. crêpes pour 6), fill real concise ingredients scaled to servings and 3-5 short steps.",
    call: (l, s) => `RecipeCard(${J(l === "fr" ? "Crêpes" : "Pancakes")}, 4, ${l === "fr" ? '["250 g farine", "50 cl lait", "3 œufs"]' : '["250 g flour", "500 ml milk", "3 eggs"]'}, ${l === "fr" ? '["Mélanger", "Cuire 2 min"]' : '["Whisk", "Cook 2 min"]'}, ${s}, ${J(l)})`,
  },
  corvees: {
    sig: "ChoreWheel(people, chores, $state, lang)",
    note: 'people: natural short names[] (e.g. ["You", "Maya", "Sam", "Leo"] — NEVER "Person 1" or "Friend 1"); chores: concrete task strings[] (never "Task 1").',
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
    call: (l, s) => `GitCommitBox(${J(l === "fr" ? "mon-projet" : "my-project")}, "main", ["README.md", "app.ts"], ${s}, ${J(l)})`,
  },
  "git-temps": {
    sig: "GitTimeMachine(repo, $state, lang)",
    note: "repo: string.",
    call: (l, s) => `GitTimeMachine(${J(l === "fr" ? "mon-projet" : "my-project")}, ${s}, ${J(l)})`,
  },
  "git-branches": {
    sig: "GitBranchSwitch(repo, activeBranch, $state, lang)",
    note: "repo, activeBranch: strings.",
    call: (l, s) => `GitBranchSwitch(${J(l === "fr" ? "mon-projet" : "my-project")}, "main", ${s}, ${J(l)})`,
  },
  "git-pont": {
    sig: "GitSyncBridge(repo, ahead, behind, $state, lang)",
    note: "repo: string; ahead, behind: integers >= 0.",
    call: (l, s) => `GitSyncBridge(${J(l === "fr" ? "mon-projet" : "my-project")}, 2, 1, ${s}, ${J(l)})`,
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
    call: (l, s) => `GitHubIssuesBoard(${J(l === "fr" ? "Tickets ouverts" : "Open issues")}, [${J(`${l === "fr" ? "Bug connexion" : "Login bug"}|${l === "fr" ? "mon-projet" : "my-project"}`)}], ${s}, ${J(l)})`,
  },
  "gh-ci": {
    sig: "GitHubCiBench(repo, failingStep, $state, lang)",
    note: 'repo: string; failingStep: "workflow::job" string.',
    call: (l, s) => `GitHubCiBench(${J(l === "fr" ? "mon-projet" : "my-project")}, "tests::unit", ${s}, ${J(l)})`,
  },
  "gh-depot": {
    sig: "GitHubRepoShelf(repo, $state, lang)",
    note: "repo: string.",
    call: (l, s) => `GitHubRepoShelf(${J(l === "fr" ? "mon-projet" : "my-project")}, ${s}, ${J(l)})`,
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
    '- NEVER use generic numbered placeholders ("Friend 1", "Friend 2", "Friend 3", "Friend 4", "Person 1", "Item 1", "Option 1", "Task 1"). When the user mentions a count (e.g. "4 friends"), emit natural short editable names (["You", "Maya", "Sam", "Leo"] or ["Toi", "Léa", "Sam", "Noé"]) and concrete domain items ready for inline editing.',
    '- NEVER invent unrequested filler items if the user didn\'t mention them; pass [] or "" for unmentioned optional arrays/strings (or keep defaults only when required, like minutes 1..60).',
    "- Respect exact numeric bounds (KitchenTimer minutes 1..60, BillSplit tip 0..25, SavingsJar weekly 5..100, RecipeCard servings 1..12, WaterGlass goalMl 500..5000).",
    `- Match the user's language and currency symbol (${J(lang)} for the final lang argument; never emit French text or € for an English/$ prompt).`,
  ].join("\n");
}

function defaultCompareCriteria(prompt: string, fr: boolean): readonly [string, string, string] {
  if (/\b(?:rent|buy|louer|acheter|house|home|appart|maison|lease)/i.test(prompt)) {
    return fr ? ["Coût mensuel", "Flexibilité", "Valeur long terme"] : ["Monthly cost", "Flexibility", "Long-term value"];
  }
  if (/\b(?:paris|lyon|tokyo|lisbon|berlin|london|nyc|city|ville|trip|move|relocate)/i.test(prompt)) {
    return fr ? ["Coût de vie", "Cadre de vie", "Accès"] : ["Cost of living", "Lifestyle", "Access"];
  }
  return fr ? ["Coût", "Usage quotidien", "Durabilité"] : ["Cost", "Daily fit", "Longevity"];
}

/** Builds a live, neutral WeightedMatrix fallback for `A vs B` desktop comparisons (balanced 50/50/50 starting scores, editable criteria). */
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
  const criteria = defaultCompareCriteria(prompt, fr);
  const cLines = criteria.map((label, i) => `c${i} = MatrixCriterion("c${i}", ${J(label)}, $w${i})`);
  const rows = opts.map((name, i) => {
    const id = `opt${i}`;
    return `o${i} = MatrixCandidate(${J(id)}, ${J(name)}, "", [50, 50, 50], "", "", "", @Set($pick, ${J(id)}))`;
  });
  return [
    "root = Surface([head, board])",
    '$pick = "opt0"',
    "$w0 = 50", "$w1 = 50", "$w2 = 50",
    `head = SurfaceHeader(${J(title)}, ${J(`${opts.length} options`)})`,
    `board = WeightedMatrix(${J(fr ? "Comparatif" : "Comparison")}, $pick, [c0, c1, c2], [${opts.map((_, i) => `o${i}`).join(", ")}])`,
    ...cLines,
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
