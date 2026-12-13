import type { ContextLang } from "@/context/types";

export type StarterToolId = "map" | "room" | "review" | "budget" | "matrix" | "projection" | "media";

export interface StarterProgram {
  id: StarterToolId;
  scenarioId: string;
  title: string;
  code: string;
  initialState: Record<string, unknown>;
}

const STARTER_IDS = new Set<string>(["map", "room", "review", "budget", "matrix", "projection", "media"]);

export function isStarterToolId(id: string): id is StarterToolId {
  return STARTER_IDS.has(id);
}

function buildMapStarter(lang: ContextLang, fr: boolean): StarterProgram {
  return {
    id: "map",
    scenarioId: "place-board",
    title: fr ? "Carte du monde" : "World map",
    code: [
      "root = Surface([places])",
      '$locations = ""',
      `places = PlaceBoard(["Paris", "Tokyo", "New York", "Lisbon"], "${lang}", $locations)`,
    ].join("\n"),
    initialState: { $locations: "" },
  };
}

function buildRoomStarter(lang: ContextLang, fr: boolean): StarterProgram {
  const title = fr ? "Plan du studio" : "Studio layout";
  const items = fr
    ? '[{id: "desk", label: "Bureau", w: 1.6, h: 0.8, kind: "fixture"}, {id: "sofa", label: "Canapé", w: 2.1, h: 0.9, kind: "object"}, {id: "table", label: "Table basse", w: 1.2, h: 0.7, kind: "object"}, {id: "shelf", label: "Bibliothèque", w: 1.6, h: 0.4, kind: "fixture"}, {id: "lounge", label: "Zone détente", w: 2.4, h: 1.8, kind: "zone"}, {id: "window", label: "Baie vitrée", w: 2.2, h: 0.2, kind: "wall"}, {id: "door", label: "Entrée", w: 0.9, h: 0.15, kind: "door-south"}]'
    : '[{id: "desk", label: "Desk", w: 1.6, h: 0.8, kind: "fixture"}, {id: "sofa", label: "Sofa", w: 2.1, h: 0.9, kind: "object"}, {id: "table", label: "Coffee table", w: 1.2, h: 0.7, kind: "object"}, {id: "shelf", label: "Bookshelf", w: 1.6, h: 0.4, kind: "fixture"}, {id: "lounge", label: "Lounge zone", w: 2.4, h: 1.8, kind: "zone"}, {id: "window", label: "Window wall", w: 2.2, h: 0.2, kind: "wall"}, {id: "door", label: "Entry door", w: 0.9, h: 0.15, kind: "door-south"}]';
  return {
    id: "room",
    scenarioId: "spatial-board",
    title,
    code: `root = Surface([room])\n$layout = "{}"\nroom = SpatialBoard("${title}", 6, 4.5, ${items}, $layout, "${lang}")`,
    initialState: { $layout: "{}" },
  };
}

function buildReviewStarter(lang: ContextLang, fr: boolean): StarterProgram {
  const title = fr ? "Cartes mémo" : "Flashcard deck";
  const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const kbd = isApple ? "⌘K" : "Ctrl+K";
  const cards = fr
    ? `[{question: "Pourquoi des interfaces plutôt qu’un fil de chat ?", answer: "Les curseurs, tableaux et cartes changent la réponse en direct sans relancer le prompt."}, {question: "Que pilote une variable $state ?", answer: "Chaque graphique, jauge et indicateur relié se recalcule instantanément."}, {question: "Comment comparer deux scénarios ?", answer: "Ouvrir Plan B dans le menu de l’espace pour comparer côte à côte."}, {question: "Comment modifier ou enrichir ce jeu ?", answer: "Cliquer sur Modifier sur une carte ou + Ajouter une carte ci-dessus."}, {question: "Comment naviguer entre vos outils ?", answer: "Utiliser le raccourci ${kbd} ou épingler un instrument dans la barre."}]`
    : `[{question: "Why live interfaces over chat walls?", answer: "Sliders, tables, and boards update the answer in place without re-prompting."}, {question: "What does a $state binding drive?", answer: "Every connected chart, metric tile, and split bar recalculates at 120 Hz."}, {question: "How do you compare two alternatives?", answer: "Open Plan B from the workspace menu to inspect both options side by side."}, {question: "How can you customize this deck?", answer: "Click Edit on any card or press + Add card to append your own prompts."}, {question: "How do you switch tools fast?", answer: "Press ${kbd} or pin any instrument to keep it one click away."}]`;
  return {
    id: "review",
    scenarioId: "review-deck",
    title,
    code: `root = Surface([deck])\n$deck = ""\ndeck = ReviewDeck("${title}", ${cards}, $deck, "${lang}")`,
    initialState: { $deck: "" },
  };
}

