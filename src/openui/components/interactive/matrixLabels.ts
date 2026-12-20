export type MatrixLanguage = "fr" | "en";

const NARROW_SPACE = "\u202f";
/** French typography: every no-break space in a formatted number becomes a narrow one. */
const tighten = (text: string): string => text.replace(/[\u00a0\u202f]/g, NARROW_SPACE);

const percentFormat: Record<MatrixLanguage, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 }),
};
const integerFormat: Record<MatrixLanguage, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }),
};
const signedFormat: Record<MatrixLanguage, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
  fr: new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
};

/** Displayed normalized share, e.g. 36 → "36%" / "36 %" with a narrow no-break space. */
export const shareText = (value: number, lang: MatrixLanguage): string =>
  tighten(percentFormat[lang].format(Math.max(0, Math.min(100, value)) / 100));
export const countText = (value: number, lang: MatrixLanguage): string => tighten(integerFormat[lang].format(value));
/** Signed one-decimal lead, e.g. +4.1 / −0.6. */
export const signedText = (value: number, lang: MatrixLanguage): string =>
  tighten(signedFormat[lang].format(Object.is(value, -0) ? 0 : value));

/** One typographic piece of the robustness headline; `ink` carries the decision. */
export type HeadlineTone = "ink";
export interface HeadlinePart {
  text: string;
  tone?: HeadlineTone;
}

const normalizeCopy = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();

const copyTokens = (value: string): Set<string> =>
  new Set(normalizeCopy(value).split(/[^a-z0-9%]+/).filter((token) => token.length > 2));

/** True when two copy fields would say the same thing twice; the spotlight renders one. */
export function isNearDuplicate(a: string, b: string): boolean {
  const left = normalizeCopy(a);
  const right = normalizeCopy(b);
  if (!left || !right) return false;
  if (left === right || left.includes(right) || right.includes(left)) return true;
  const leftTokens = copyTokens(a);
  const rightTokens = copyTokens(b);
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  if (shared === 0) return false;
  const overlap = shared / Math.min(leftTokens.size, rightTokens.size);
  return shared / (leftTokens.size + rightTokens.size - shared) >= 0.6 || overlap >= 0.85;
}

