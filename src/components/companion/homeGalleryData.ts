import type { ContextLang } from "@/context/types";
import { buildQuotesSurface, parseQuotesTable } from "@/context/impact/quotesEngine";
import { exampleMorning, isHiddenSampleHelperId } from "@/engine/exampleSpaces";
import { LOCAL_PROGRAMS } from "@/engine/scenarios";
import { buildStarterTool } from "@/engine/starterTools";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { databaseExample } from "@/openui/promptExamples";

export interface HomeGalleryCard {
  key: string;
  title: string;
  prompt: string;
  code: string;
  state: Record<string, unknown>;
  workspaceId?: string;
  primaryTestId?: boolean;
}

const SAMPLE_PROMPTS: Record<string, { fr: string; en: string }> = {
  "forma-sample-today": { fr: "Planifie ma journée de travail", en: "Plan my workday schedule" },
  "forma-sample-ledger": { fr: "Analyse mes dépenses du mois", en: "Analyze my monthly spending" },
  "forma-sample-project": { fr: "Planifie un lancement produit", en: "Plan a product launch timeline" },
};

const STUDIO_LAYOUT = JSON.stringify({
  selected: "sofa",
  pieces: {
    window: { x: 3.0, y: 0.14, w: 2.2, h: 0.2, placed: true },
    desk: { x: 1.3, y: 0.9, w: 1.6, h: 0.8, placed: true },
    lounge: { x: 4.3, y: 2.1, w: 2.4, h: 1.8, placed: true },
    sofa: { x: 4.4, y: 1.9, w: 2.1, h: 0.9, placed: true },
    table: { x: 2.6, y: 2.3, w: 1.2, h: 0.7, placed: true },
    shelf: { x: 4.6, y: 3.9, w: 1.6, h: 0.4, placed: true },
    door: { x: 1.1, y: 4.42, w: 0.9, h: 0.15, placed: true },
  },
});

const catalogCache = new Map<ContextLang, readonly HomeGalleryCard[]>();
let sessionSeedCache: number | null = null;

export function getGallerySessionSeed(): number {
  if (typeof window === "undefined") return 0;
  if (sessionSeedCache === null) sessionSeedCache = Math.floor(Math.random() * 0x7fffffff) + 1;
  return sessionSeedCache;
}

function quotesShowcase(lang: ContextLang): HomeGalleryCard {
  const fr = lang === "fr";
  const headers = fr
    ? ["Prestataire", "Impression EUR", "Livraison EUR", "Délai jours"]
    : ["Vendor", "Print USD", "Shipping USD", "Lead days"];
  const rows = [
    ["Nova", "210", "20", "6"],
    ["Atlas", "245", "0", "3"],
    ["Orbe", "216", "15", "4"],
  ];
  const table = parseQuotesTable(headers, rows, [0, 1, 2, 3], "gallery-quotes", "quotes.csv", 1, lang);
  const built = buildQuotesSurface({
    table,
    lang,
    prompt: fr ? "Comparer 3 devis sous 4 jours" : "Compare 3 quotes under 4 days",
    subject: fr ? "Affiches" : "Posters",
  });
  return {
    key: "gallery-quotes",
    title: fr ? "Comparatif devis" : "Quote comparison",
    prompt: fr ? "Compare trois devis d'impression sous 4 jours" : "Compare three print quotes under 4 days",
    code: built.code,
    state: built.initialState,
  };
}

function scenarioCard(
  id: string,
  title: string,
  prompt: string,
  code: string,
  state: Record<string, unknown> = {},
): HomeGalleryCard {
  return { key: `gallery-${id}`, title, prompt, code, state };
}

export function getHomeGalleryCatalog(lang: ContextLang): readonly HomeGalleryCard[] {
  const hit = catalogCache.get(lang);
  if (hit) return hit;

  const fr = lang === "fr";
  const morning = exampleMorning(lang)
    .filter((item) => !isHiddenSampleHelperId(item.id))
    .map<HomeGalleryCard>((item) => ({
      key: item.id,
      title: item.title,
      prompt: SAMPLE_PROMPTS[item.id]?.[lang] ?? item.title,
      code: item.code,
      state: item.state,
    }));

  const room = buildStarterTool("room", lang);
  const items: HomeGalleryCard[] = [
    ...morning,
    scenarioCard(
      "rent-vs-buy",
      fr ? "Louer vs Acheter" : "Rent vs Buy",
      fr ? "Compare louer et acheter un logement sur 10 ans" : "Compare renting and buying a home over ten years",
      LOCAL_PROGRAMS["rent-vs-buy"]!.code,
    ),
    scenarioCard(
      "cities",
      fr ? "Comparer des villes" : "Lisbon, Porto or Valencia?",
      fr ? "Compare Lisbonne, Porto et Valence" : "Compare Lisbon, Porto and Valencia",
      LOCAL_PROGRAMS["cities"]!.code,
    ),
    quotesShowcase(lang),
    scenarioCard(
      "savings",
      fr ? "Objectif épargne" : "Savings & Runway",
      fr ? "Modélise mon épargne et mon fonds d'urgence" : "Model my monthly savings and emergency fund",
      LOCAL_PROGRAMS["savings"]!.code,
    ),
    scenarioCard(
      "sprint",
      fr ? "Sprint focus" : "Deep-Work Sprint",
      fr ? "Planifie un sprint de deep work sur la semaine" : "Plan a weekly deep-work sprint",
      LOCAL_PROGRAMS["sprint"]!.code,
    ),
    scenarioCard(
      "running",
      fr ? "Plan entraînement" : "Half marathon · 10 weeks",
      fr ? "Planifie mon premier semi-marathon en 10 semaines" : "Plan my first half marathon in 10 weeks",
      LOCAL_PROGRAMS["running"]!.code,
    ),
    scenarioCard(
      "travel",
      fr ? "Budget voyage" : "Trip & Travel Budget",
      fr ? "Prépare un budget voyage sur 10 jours" : "Plan a 10-day trip budget",
      LOCAL_PROGRAMS["travel"]!.code,
    ),
    scenarioCard(
      "room",
      room.title,
      fr ? "Organise le plan d'un studio de 6m par 4,5m" : "Lay out a 6m by 4.5m studio room",
      room.code,
      { $layout: STUDIO_LAYOUT },
    ),
    scenarioCard(
      "database",
      fr ? "Choix base cloud" : "Cloud database",
      fr ? "Compare 6 bases de données cloud" : "Compare 6 cloud databases",
      databaseExample,
    ),
  ];

  catalogCache.set(lang, items);
  return items;
}

function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Distribute 12 diverse, always-populated gallery projects across 6 columns (3 unique cards/column).
 * Personal saved workspaces live in the TopBar spaces menu, so the home backdrop never displays
 * empty draft cards or leaks personal spaces.
 */
export function buildGalleryColumns(
  lang: ContextLang,
  _workspaces: readonly SavedWorkspace[],
  seed: number,
): HomeGalleryCard[][] {
  const shuffled = shuffleWithSeed(getHomeGalleryCatalog(lang), seed);
  const firstHalf = shuffled.slice(0, 6);
  const secondHalf = shuffled.slice(6, 12);

  return Array.from({ length: 6 }, (_, col) => [
    firstHalf[col]!,
    secondHalf[(col + 1) % 6]!,
    col % 2 === 0 ? firstHalf[(col + 2) % 6]! : secondHalf[(col + 4) % 6]!,
  ]);
}