function buildBudgetStarter(fr: boolean): StarterProgram {
  const title = fr ? "Budget mensuel" : "Monthly budget";
  const cur = fr ? "€" : "$";
  const presets = fr ? ["Équilibré", "Croissance", "Sobre"] : ["Balanced", "Growth", "Lean"];
  const initPreset = presets[0];
  const c = fr ? ["Essentiels", "Épargne", "Projets", "Réserve"] : ["Essentials", "Savings", "Projects", "Buffer"];
  return {
    id: "budget",
    scenarioId: "budget-split",
    title,
    code: [
      "root = Surface([head, grid])",
      "$total = 3500",
      `$preset = "${initPreset}"`,
      "$keepBuffer = true",
      "$b1 = 50",
      "$b2 = 20",
      "$b3 = 15",
      "$b4 = 15",
      `targetCore = $preset == "${presets[2]}" ? 45 : ($preset == "${presets[1]}" ? 40 : 50)`,
      `targetSave = ($preset == "${presets[1]}" ? 35 : ($preset == "${presets[2]}" ? 25 : 20)) + ($keepBuffer ? 0 : 5)`,
      "targetBuf = $keepBuffer ? 15 : 5",
      `head = SurfaceHeader("${title}", @FormatCurrency($total, "${cur}"), "${fr ? "Copier" : "Copy split"}", @CopySummary("${title}", @FormatCurrency($total, "${cur}") + " · " + $preset + " (" + ($b2 + $b4) + "% ${fr ? "épargne + réserve" : "savings + buffer"})"))`,
      'grid = SectionGrid("2", [visuals, controls])',
      'visuals = ControlPanel("", [metrics, split])',
      "metrics = MetricStrip([mIncome, mSaved, mCore])",
      `mIncome = MetricTile("${fr ? "Budget mensuel" : "Monthly budget"}", @FormatCurrency($total, "${cur}"))`,
      `mSaved = MetricTile("${fr ? "Épargne + réserve" : "Savings + buffer"}", @FormatCurrency(@MonthlyAmount($total, $b2 + $b4), "${cur}"), ($b2 + $b4) + "% · ${fr ? "cible" : "target"} " + (targetSave + targetBuf) + "%", "positive")`,
      `mCore = MetricTile("${c[0]}", @FormatCurrency(@MonthlyAmount($total, $b1), "${cur}"), $b1 + "% · ${fr ? "cible" : "target"} " + targetCore + "%", "neutral")`,
      `split = BudgetSplit("${fr ? "Répartition" : "Allocation"}", $total, "${fr ? " / mois" : " / mo"}", [BudgetSlice("essentials", "${c[0]}", $b1, targetCore, "positive"), BudgetSlice("savings", "${c[1]}", $b2, targetSave, "signal"), BudgetSlice("projects", "${c[2]}", $b3, 15, "neutral"), BudgetSlice("buffer", "${c[3]}", $b4, targetBuf, "warning")], "${cur}")`,
      `controls = ControlPanel("${fr ? "Réglages du budget" : "Budget levers"}", [presetBar, slTotal, bufferToggle])`,
      `presetBar = ChoiceBar("preset", "${fr ? "Stratégie" : "Allocation style"}", $preset, ["${presets[0]}", "${presets[1]}", "${presets[2]}"])`,
      `slTotal = SliderControl("total", "${fr ? "Revenu mensuel" : "Monthly budget"}", $total, 1000, 12000, 100, "${cur}", "${fr ? " / mois" : " / mo"}")`,
      `bufferToggle = ToggleSwitch("keep-buffer", "${fr ? "Réserve de sécurité 15%" : "15% safety buffer"}", $keepBuffer, "${fr ? "Fixe la cible réserve à 15% vs 5%" : "Sets buffer target to 15% vs 5%"}")`,
    ].join("\n"),
    initialState: { $total: 3500, $preset: initPreset, $keepBuffer: true, $b1: 50, $b2: 20, $b3: 15, $b4: 15 },
  };
}

