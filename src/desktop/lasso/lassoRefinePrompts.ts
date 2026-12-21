/**
 * Contextual Slow Burn `Refine` placeholders & 2 quiet 1-click refine chips per active TRAIT Canvas primitive.
 * Pure helper — zero React/DOM dependency, strict FR/EN parity.
 */

export interface LassoRefineGuide {
  readonly primitive:
    | "TranslateCard"
    | "LiveFormula"
    | "ScatterPlot"
    | "StepFlow"
    | "AxisCompare"
    | "AnnotatedExcerpt"
    | "InkScene"
    | "GlossCard"
    | "generic";
  readonly placeholder: string;
  readonly chips: readonly [string, string];
}

const GUIDES: Record<LassoRefineGuide["primitive"], { readonly fr: Omit<LassoRefineGuide, "primitive">; readonly en: Omit<LassoRefineGuide, "primitive"> }> = {
  TranslateCard: {
    fr: { placeholder: "Changer le ton ou ajouter un exemple…", chips: ["Ton formel", "Exemple d’usage"] },
    en: { placeholder: "Change tone or add an example…", chips: ["Formal tone", "Usage example"] },
  },
  LiveFormula: {
    fr: { placeholder: "Ajouter une variable ou un scénario…", chips: ["Ajouter la TVA 20 %", "Scénario prudent"] },
    en: { placeholder: "Add a variable or scenario…", chips: ["Add 20% VAT", "Conservative case"] },
  },
  ScatterPlot: {
    fr: { placeholder: "Filtrer ou surligner le meilleur…", chips: ["Mettre le meilleur en avant", "Comparer les 2 meilleurs"] },
    en: { placeholder: "Filter or highlight the winner…", chips: ["Highlight best pick", "Compare top 2"] },
  },
  StepFlow: {
    fr: { placeholder: "Détailler une étape ou un plan B…", chips: ["Ajouter un plan B", "Simplifier en 3 étapes"] },
    en: { placeholder: "Expand a step or add a fallback…", chips: ["Add fallback plan", "Simplify to 3 steps"] },
  },
  AxisCompare: {
    fr: { placeholder: "Ajouter un critère ou changer la priorité…", chips: ["Priorité au prix", "Ajouter un critère"] },
    en: { placeholder: "Add a criterion or shift priority…", chips: ["Prioritize price", "Add a criterion"] },
  },
  AnnotatedExcerpt: {
    fr: { placeholder: "Vérifier un risque ou réécrire une clause…", chips: ["Clause plus équilibrée", "Résumer les risques"] },
    en: { placeholder: "Check a risk or rewrite a clause…", chips: ["Balanced rewrite", "Summarize risks"] },
  },
  InkScene: {
    fr: { placeholder: "Approfondir ou donner une analogie…", chips: ["Analogie concrète", "Schéma simplifié"] },
    en: { placeholder: "Go deeper or add an analogy…", chips: ["Everyday analogy", "Simpler diagram"] },
  },
  GlossCard: {
    fr: { placeholder: "Approfondir ou donner un exemple…", chips: ["Exemple concret", "Version ultra-courte"] },
    en: { placeholder: "Go deeper or add an example…", chips: ["Concrete example", "One-line version"] },
  },
  generic: {
    fr: { placeholder: "Affiner cette interface…", chips: ["Vue plus compacte", "Traduire en anglais"] },
    en: { placeholder: "Refine this interface…", chips: ["Compact view", "Translate to French"] },
  },
};

const MATCHERS: ReadonlyArray<readonly [Exclude<LassoRefineGuide["primitive"], "generic">, RegExp]> = [
  ["ScatterPlot", /\bScatterPlot\s*\(/],
  ["StepFlow", /\bStepFlow\s*\(/],
  ["AxisCompare", /\bAxisCompare\s*\(/],
  ["AnnotatedExcerpt", /\bAnnotatedExcerpt\s*\(/],
  ["LiveFormula", /\bLiveFormula\s*\(/],
  ["InkScene", /\bInkScene\s*\(/],
  ["TranslateCard", /\bTranslateCard\s*\(/],
  ["GlossCard", /\bGlossCard\s*\(/],
];

/** Returns a contextual Refine placeholder and 2 quiet focus-only refine chips for the active OpenUI program. */
export function getLassoRefineGuide(code: string, lang: "fr" | "en"): LassoRefineGuide {
  if (code) {
    for (const [primitive, re] of MATCHERS) {
      if (re.test(code)) return { primitive, ...GUIDES[primitive][lang] };
    }
  }
  return { primitive: "generic", ...GUIDES.generic[lang] };
}
