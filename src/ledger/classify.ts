import type { ContextLang } from "@/context/types";
import { computeFingerprint } from "@/context/sources/limits";

export function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function merchantKeyForLabel(label: string) {
  const vendor = fold(label).replace(/^(?:remboursement|refund|carte|cb|payment|paiement|card) /, "").trim();
  return vendor ? computeFingerprint(vendor) : "";
}

/** Reattaching another file must not display an unrelated merchant at the old row index. */
export function displayLabel(text: string | undefined, merchant: string) {
  return merchant && text && merchantKeyForLabel(text) === merchant ? text : undefined;
}

const categoryNames = {
  groceries: ["Courses", "Groceries"],
  dining: ["Restaurants", "Dining"],
  transport: ["Transports", "Transport"],
  housing: ["Logement", "Housing"],
  bills: ["Factures", "Bills"],
  subscriptions: ["Abonnements", "Subscriptions"],
  health: ["Santé", "Health"],
  leisure: ["Loisirs", "Leisure"],
  shopping: ["Achats", "Shopping"],
  other: ["Autres", "Other"],
  transfer: ["Hors budget", "Exclude"],
} as const;

export type Category = keyof typeof categoryNames;
export const categories = Object.keys(categoryNames) as Category[];
export function categoryName(category: Category, lang: ContextLang) {
  return categoryNames[category][lang === "fr" ? 0 : 1];
}

// Keep source categories ahead of guesses. Anything unrecognized stays editable.
const rules: [Category, RegExp][] = [
  ["groceries", /\b(courses|alimentation|epicerie|supermarche|grocer(y|ies)|supermarket|boulangerie|carrefour|lidl|monoprix|tesco|aldi)\b/],
  ["dining", /\b(restaurant[s]?|restauration|meals|takeaway|dining|cafe|deliveroo|uber eats)\b/],
  ["transport", /\b(transport[s]?|train|metro|sncf|taxi|uber|ratp|tfl|bus|fuel|essence|carburant|parking|peage)\b/],
  ["housing", /\b(loyer|rent|logement|housing|mortgage)\b/],
  ["subscriptions", /\b(abonnement[s]?|subscription[s]?|streaming|netflix|spotify|deezer)\b/],
  ["bills", /\b(facture[s]?|assurance|electricite|electricity|mobile|internet|edf|utilities|bills?|insurance|phone|telecom)\b/],
  ["health", /\b(sante|health|pharmacie|pharmacy|medical|doctor|medecin)\b/],
  ["leisure", /\b(cinema|concert|loisirs?|entertainment|leisure|sport|voyage|travel|gym)\b/],
  ["shopping", /\b(shopping|clothing|achats?|vetements?)\b/],
];

export function classify(category: string, label: string): Category {
  for (const value of [category, label]) {
    const key = fold(value);
    const match = rules.find(([, pattern]) => pattern.test(key));
    if (match) return match[0];
    if (/^(autres?|other|miscellaneous)$/.test(key)) return "other";
  }
  return "other";
}