function buildMatrixStarter(fr: boolean): StarterProgram {
  const title = fr ? "Matrice de décision" : "Decision matrix";
  const cr = fr ? ["Impact", "Rapidité", "Coût", "Simplicité"] : ["Impact", "Speed", "Cost", "Clarity"];
  return {
    id: "matrix",
    scenarioId: "weighted-matrix",
    title,
    code: [
      "root = Surface([head, board])",
      '$pick = "a"',
      "$w1 = 35",
      "$w2 = 25",
      "$w3 = 20",
      "$w4 = 20",
      `head = SurfaceHeader("${title}", "${fr ? "4 critères · 3 options" : "4 criteria · 3 options"}")`,
      `board = WeightedMatrix("${fr ? "Critères pondérés" : "Weighted criteria"}", $pick, [c1, c2, c3, c4], [m1, m2, m3])`,
      `c1 = MatrixCriterion("impact", "${cr[0]}", $w1)`,
      `c2 = MatrixCriterion("speed", "${cr[1]}", $w2)`,
      `c3 = MatrixCriterion("cost", "${cr[2]}", $w3)`,
      `c4 = MatrixCriterion("clarity", "${cr[3]}", $w4)`,
      `m1 = MatrixCandidate("a", "Option A", "${fr ? "3 sem." : "3 wk"}", [86, 78, 80, 88], "${fr ? "Meilleur compromis global" : "Strongest overall balance"}", "${fr ? "Coût intermédiaire" : "Moderate upfront effort"}", "${fr ? "Sûre" : "Balanced"}", @Set($pick, "a"))`,
      `m2 = MatrixCandidate("b", "Option B", "${fr ? "2 sem. · +coût" : "2 wk · +cost"}", [78, 95, 64, 74], "${fr ? "Mise en ligne la plus rapide" : "Ships first to users"}", "${fr ? "Budget plus élevé" : "Higher cost and polish debt"}", "${fr ? "Rapide" : "Fastest"}", @Set($pick, "b"))`,
      `m3 = MatrixCandidate("c", "Option C", "${fr ? "4 sem. · économe" : "4 wk · low cost"}", [72, 70, 95, 84], "${fr ? "Coût minimal et code léger" : "Lowest cost and clean scope"}", "${fr ? "Portée initiale réduite" : "Narrower initial scope"}", "${fr ? "Sobre" : "Lean"}", @Set($pick, "c"))`,
    ].join("\n"),
    initialState: { $pick: "a", $w1: 35, $w2: 25, $w3: 20, $w4: 20 },
  };
}

