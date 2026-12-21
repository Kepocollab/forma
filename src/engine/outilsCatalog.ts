/* Catalogue des 20 outils OpenUI, constructeurs OpenUI Lang 1.0 et extraction prompt/fichiers. */
export type OutilId =
  | "minuteur" | "routine" | "partir" | "sommeil" | "rebours"
  | "enveloppes" | "addition" | "abonnements" | "tirelire" | "kilo"
  | "courses" | "menu" | "recette" | "corvees" | "prets"
  | "pilulier" | "eau" | "habitudes" | "arrosage" | "frigo";

export type OutilFamily = "temps" | "argent" | "maison" | "vivant";
export type OutilInk = "amber" | "prussian" | "terra" | "forest";
export type OutilLang = "fr" | "en";

export interface OutilMeta {
  readonly id: OutilId;
  readonly component: string;
  readonly family: OutilFamily;
  readonly ink: OutilInk;
  readonly titleFr: string;
  readonly titleEn: string;
  readonly stmtId: string;
  readonly stateVar: string;
}

export const ALL_OUTIL_IDS: readonly OutilId[] = [
  "minuteur", "routine", "partir", "sommeil", "rebours",
  "enveloppes", "addition", "abonnements", "tirelire", "kilo",
  "courses", "menu", "recette", "corvees", "prets",
  "pilulier", "eau", "habitudes", "arrosage", "frigo",
] as const;

export const OUTIL_META: Readonly<Record<OutilId, OutilMeta>> = {
  minuteur: { id: "minuteur", component: "KitchenTimer", family: "temps", ink: "amber", titleFr: "Minuteur", titleEn: "Kitchen timer", stmtId: "tMinuteur", stateVar: "$stMinuteur" },
  routine: { id: "routine", component: "MorningRoutine", family: "temps", ink: "amber", titleFr: "Routine du matin", titleEn: "Morning routine", stmtId: "tRoutine", stateVar: "$stRoutine" },
  partir: { id: "partir", component: "LeaveWhen", family: "temps", ink: "amber", titleFr: "Quand partir", titleEn: "When to leave", stmtId: "tPartir", stateVar: "$stPartir" },
  sommeil: { id: "sommeil", component: "SleepCycles", family: "temps", ink: "amber", titleFr: "Cycles de sommeil", titleEn: "Sleep cycles", stmtId: "tSommeil", stateVar: "$stSommeil" },
  rebours: { id: "rebours", component: "CountdownBlock", family: "temps", ink: "amber", titleFr: "Compte à rebours", titleEn: "Countdown", stmtId: "tRebours", stateVar: "$stRebours" },
  enveloppes: { id: "enveloppes", component: "WeeklyEnvelopes", family: "argent", ink: "prussian", titleFr: "Enveloppes", titleEn: "Weekly envelopes", stmtId: "tEnveloppes", stateVar: "$stEnveloppes" },
  addition: { id: "addition", component: "BillSplit", family: "argent", ink: "prussian", titleFr: "Addition partagée", titleEn: "Bill split", stmtId: "tAddition", stateVar: "$stAddition" },
  abonnements: { id: "abonnements", component: "SubDial", family: "argent", ink: "prussian", titleFr: "Abonnements", titleEn: "Subscriptions", stmtId: "tAbonnements", stateVar: "$stAbonnements" },
  tirelire: { id: "tirelire", component: "SavingsJar", family: "argent", ink: "prussian", titleFr: "Tirelire", titleEn: "Savings jar", stmtId: "tTirelire", stateVar: "$stTirelire" },
  kilo: { id: "kilo", component: "UnitPriceScale", family: "argent", ink: "prussian", titleFr: "Prix au kilo", titleEn: "Unit price", stmtId: "tKilo", stateVar: "$stKilo" },
  courses: { id: "courses", component: "ShoppingList", family: "maison", ink: "terra", titleFr: "Liste de courses", titleEn: "Shopping list", stmtId: "tCourses", stateVar: "$stCourses" },
  menu: { id: "menu", component: "WeeklyMenu", family: "maison", ink: "terra", titleFr: "Menu de la semaine", titleEn: "Weekly menu", stmtId: "tMenu", stateVar: "$stMenu" },
  recette: { id: "recette", component: "RecipeCard", family: "maison", ink: "terra", titleFr: "Recette", titleEn: "Recipe card", stmtId: "tRecette", stateVar: "$stRecette" },
  corvees: { id: "corvees", component: "ChoreWheel", family: "maison", ink: "terra", titleFr: "Roue des corvées", titleEn: "Chore wheel", stmtId: "tCorvees", stateVar: "$stCorvees" },
  prets: { id: "prets", component: "LoanTags", family: "maison", ink: "terra", titleFr: "Prêts & emprunts", titleEn: "Loan tags", stmtId: "tPrets", stateVar: "$stPrets" },
  pilulier: { id: "pilulier", component: "PillBox", family: "vivant", ink: "forest", titleFr: "Pilulier", titleEn: "Pill box", stmtId: "tPilulier", stateVar: "$stPilulier" },
  eau: { id: "eau", component: "WaterGlass", family: "vivant", ink: "forest", titleFr: "Hydratation", titleEn: "Hydration", stmtId: "tEau", stateVar: "$stEau" },
  habitudes: { id: "habitudes", component: "HabitGrid", family: "vivant", ink: "forest", titleFr: "Habitudes", titleEn: "Habit grid", stmtId: "tHabitudes", stateVar: "$stHabitudes" },
  arrosage: { id: "arrosage", component: "PlantWatering", family: "vivant", ink: "forest", titleFr: "Arrosage", titleEn: "Plant watering", stmtId: "tArrosage", stateVar: "$stArrosage" },
  frigo: { id: "frigo", component: "FridgeMagnets", family: "vivant", ink: "forest", titleFr: "Frigo", titleEn: "Fridge magnets", stmtId: "tFrigo", stateVar: "$stFrigo" },
};

