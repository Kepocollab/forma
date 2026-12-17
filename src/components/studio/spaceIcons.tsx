import {
  BookOpen, CalendarRange, Compass, FileText, Scale, StickyNote, TrendingUp, Wallet, type LucideIcon,
} from "lucide-react";

/** Known scenario ids win outright, before any keyword guess. */
const EXACT: Record<string, LucideIcon> = {
  day: BookOpen, planner: BookOpen, "review-deck": BookOpen, laptop: Scale, "laptop-checklist": Scale,
  ledger: Wallet, savings: Wallet, subscriptions: Wallet, allocation: Wallet, "budget-split": Wallet,
  project: CalendarRange, sprint: CalendarRange, quotes: Scale, "weighted-matrix": Scale,
  map: Compass, "place-board": Compass, travel: Compass, city: Compass, cities: Compass,
  note: StickyNote, notes: StickyNote, "rent-vs-buy": TrendingUp, projection: TrendingUp, "projection-sim": TrendingUp,
};

/** Nature words, most specific first: a quote stays a quote before any money word. */
const RULES: readonly (readonly [LucideIcon, readonly string[]])[] = [
  [StickyNote, ["note", "memo", "idee", "idea", "remarque"]],
  [Scale, ["quote", "devis", "compare", "comparison", "matrix", "matrice", "offer", "offre", "vendor", "laptop", "decision"]],
  [Compass, ["map", "carte", "city", "cities", "ville", "place", "lieu", "travel", "trip", "voyage", "destination"]],
  [CalendarRange, ["project", "projet", "launch", "lancement", "sprint", "roadmap", "timeline", "milestone", "jalon", "plan", "planning", "calendar"]],
  [TrendingUp, ["projection", "rent", "loyer", "runway", "invest", "growth", "compound", "interest", "placement"]],
  [Wallet, ["ledger", "depense", "expense", "budget", "saving", "epargne", "allocation", "subscription", "abonnement", "spend", "burn", "money", "income", "finance"]],
  [BookOpen, ["day", "journee", "today", "aujourd", "planner", "routine", "journal", "review", "flashcard", "agenda"]],
];

/** Lowercase, accent-free text so `Dépenses` and `depenses` match the same rule. */
function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Whole tokens plus a plural tolerance: "plan" never fires on "planning" by accident. */
function has(tokens: readonly string[], word: string): boolean {
  return tokens.some((token) => token === word || token === `${word}s`);
}

/** True nature of a space from its scenario and title. Falls back to a plain page, never a layer stack. */
export function spaceKindIcon(scenarioId = "", title = ""): LucideIcon {
  const id = fold(scenarioId.trim());
  const exact = EXACT[id];
  if (exact) return exact;
  const tokens = fold(`${id} ${title}`).split(/[^a-z0-9]+/u).filter(Boolean);
  for (const [Icon, words] of RULES) {
    if (words.some((word) => has(tokens, word))) return Icon;
  }
  return FileText;
}

export function SpaceKindIcon({ scenarioId, title, size = 16 }: { scenarioId?: string; title?: string; size?: number }) {
  const Icon = spaceKindIcon(scenarioId, title);
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" className="fs-kind-icon" />;
}