function buildProjectionStarter(fr: boolean): StarterProgram {
  const title = fr ? "Simulateur d'épargne" : "Savings projection";
  const cur = fr ? "€" : "$";
  const profiles = fr ? ["Prudent", "Équilibré", "Ambitieux"] : ["Conservative", "Balanced", "Ambitious"];
  const horizons = fr ? ["1 an", "3 ans", "5 ans", "10 ans"] : ["1 yr", "3 yr", "5 yr", "10 yr"];
  const initProfile = profiles[1];
  const initHorizon = horizons[1];
  return {
    id: "projection",
    scenarioId: "projection-sim",
    title,
    code: [
      "root = Surface([head, grid])",
      "$monthly = 600",
      `$horizon = "${initHorizon}"`,
      `$profile = "${initProfile}"`,
      "$target = 25000",
      `months = $horizon == "${horizons[0]}" ? 12 : ($horizon == "${horizons[2]}" ? 60 : ($horizon == "${horizons[3]}" ? 120 : 36))`,
      `rate = $profile == "${profiles[0]}" ? 2.5 : ($profile == "${profiles[2]}" ? 8 : 5)`,
      `head = SurfaceHeader("${title}", $horizon, "${fr ? "Copier" : "Copy plan"}", @CopySummary("${title}", @FormatCurrency(@CompoundTotal($monthly, rate, months), "${cur}") + " · " + $horizon + " (" + $profile + ")"))`,
      'grid = SectionGrid("2", [visuals, controls])',
      'visuals = ControlPanel("", [metrics, spark, chart])',
      "metrics = MetricStrip([mTotal, mMonthly, mYield])",
      `mTotal = MetricTile("${fr ? "Total projeté" : "Projected total"}", @FormatCurrency(@CompoundTotal($monthly, rate, months), "${cur}"), @FormatCurrency(@CompoundTotal($monthly, rate, months) - $monthly * months, "${cur}") + " ${fr ? "intérêts" : "growth"}", "positive")`,
      `mMonthly = MetricTile("${fr ? "Dépôt mensuel" : "Monthly deposit"}", @FormatCurrency($monthly, "${cur}"))`,
      `mYield = MetricTile("${fr ? "Rendement annuel" : "Annual yield"}", rate + "%", $profile, "signal")`,
      `spark = SparkBar("${fr ? "Progression vers l'objectif" : "Progress toward target"}", @CompoundTotal($monthly, rate, months), $target)`,
      `chart = ProjectionChart("${fr ? "Évolution du capital" : "Projected balance"}", @CompoundSeries($monthly, rate, months), $horizon, $target, @LinearSeries($monthly, months), "${cur}", "${fr ? "Avec rendement" : "Projected"}", "${fr ? "Versements" : "Deposits"}", $monthly, 100, 3000, "${fr ? "Dépôt mensuel" : "Monthly deposit"}")`,
      `controls = ControlPanel("${fr ? "Paramètres" : "Adjust plan"}", [profileBar, horizonBar, slMonthly, slTarget])`,
      `profileBar = ChoiceBar("profile", "${fr ? "Profil" : "Return profile"}", $profile, ["${profiles[0]}", "${profiles[1]}", "${profiles[2]}"])`,
      `horizonBar = ChoiceBar("horizon", "${fr ? "Horizon" : "Horizon"}", $horizon, ["${horizons[0]}", "${horizons[1]}", "${horizons[2]}", "${horizons[3]}"])`,
      `slMonthly = SliderControl("monthly", "${fr ? "Dépôt mensuel" : "Monthly deposit"}", $monthly, 100, 3000, 50, "${cur}", "${fr ? " / mois" : " / mo"}")`,
      `slTarget = SliderControl("target", "${fr ? "Objectif" : "Target goal"}", $target, 5000, 150000, 1000, "${cur}", null)`,
    ].join("\n"),
    initialState: { $monthly: 600, $horizon: initHorizon, $profile: initProfile, $target: 25000 },
  };
}

function buildMediaStarter(lang: ContextLang, fr: boolean): StarterProgram {
  const title = fr ? "Galerie média" : "Media board";
  const code = fr
    ? [
        "root = Surface([media])",
        '$board = ""',
        `media = MediaBoard("${title}", [m1, m2, m3], $board, "${lang}")`,
        'm1 = MediaItem("hero", "Plan d’ouverture", "image", "Glisse une image locale sur cette carte.", ["visuel", "studio"])',
        'm2 = MediaItem("motion", "Démo interaction", "video", "Dépose un MP4, WebM ou MOV pour l’aperçu.", ["vidéo", "motion"])',
        'm3 = MediaItem("mobile", "Vue compacte", "image", "Organise, édite la légende ou ouvre en grand.", ["mobile"])',
      ].join("\n")
    : [
        "root = Surface([media])",
        '$board = ""',
        `media = MediaBoard("${title}", [m1, m2, m3], $board, "${lang}")`,
        'm1 = MediaItem("hero", "Hero frame", "image", "Drop a local PNG, JPEG, or WebP here.", ["visual", "studio"])',
        'm2 = MediaItem("motion", "Motion clip", "video", "Drop a local MP4, WebM, or MOV preview.", ["video", "motion"])',
        'm3 = MediaItem("mobile", "Compact view", "image", "Reorder, tag, or open in the lightbox.", ["mobile"])',
      ].join("\n");
  return { id: "media", scenarioId: "media-board", title, code, initialState: { $board: "" } };
}

/** Build a complete, valid OpenUI Lang 1.0 starter workspace for Blank tools. */
export function buildStarterTool(id: StarterToolId, lang: ContextLang): StarterProgram {
  const fr = lang === "fr";
  switch (id) {
    case "map":
      return buildMapStarter(lang, fr);
    case "room":
      return buildRoomStarter(lang, fr);
    case "review":
      return buildReviewStarter(lang, fr);
    case "budget":
      return buildBudgetStarter(fr);
    case "matrix":
      return buildMatrixStarter(fr);
    case "projection":
      return buildProjectionStarter(fr);
    case "media":
      return buildMediaStarter(lang, fr);
  }
}