export interface OutilCustomArgs {
  readonly title?: string;
  readonly minutes?: number;
  readonly seconds?: number;
  readonly departure?: string;
  readonly steps?: readonly string[];
  readonly event?: string;
  readonly at?: string;
  readonly mode?: string;
  readonly margin?: number;
  readonly wake?: string;
  readonly events?: readonly string[];
  readonly envelopes?: readonly string[];
  readonly period?: "week" | "month";
  readonly place?: string;
  readonly people?: readonly string[];
  readonly items?: readonly string[];
  readonly tip?: number;
  readonly alreadyPaid?: readonly number[];
  readonly subs?: readonly string[];
  readonly goal?: string;
  readonly target?: number;
  readonly saved?: number;
  readonly weekly?: number;
  readonly itemA?: string;
  readonly itemB?: string;
  readonly meals?: readonly string[];
  readonly servings?: number;
  readonly ingredients?: readonly string[];
  readonly chores?: readonly string[];
  readonly loans?: readonly string[];
  readonly slots?: readonly string[];
  readonly goalMl?: number;
  readonly drinks?: readonly number[];
  readonly habits?: readonly string[];
  readonly plants?: readonly string[];
}

const J = JSON.stringify;
const clampInt = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(n)));
const cleanStr = (s: string | undefined, fallback: string): string => (s && s.trim() ? s.trim().slice(0, 48) : fallback);

