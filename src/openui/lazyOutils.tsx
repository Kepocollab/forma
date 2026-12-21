/* Définitions OpenUI paresseuses (React.lazy + Suspense) des 20 outils + 3 cartes d'état. */
import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";
import { OutilClarify, OutilFallback, OutilPluginPrompt } from "./components/outils/cadre/OutilStatusCards";

function defineLazyOutil<T extends z.ZodObject<z.ZodRawShape>>(
  name: string,
  description: string,
  props: T,
  loader: () => Promise<ComponentType<ComponentRenderProps<z.infer<T>>>>,
) {
  const Lazy = lazy(async () => ({ default: await loader() }));
  return defineComponent({
    name,
    description,
    props,
    component: (renderProps) => (
      <Suspense fallback={<div className="min-h-[180px] w-full max-w-[480px]" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

const langSchema = z.enum(["fr", "en"]).optional();
const optionalLangSchema = langSchema;
const stateSchema = reactive(z.string());

/* ── Temps (5) ── */
export const KitchenTimer = defineLazyOutil(
  "KitchenTimer",
  "Mechanical kitchen dial (up to 4 timers). Pass title, minutes (1-60), $state, lang. Decimal minutes (1.5) or optional 5th seconds arg (90) render exact 01:30.",
  z.object({ title: z.string().default("Pâtes"), minutes: z.number().default(11), state: stateSchema, lang: optionalLangSchema, seconds: z.number().optional() }),
  () => import("./components/outils/temps").then((m) => m.KitchenTimer.component),
);

export const MorningRoutine = defineLazyOutil(
  "MorningRoutine",
  'Backward morning time ribbon. Pass departure ("HH:MM"), steps (["Name:min"], 1-90 min), $state, lang.',
  z.object({ departure: z.string().default("08:15"), steps: z.array(z.string()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/temps").then((m) => m.MorningRoutine.component),
);

export const LeaveWhen = defineLazyOutil(
  "LeaveWhen",
  'Departure ticket with margin & mode. Pass event, at ("HH:MM"|""), mode, margin, $state, lang.',
  z.object({
    event: z.string().default("Dentiste"),
    at: z.string().default(""),
    mode: z.enum(["walk", "bike", "bus", "car"]).default("bus"),
    margin: z.number().default(10),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/temps").then((m) => m.LeaveWhen.component),
);

export const SleepCycles = defineLazyOutil(
  "SleepCycles",
  '90-min sleep cycles wave band. Pass wake ("HH:MM"), mode ("wake"|"now"), $state, lang.',
  z.object({ wake: z.string().default("07:00"), mode: z.enum(["wake", "now"]).default("wake"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/temps").then((m) => m.SleepCycles.component),
);

export const CountdownBlock = defineLazyOutil(
  "CountdownBlock",
  'Tear-off desk countdown calendar. Pass events (["Label:YYYY-MM-DD"]), $state, lang.',
  z.object({ events: z.array(z.string()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/temps").then((m) => m.CountdownBlock.component),
);

/* ── Argent (5) ── */
export const WeeklyEnvelopes = defineLazyOutil(
  "WeeklyEnvelopes",
  'Weekly or monthly kraft cash envelopes. Pass envelopes (["Name:budget:left"]), $state, lang, period ("week"|"month").',
  z.object({
    envelopes: z.array(z.string()).default([]),
    state: stateSchema,
    lang: langSchema,
    period: z.enum(["week", "month"]).optional(),
  }),
  () => import("./components/outils/argent").then((m) => m.WeeklyEnvelopes.component),
);

export const BillSplit = defineLazyOutil(
  "BillSplit",
  'Receipt bill splitter. Pass place, people[], items (["Dish:price:1,0,1"]), tip (0|5|10), $state, lang. Optional 7th alreadyPaid[] ([30,0,0,0]) computes net credit; items [] renders $0 empty bill (never invent dishes; use OutilClarify on 0 people).',
  z.object({
    place: z.string().default(""),
    people: z.array(z.string()).default([]),
    items: z.array(z.string()).default([]),
    tip: z.number().default(0),
    state: stateSchema,
    lang: optionalLangSchema,
    alreadyPaid: z.array(z.number()).optional(),
  }),
  () => import("./components/outils/argent").then((m) => m.BillSplit.component),
);

export const SubDial = defineLazyOutil(
  "SubDial",
  '31-day monthly subscription dial. Pass subs (["Name:day:price"]), $state, lang. Pass [] when none given ($0 empty dial; never invent subs).',
  z.object({ subs: z.array(z.string()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/argent").then((m) => m.SubDial.component),
);

export const SavingsJar = defineLazyOutil(
  "SavingsJar",
  "Glass savings jar for a target goal. Pass goal, target, saved, weekly, $state, lang. weekly scales dynamically with target (no $100 cap).",
  z.object({
    goal: z.string().default("Vélo"),
    target: z.number().default(600),
    saved: z.number().default(0),
    weekly: z.number().default(25),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/argent").then((m) => m.SavingsJar.component),
);

export const UnitPriceScale = defineLazyOutil(
  "UnitPriceScale",
  'Unit-price balance scale. Pass itemA ("Name:price:qty:unit"), itemB, $state, lang. Native units: g, kg, oz, lb, ml, cl, L, pièce.',
  z.object({
    itemA: z.string().default("Pâtes, petit paquet:2.49:500:g"),
    itemB: z.string().default("Pâtes, grand paquet:4.29:1:kg"),
    state: stateSchema,
    lang: optionalLangSchema,
  }),
  () => import("./components/outils/argent").then((m) => m.UnitPriceScale.component),
);

/* ── Maison (5) ── */
export const ShoppingList = defineLazyOutil(
  "ShoppingList",
  'Aisle-sorted shopping list. Pass title, items (["2 avocados"]), $state, lang.',
  z.object({ title: z.string().default("Courses"), items: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/maison").then((m) => m.ShoppingList.component),
);

export const WeeklyMenu = defineLazyOutil(
  "WeeklyMenu",
  'Weekly meal planner sending ingredients to ShoppingList. Pass meals[], $state, lang.',
  z.object({ meals: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/maison").then((m) => m.WeeklyMenu.component),
);

export const RecipeCard = defineLazyOutil(
  "RecipeCard",
  "Bristol recipe card with serving scaling (1..12) and timer launch. Pass title, servings, ingredients[], steps[], $state, lang.",
  z.object({
    title: z.string().default("Crêpes"),
    servings: z.number().default(4),
    ingredients: z.array(z.string()).default([]),
    steps: z.array(z.string()).default([]),
    state: stateSchema,
    lang: optionalLangSchema,
  }),
  () => import("./components/outils/maison").then((m) => m.RecipeCard.component),
);

export const ChoreWheel = defineLazyOutil(
  "ChoreWheel",
  "Rotating household chore wheel. Pass people[], chores[], $state, lang.",
  z.object({ people: z.array(z.string()).default([]), chores: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/maison").then((m) => m.ChoreWheel.component),
);

export const LoanTags = defineLazyOutil(
  "LoanTags",
  'Kraft loan tags on a cord ("Item:Person:days:out|in"). Pass loans[], $state, lang.',
  z.object({ loans: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/maison").then((m) => m.LoanTags.component),
);

/* ── Vivant (5) ── */
export const PillBox = defineLazyOutil(
  "PillBox",
  "21-compartment weekly pill organizer. Pass slots[], $state, lang.",
  z.object({ slots: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/vivant").then((m) => m.PillBox.component),
);

export const WaterGlass = defineLazyOutil(
  "WaterGlass",
  "Daily hydration glass with ml tracking. Pass goalMl, drinks (number[]), $state, lang.",
  z.object({ goalMl: z.number().default(2000), drinks: z.array(z.number()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/vivant").then((m) => m.WaterGlass.component),
);

export const HabitGrid = defineLazyOutil(
  "HabitGrid",
  '7-day habit stamp grid. Pass habits (["Walk 20 min:9"]), $state, lang.',
  z.object({ habits: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/vivant").then((m) => m.HabitGrid.component),
);

export const PlantWatering = defineLazyOutil(
  "PlantWatering",
  'Potted plants watering shelf. Pass plants (["Monstera:7:5:monstera"]), $state, lang.',
  z.object({ plants: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/vivant").then((m) => m.PlantWatering.component),
);

export const FridgeMagnets = defineLazyOutil(
  "FridgeMagnets",
  'Fridge expiry magnets sorted by urgency. Pass items (["Chicken:2"]), $state, lang.',
  z.object({ items: z.array(z.string()).default([]), state: stateSchema, lang: optionalLangSchema }),
  () => import("./components/outils/vivant").then((m) => m.FridgeMagnets.component),
);

export { OutilClarify, OutilPluginPrompt, OutilFallback };

export const ALL_OUTIL_COMPONENTS = [
  KitchenTimer, MorningRoutine, LeaveWhen, SleepCycles, CountdownBlock,
  WeeklyEnvelopes, BillSplit, SubDial, SavingsJar, UnitPriceScale,
  ShoppingList, WeeklyMenu, RecipeCard, ChoreWheel, LoanTags,
  PillBox, WaterGlass, HabitGrid, PlantWatering, FridgeMagnets,
  OutilClarify, OutilPluginPrompt, OutilFallback,
] as const;

export const ALL_OUTIL_REFS = [
  KitchenTimer.ref, MorningRoutine.ref, LeaveWhen.ref, SleepCycles.ref, CountdownBlock.ref,
  WeeklyEnvelopes.ref, BillSplit.ref, SubDial.ref, SavingsJar.ref, UnitPriceScale.ref,
  ShoppingList.ref, WeeklyMenu.ref, RecipeCard.ref, ChoreWheel.ref, LoanTags.ref,
  PillBox.ref, WaterGlass.ref, HabitGrid.ref, PlantWatering.ref, FridgeMagnets.ref,
  OutilClarify.ref, OutilPluginPrompt.ref, OutilFallback.ref,
] as const;
