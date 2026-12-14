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
const fixedFormat: Record<MatrixLanguage, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  fr: new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
};
const signedFormat: Record<MatrixLanguage, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
  fr: new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
};

/** Displayed normalized share, e.g. 36 → "36%" / "36 %" with a narrow no-break space. */
export const shareText = (value: number, lang: MatrixLanguage): string =>
  tighten(percentFormat[lang].format(Math.max(0, Math.min(100, value)) / 100));
export const countText = (value: number, lang: MatrixLanguage): string => tighten(integerFormat[lang].format(value));
export const fixedText = (value: number, lang: MatrixLanguage): string => tighten(fixedFormat[lang].format(value));
/** Signed one-decimal lead, e.g. +4.1 / −0.6. */
export const signedText = (value: number, lang: MatrixLanguage): string =>
  tighten(signedFormat[lang].format(Object.is(value, -0) ? 0 : value));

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
    sole: "Seul critère", selected: "Choisi", leader: "En tête", personal: "Ajout", unranked: "Non notée",
    weight: (label: string) => "Poids de " + label,
    share: (value: number) => shareText(value, "fr"),
    score: (value: number) => countText(value, "fr") + " sur 100",
    tip: (name: string, direction: "up" | "down", share: number) =>
      name + " passe devant " + (direction === "up" ? "au-dessus de " : "en dessous de ") + shareText(share, "fr"),
    remove: (name: string) => "Retirer " + name,
    addForm: "Ajouter une option", name: "Nom de l’option", context: "Détail de l’option", highlight: "Point fort de l’option",
    note: (label: string) => "Note pour " + label,
    unscored: "Option non notée", noOptions: "Ajoute une option pour comparer.",
    weights: "Priorités", balance: "Équilibrer", makeWinner: "Passer en tête", restore: "Rétablir",
    minimumShift: (label: string) => "Ajuste le moins possible les poids en favorisant " + label,
    against: (delta: number, rival: string) => delta === 0 ? "À égalité avec " + rival :
      countText(Math.abs(delta), "fr") + (Math.abs(delta) === 1 ? " point" : " points") +
      (delta > 0 ? " de plus que " : " de moins que ") + rival,
    dominated: "Ne peut pas passer en tête en changeant les poids.",
    leaderBy: (name: string, points: number) =>
      name + " mène avec " + countText(points, "fr") + (points === 1 ? " point" : " points") + " d’avance.",
    holdsWhile: (criterion: string, direction: "up" | "down", share: number, current: number) =>
      "Il tient tant que " + criterion + " reste " + (direction === "up" ? "sous " : "au-dessus de ") +
      shareText(share, "fr") + " (aujourd’hui " + shareText(current, "fr") + ").",
    noSingleFlip: "Aucun changement de poids isolé ne peut renverser ce classement.",
    tiedAt: (score: number) => "Égalité à " + countText(score, "fr") + " — déplacez un poids pour départager.",
    oneCriterion: (label: string) => "Un seul critère : classement par " + label,
    rankSummary: (name: string, score: number) => "#1 " + name + " · " + countText(score, "fr") + "/100",
    newLeader: (name: string, score: number) => "Nouveau n°1 : " + name + ", " + countText(score, "fr") + "/100.",
    contribution: "Contribution de chaque critère au score",
    contributionRow: (name: string, score: number, parts: string) =>
      name + ", " + countText(score, "fr") + " sur 100 : " + parts,
    part: (label: string, value: number) => label + " " + fixedText(value, "fr"),
    why: "Pourquoi le n°1 mène",
    whyAhead: (name: string) => name + " devant",
    net: "Écart net", units: "points",
    moreOptions: (count: number) => "+" + countText(count, "fr") + " autres",
  },
  en: {
    sole: "Only criterion", selected: "Selected", leader: "Leader", personal: "Custom", unranked: "Needs scores",
    weight: (label: string) => label + " weight",
    share: (value: number) => shareText(value, "en"),
    score: (value: number) => countText(value, "en") + " out of 100",
    tip: (name: string, direction: "up" | "down", share: number) =>
      name + " leads " + (direction === "up" ? "above " : "below ") + shareText(share, "en"),
    remove: (name: string) => "Remove " + name,
    addForm: "Add a decision option", name: "Option name", context: "Option price or meta", highlight: "Option highlight",
    note: (label: string) => label + " score",
    unscored: "Missing scores: not ranked.", noOptions: "Add another option to compare live.",
    weights: "Weights", balance: "Balanced", makeWinner: "Make #1", restore: "Restore",
    minimumShift: (label: string) => "Minimal weight shift emphasizing " + label,
    against: (delta: number, rival: string) => delta === 0 ? "Level with " + rival :
      countText(Math.abs(delta), "en") + (Math.abs(delta) === 1 ? " point " : " points ") +
      (delta > 0 ? "ahead of " : "behind ") + rival,
    dominated: "Trails on every mix.",
    leaderBy: (name: string, points: number) =>
      name + " leads by " + countText(points, "en") + (points === 1 ? " point." : " points."),
    holdsWhile: (criterion: string, direction: "up" | "down", share: number, current: number) =>
      "It holds while " + criterion + " stays " + (direction === "up" ? "under " : "over ") +
      shareText(share, "en") + " (now " + shareText(current, "en") + ").",
    noSingleFlip: "No single weight change can flip this ranking.",
    tiedAt: (score: number) => "Tied at " + countText(score, "en") + " — move a weight to break it.",
    oneCriterion: (label: string) => "One criterion: ranked by " + label,
    rankSummary: (name: string, score: number) => "#1 " + name + " · " + countText(score, "en") + "/100",
    newLeader: (name: string, score: number) => "New #1: " + name + ", " + countText(score, "en") + "/100.",
    contribution: "Each criterion's share of the score",
    contributionRow: (name: string, score: number, parts: string) =>
      name + ", " + countText(score, "en") + " out of 100: " + parts,
    part: (label: string, value: number) => label + " " + fixedText(value, "en"),
    why: "Why #1 leads",
    whyAhead: (name: string) => name + " ahead",
    net: "Net", units: "points",
    moreOptions: (count: number) => "+" + countText(count, "en") + " more",
  },
} as const;