/** Emits a single component call expression matching exact positional Zod schemas. */
export function buildOutilCall(toolId: OutilId, lang: OutilLang, stateVar: string, args: OutilCustomArgs = {}): string {
  const fr = lang === "fr";
  switch (toolId) {
    case "minuteur": {
      const hasSubMin = typeof args.seconds === "number" && Number.isFinite(args.seconds) && args.seconds > 0 && Math.round(args.seconds) % 60 !== 0;
      const mins = hasSubMin
        ? Math.round((clampInt(args.seconds!, 1, 3600) / 60) * 1000) / 1000
        : clampInt(args.minutes ?? 10, 1, 60);
      return `KitchenTimer(${J(cleanStr(args.title, fr ? "Minuteur" : "Timer"))}, ${mins}, ${stateVar}, ${J(lang)})`;
    }
    case "routine":
      return `MorningRoutine(${J(cleanStr(args.departure, "08:15"))}, ${J(args.steps ?? [])}, ${stateVar}, ${J(lang)})`;
    case "partir": {
      const mode = args.mode === "walk" || args.mode === "bike" || args.mode === "bus" || args.mode === "car" ? args.mode : "bus";
      const margin = args.margin === 0 || args.margin === 5 || args.margin === 10 || args.margin === 15 ? args.margin : 10;
      return `LeaveWhen(${J(cleanStr(args.event, fr ? "Rendez-vous" : "Appointment"))}, ${J(args.at ?? "")}, ${J(mode)}, ${margin}, ${stateVar}, ${J(lang)})`;
    }
    case "sommeil": {
      const mode = args.mode === "now" ? "now" : "wake";
      return `SleepCycles(${J(cleanStr(args.wake, "07:00"))}, ${J(mode)}, ${stateVar}, ${J(lang)})`;
    }
    case "rebours":
      return `CountdownBlock(${J(args.events ?? [])}, ${stateVar}, ${J(lang)})`;
    case "enveloppes":
      return args.period
        ? `WeeklyEnvelopes(${J(args.envelopes ?? [])}, ${stateVar}, ${J(lang)}, ${J(args.period)})`
        : `WeeklyEnvelopes(${J(args.envelopes ?? [])}, ${stateVar}, ${J(lang)})`;
    case "addition": {
      const hasPaid = Array.isArray(args.alreadyPaid) && args.alreadyPaid.length > 0 && args.alreadyPaid.some((n) => Number.isFinite(n) && n > 0);
      return hasPaid
        ? `BillSplit(${J(cleanStr(args.place, fr ? "Addition" : "Bill"))}, ${J(args.people ?? [])}, ${J(args.items ?? [])}, ${clampInt(args.tip ?? 0, 0, 25)}, ${stateVar}, ${J(lang)}, ${J(args.alreadyPaid)})`
        : `BillSplit(${J(cleanStr(args.place, fr ? "Addition" : "Bill"))}, ${J(args.people ?? [])}, ${J(args.items ?? [])}, ${clampInt(args.tip ?? 0, 0, 25)}, ${stateVar}, ${J(lang)})`;
    }
    case "abonnements":
      return `SubDial(${J(args.subs ?? [])}, ${stateVar}, ${J(lang)})`;
    case "tirelire": {
      const target = Math.max(10, Math.round(args.target ?? 500));
      const weekly = clampInt(args.weekly ?? 25, 5, Math.max(100, target));
      return `SavingsJar(${J(cleanStr(args.goal, fr ? "Objectif" : "Goal"))}, ${target}, ${Math.max(0, Math.round(args.saved ?? 0))}, ${weekly}, ${stateVar}, ${J(lang)})`;
    }
    case "kilo":
      return `UnitPriceScale(${J(cleanStr(args.itemA, fr ? "Produit A:1:1:kg" : "Item A:1:1:kg"))}, ${J(cleanStr(args.itemB, fr ? "Produit B:1:1:kg" : "Item B:1:1:kg"))}, ${stateVar}, ${J(lang)})`;
    case "courses":
      return `ShoppingList(${J(cleanStr(args.title, fr ? "Courses" : "Groceries"))}, ${J(args.items ?? [])}, ${stateVar}, ${J(lang)})`;
    case "menu":
      return `WeeklyMenu(${J(args.meals ?? [])}, ${stateVar}, ${J(lang)})`;
    case "recette":
      return `RecipeCard(${J(cleanStr(args.title, fr ? "Recette" : "Recipe"))}, ${clampInt(args.servings ?? 4, 1, 12)}, ${J(args.ingredients ?? [])}, ${J(args.steps ?? [])}, ${stateVar}, ${J(lang)})`;
    case "corvees":
      return `ChoreWheel(${J(args.people ?? [])}, ${J(args.chores ?? [])}, ${stateVar}, ${J(lang)})`;
    case "prets":
      return `LoanTags(${J(args.loans ?? [])}, ${stateVar}, ${J(lang)})`;
    case "pilulier":
      return `PillBox(${J(args.slots ?? [])}, ${stateVar}, ${J(lang)})`;
    case "eau":
      return `WaterGlass(${clampInt(args.goalMl ?? 2000, 500, 5000)}, ${J(args.drinks ?? [])}, ${stateVar}, ${J(lang)})`;
    case "habitudes":
      return `HabitGrid(${J(args.habits ?? [])}, ${stateVar}, ${J(lang)})`;
    case "arrosage":
      return `PlantWatering(${J(args.plants ?? [])}, ${stateVar}, ${J(lang)})`;
    case "frigo":
      return `FridgeMagnets(${J(args.items ?? [])}, ${stateVar}, ${J(lang)})`;
  }
}