export const matrixLabels = {
  fr: {
    sole: "Seul critère", leader: "En tête", recommended: "Recommandé", myPick: "Mon choix", pickLabel: "Mon choix :", personal: "Ajout", unranked: "Non notée",
    weight: (label: string) => "Poids de " + label,
    share: (value: number) => shareText(value, "fr"),
    score: (value: number) => countText(value, "fr") + " sur 100",
    tip: (name: string, direction: "up" | "down", share: number) =>
      name + " passe devant " + (direction === "up" ? "au-dessus de " : "en dessous de ") + shareText(share, "fr"),
    remove: (name: string) => "Retirer " + name,
    addForm: "Ajouter une option", name: "Nom de l’option", context: "Détail de l’option", highlight: "Point fort de l’option",
    note: (label: string) => "Note pour " + label,
    weights: "Priorités", balance: "Équilibrer", restore: "Rétablir",
    makeWinnerFor: (name: string) => "Mettre " + name + " en tête",
    tiedRow: "Égalité",
    minimumShift: (label: string) => "Ajuste le moins possible les poids en favorisant " + label,
    against: (delta: number, rival: string) => delta === 0 ? "À égalité avec " + rival :
      countText(Math.abs(delta), "fr") + (Math.abs(delta) === 1 ? " point" : " points") +
      (delta > 0 ? " de plus que " : " de moins que ") + rival,
    dominated: "Ne peut pas passer en tête en changeant les poids.",
    leaderBy: (name: string, points: number) =>
      name + " mène avec " + countText(points, "fr") + (points === 1 ? " point" : " points") + " d’avance.",
    holdsWhile: (criterion: string, direction: "up" | "down", share: number, current: number): HeadlinePart[] => [
      { text: "En tête tant que " },
      { text: criterion, tone: "ink" },
      { text: direction === "up" ? " reste sous " : " reste au-dessus de " },
      { text: shareText(share, "fr"), tone: "ink" },
      { text: " (actuellement " + shareText(current, "fr") + ")." },
    ],
    noSingleFlip: "Aucun changement de poids isolé ne peut renverser ce classement.",
    tiedAt: (score: number): HeadlinePart[] => [
      { text: "Égalité à " },
      { text: countText(score, "fr"), tone: "ink" },
      { text: " — déplacez un poids pour départager." },
    ],
    tiedBetween: (first: string, second: string, score: number) =>
      first + " et " + second + " sont à égalité à " + countText(score, "fr") + ".",
    oneCriterion: (label: string) => "Un seul critère : classement par " + label,
    rankSummary: (name: string, score: number) => "#1 " + name + " · " + countText(score, "fr") + "/100",
    newLeader: (name: string, score: number) => "Nouveau n°1 : " + name + ", " + countText(score, "fr") + "/100.",
    contribution: "Contribution de chaque critère au score",
    why: "Pourquoi le n°1 mène",
    whyAhead: (name: string) => name + " devant",
    net: "Écart net", units: "points",
  },
  en: {
    sole: "Only criterion", leader: "Leader", recommended: "Recommended", myPick: "My pick", pickLabel: "My pick:", personal: "Custom", unranked: "Needs scores",
    weight: (label: string) => label + " weight",
    share: (value: number) => shareText(value, "en"),
    score: (value: number) => countText(value, "en") + " out of 100",
    tip: (name: string, direction: "up" | "down", share: number) =>
      name + " leads " + (direction === "up" ? "above " : "below ") + shareText(share, "en"),
    remove: (name: string) => "Remove " + name,
    addForm: "Add a decision option", name: "Option name", context: "Option price or meta", highlight: "Option highlight",
    note: (label: string) => label + " score",
    weights: "Weights", balance: "Balanced", restore: "Restore",
    makeWinnerFor: (name: string) => "Make " + name + " #1",
    tiedRow: "Tied",
    minimumShift: (label: string) => "Minimal weight shift emphasizing " + label,
    against: (delta: number, rival: string) => delta === 0 ? "Level with " + rival :
      countText(Math.abs(delta), "en") + (Math.abs(delta) === 1 ? " point " : " points ") +
      (delta > 0 ? "ahead of " : "behind ") + rival,
    dominated: "Trails on every mix.",
    leaderBy: (name: string, points: number) =>
      name + " leads by " + countText(points, "en") + (points === 1 ? " point." : " points."),
    holdsWhile: (criterion: string, direction: "up" | "down", share: number, current: number): HeadlinePart[] => [
      { text: "Stays #1 while " },
      { text: criterion, tone: "ink" },
      { text: direction === "up" ? " stays under " : " stays over " },
      { text: shareText(share, "en"), tone: "ink" },
      { text: " (currently " + shareText(current, "en") + ")." },
    ],
    noSingleFlip: "No single weight change can flip this ranking.",
    tiedAt: (score: number): HeadlinePart[] => [
      { text: "Tied at " },
      { text: countText(score, "en"), tone: "ink" },
      { text: " — move a weight to break it." },
    ],
    tiedBetween: (first: string, second: string, score: number) =>
      first + " and " + second + " are tied at " + countText(score, "en") + ".",
    oneCriterion: (label: string) => "One criterion: ranked by " + label,
    rankSummary: (name: string, score: number) => "#1 " + name + " · " + countText(score, "en") + "/100",
    newLeader: (name: string, score: number) => "New #1: " + name + ", " + countText(score, "en") + "/100.",
    contribution: "Each criterion's share of the score",
    why: "Why #1 leads",
    whyAhead: (name: string) => name + " ahead",
    net: "Net", units: "points",
  },
} as const;