/** Builds a valid root-first OpenUI Lang 1.0 program for a single Outil. */
export function buildOutilProgram(toolId: OutilId, lang: OutilLang = "fr", customArgs?: OutilCustomArgs): string {
  const meta = OUTIL_META[toolId];
  return [
    `root = Surface([${meta.stmtId}])`,
    `${meta.stateVar} = ""`,
    `${meta.stmtId} = ${buildOutilCall(toolId, lang, meta.stateVar, customArgs)}`,
  ].join("\n");
}

/** Builds a valid ordered multi-tool OpenUI Lang 1.0 program (capped at maxTools, default 5). */
export function buildMultiOutilProgram(
  toolIds: readonly OutilId[],
  lang: OutilLang = "fr",
  argsByTool?: Partial<Record<OutilId, OutilCustomArgs>>,
  maxTools = 5,
): string {
  const unique = Array.from(new Set(toolIds)).slice(0, Math.max(1, maxTools));
  if (unique.length === 0) {
    return buildFallbackProgram(lang === "fr" ? "Aucun outil sélectionné" : "No tool selected", lang === "fr" ? "Précise ta demande." : "Clarify your request.", lang);
  }
  if (unique.length === 1) return buildOutilProgram(unique[0]!, lang, argsByTool?.[unique[0]!]);
  const metas = unique.map((id) => OUTIL_META[id]);
  return [
    `root = Surface([${metas.map((m) => m.stmtId).join(", ")}])`,
    ...metas.map((m) => `${m.stateVar} = ""`),
    ...metas.map((m) => `${m.stmtId} = ${buildOutilCall(m.id, lang, m.stateVar, argsByTool?.[m.id])}`),
  ].join("\n");
}

export function buildClarifyProgram(question: string, choices: readonly string[], lang: OutilLang): string {
  return `root = Surface([clarify])\nclarify = OutilClarify(${J(question)}, ${J(choices)}, ${J(lang)})`;
}

export function buildPluginProgram(plugin: string, reason: string, lang: OutilLang): string {
  return `root = Surface([pluginCard])\npluginCard = OutilPluginPrompt(${J(plugin)}, ${J(reason)}, ${J(lang)})`;
}

export function buildFallbackProgram(title: string, note: string, lang: OutilLang): string {
  return `root = Surface([fallbackCard])\nfallbackCard = OutilFallback(${J(title)}, ${J(note)}, ${J(lang)})`;
}

export { extractOutilArgs } from "./outilsArgsExtract";
