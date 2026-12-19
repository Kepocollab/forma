/* Pure logic for RecipeCard, ChoreWheel & LoanTags (Maison terra ink). */
import { clamp, num } from "../cadre";

/* ── RecipeCard ── */
export type RecipeQtyKind = "g" | "cl" | "int" | "half" | "const";

export interface RecipeIngredient {
  readonly baseQty: number;
  readonly unit: string;
  readonly name: string;
  readonly kind: RecipeQtyKind;
}

export const DEFAULT_RECIPE_INGREDIENTS: readonly RecipeIngredient[] = [
  { baseQty: 250, unit: "g", name: "farine", kind: "g" },
  { baseQty: 4, unit: "", name: "œufs", kind: "int" },
  { baseQty: 50, unit: "cl", name: "lait", kind: "cl" },
  { baseQty: 30, unit: "g", name: "beurre fondu", kind: "g" },
  { baseQty: 1, unit: "c. à s.", name: "sucre", kind: "half" },
  { baseQty: 1, unit: "pincée", name: "de sel", kind: "const" },
];

export const DEFAULT_RECIPE_INGREDIENTS_EN: readonly RecipeIngredient[] = [
  { baseQty: 250, unit: "g", name: "flour", kind: "g" },
  { baseQty: 4, unit: "", name: "eggs", kind: "int" },
  { baseQty: 50, unit: "cl", name: "milk", kind: "cl" },
  { baseQty: 30, unit: "g", name: "melted butter", kind: "g" },
  { baseQty: 1, unit: "tbsp", name: "sugar", kind: "half" },
  { baseQty: 1, unit: "pinch", name: "salt", kind: "const" },
];

export const DEFAULT_RECIPE_STEPS_EN: readonly string[] = [
  "Whisk flour, salt, and sugar together.",
  "Add eggs, then stream in the milk gradually.",
  "Let the batter rest.",
  "Cook 1 min per side.",
];

export const DEFAULT_RECIPE_STEPS: readonly string[] = [
  "Mélanger farine, sel et sucre.",
  "Ajouter les œufs, puis le lait petit à petit.",
  "Laisser reposer la pâte.",
  "Cuire 1 min de chaque côté.",
];

export function scaleRecipeQty(ing: RecipeIngredient, servings: number, baseServings = 4): number {
  const v = (ing.baseQty * servings) / Math.max(1, baseServings);
  if (ing.kind === "g") return v < 20 ? Math.round(v) : Math.round(v / 5) * 5;
  if (ing.kind === "cl") return v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  if (ing.kind === "int") return Math.max(1, Math.round(v));
  if (ing.kind === "half") return Math.max(0.5, Math.round(v * 2) / 2);
  return ing.baseQty;
}

export function fmtRecipeQty(v: number): string {
  const w = Math.floor(v);
  if (v - w > 0.25 && v - w < 0.75) return `${w || ""}${w ? " " : ""}½`;
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? num(rounded, 0) : num(rounded, 1).replace(/0+$/, "").replace(/,$/, "");
}

const INVALID_PASTE_RE = /(?:###|<<<|>>>|NOT_A_VALID|https?:\/\/|www\.|<\/?[a-z])/i;
const HAS_TWO_LETTERS_RE = /\p{L}{2,}/u;

export function isCleanOutilPaste(raw: string): boolean {
  const t = raw.trim();
  if (!t || t.length > 64) return false;
  if (INVALID_PASTE_RE.test(t) || /[{}[\]]/.test(t)) return false;
  return HAS_TWO_LETTERS_RE.test(t);
}

export function parseRecipeIngredient(raw: string): RecipeIngredient | null {
  const cleaned = raw.trim().replace(/^[\-*•]\s+/, "").trim();
  if (!isCleanOutilPaste(cleaned)) return null;
  const spoon = cleaned.match(/^(\d+(?:[.,]\d+)?)\s*(c\.\s*à\s*[sc]\.|tbsp|tsp)\s+(.+)$/i);
  if (spoon?.[1] && spoon[2] && spoon[3] && HAS_TWO_LETTERS_RE.test(spoon[3])) {
    return { baseQty: parseFloat(spoon[1].replace(",", ".")) || 1, unit: spoon[2].trim(), name: spoon[3].trim(), kind: "half" };
  }
  const pinch = cleaned.match(/^(\d+)?\s*(pinc[ée]e|pinch)\s+(.+)$/i);
  if (pinch?.[2] && pinch[3] && HAS_TWO_LETTERS_RE.test(pinch[3])) {
    return { baseQty: Number(pinch[1] || 1), unit: pinch[2], name: pinch[3].trim(), kind: "const" };
  }
  const sized = cleaned.match(/^(\d+(?:[.,]\d+)?)\s*(g|kg|cl|ml|l)\s+(.+)$/i);
  if (sized?.[1] && sized[2] && sized[3] && HAS_TWO_LETTERS_RE.test(sized[3])) {
    const unit = sized[2].toLowerCase();
    const kind: RecipeQtyKind = unit === "g" ? "g" : unit === "cl" || unit === "ml" ? "cl" : "half";
    return { baseQty: parseFloat(sized[1].replace(",", ".")) || 1, unit, name: sized[3].trim(), kind };
  }
  const count = cleaned.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
  if (count?.[1] && count[2] && HAS_TWO_LETTERS_RE.test(count[2])) {
    const qty = parseFloat(count[1].replace(",", ".")) || 1;
    return { baseQty: qty, unit: "", name: count[2].trim(), kind: Number.isInteger(qty) ? "int" : "half" };
  }
  if (/^\d/.test(cleaned)) return null;
  return { baseQty: 1, unit: "", name: cleaned, kind: "const" };
}

export function parseRecipePaste(txt: string): RecipeIngredient[] {
  const trimmed = txt.trim();
  if (!trimmed || INVALID_PASTE_RE.test(trimmed) || /[{}[\]]/.test(trimmed)) return [];
  const parts = trimmed.split(/[\r\n;]+|,(?!\d)/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 8) return [];
  const parsed = parts.map(parseRecipeIngredient);
  if (parsed.some((x) => x === null)) return [];
  return parsed.filter((x): x is RecipeIngredient => x !== null);
}

export function extractStepTimerMinutes(stepText: string, index: number, isDefaultSteps: boolean): number | null {
  if (isDefaultSteps) return index === 2 ? 30 : null;
  const m = stepText.match(/\b(\d+)\s*min(?:utes?)?\b/i);
  return m?.[1] ? clamp(Number(m[1]), 2, 180) : null;
}

/* ── ChoreWheel ── */
export const DEFAULT_PEOPLE: readonly string[] = ["Toi", "Léa", "Sam", "Noé"];
export const DEFAULT_CHORES: readonly string[] = ["Vaisselle", "Linge", "Poubelles", "Ménage"];
export const DEFAULT_PEOPLE_EN: readonly string[] = ["You", "Lea", "Sam", "Noah"];
export const DEFAULT_CHORES_EN: readonly string[] = ["Dishes", "Laundry", "Trash", "Cleaning"];

export function assignChores(
  steps: number,
  people: readonly string[] = DEFAULT_PEOPLE,
  chores: readonly string[] = DEFAULT_CHORES,
): Array<readonly [string, string]> {
  const count = Math.min(people.length, chores.length);
  if (count <= 0) return [];
  return people.slice(0, count).map((person, i) => [person, chores[(((i + steps) % count) + count) % count] ?? ""] as const);
}

export function wheelArcPath(centerDeg: number, radius: number, reverse: boolean, halfSpan = 38): string {
  const span = clamp(halfSpan, 12, 44);
  const a0 = ((centerDeg - span) * Math.PI) / 180;
  const a1 = ((centerDeg + span) * Math.PI) / 180;
  const pt = (a: number) => `${(110 + Math.sin(a) * radius).toFixed(1)} ${(110 - Math.cos(a) * radius).toFixed(1)}`;
  return reverse ? `M${pt(a1)}A${radius} ${radius} 0 0 0 ${pt(a0)}` : `M${pt(a0)}A${radius} ${radius} 0 0 1 ${pt(a1)}`;
}

export function clampWheelLabel(label: string, maxChars: number): string {
  const clean = label.trim();
  const limit = Math.max(2, Math.floor(maxChars));
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

export function wheelSectorPath(centerDeg: number, halfSpan = 45): string {
  const a0 = ((centerDeg - halfSpan) * Math.PI) / 180;
  const a1 = ((centerDeg + halfSpan) * Math.PI) / 180;
  const pt = (a: number, r: number) => `${(110 + Math.sin(a) * r).toFixed(1)} ${(110 - Math.cos(a) * r).toFixed(1)}`;
  return `M${pt(a0, 70)}L${pt(a0, 104)}A104 104 0 0 1 ${pt(a1, 104)}L${pt(a1, 70)}A70 70 0 0 0 ${pt(a0, 70)}Z`;
}

export function wheelSpokesPath(count: number, stepDeg: number, r0: number, r1: number, phaseDeg: number): string {
  return Array.from({ length: count }, (_, i) => {
    const rad = (((i + phaseDeg) * stepDeg) * Math.PI) / 180;
    return `M${(110 + Math.sin(rad) * r0).toFixed(1)} ${(110 - Math.cos(rad) * r0).toFixed(1)}L${(110 + Math.sin(rad) * r1).toFixed(1)} ${(110 - Math.cos(rad) * r1).toFixed(1)}`;
  }).join("");
}

/* ── LoanTags ── */
export const OVERDUE_DAYS = 21;
export const cordY = (t: number): number => 18 + 80 * t * (1 - t);

export interface LoanEntry {
  readonly id: string;
  readonly item: string;
  readonly person: string;
  readonly days: number;
  readonly dir: "out" | "in";
}

export const DEFAULT_LOANS: readonly Omit<LoanEntry, "id">[] = [
  { item: "Perceuse", person: "Sam", days: 23, dir: "out" },
  { item: "Le Comte de Monte-Cristo", person: "Léa", days: 9, dir: "out" },
  { item: "Tente 2 places", person: "Noé", days: 4, dir: "in" },
  { item: "Câble HDMI", person: "Inès", days: 41, dir: "out" },
];
export const DEFAULT_LOANS_EN: readonly Omit<LoanEntry, "id">[] = [
  { item: "Cordless drill", person: "Sam", days: 23, dir: "out" },
  { item: "Paperback novel", person: "Lea", days: 9, dir: "out" },
  { item: "2-person tent", person: "Noah", days: 4, dir: "in" },
  { item: "HDMI cable", person: "Maya", days: 41, dir: "out" },
];

export function parseLoanEntry(raw: string): Omit<LoanEntry, "id"> | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64 || INVALID_PASTE_RE.test(trimmed) || /[{}[\]]/.test(trimmed)) return null;
  const parts = trimmed.split(/\s*:\s*/);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    const item = parts[0].trim();
    const person = parts[1].trim();
    if (!HAS_TWO_LETTERS_RE.test(item) || !/\p{L}/u.test(person)) return null;
    const days = parts[2] && Number.isFinite(Number(parts[2])) ? clamp(Math.round(Number(parts[2])), 0, 999) : 0;
    const dir: "out" | "in" = parts[3]?.toLowerCase() === "in" ? "in" : "out";
    return { item, person, days, dir };
  }
  const arrow = trimmed.match(/^(.+?)\s*(→|->|←|<-)\s*(.+?)(?:\s*\((\d+)\s*j\))?$/);
  if (arrow?.[1] && arrow[2] && arrow[3]) {
    const item = arrow[1].trim();
    const person = arrow[3].trim();
    if (!HAS_TWO_LETTERS_RE.test(item) || !/\p{L}/u.test(person)) return null;
    const dir: "out" | "in" = arrow[2] === "←" || arrow[2] === "<-" ? "in" : "out";
    return { item, person, days: arrow[4] ? clamp(Number(arrow[4]), 0, 999) : 0, dir };
  }
  return null;
}

export function formatLoanReminder(loan: LoanEntry, lang: "fr" | "en"): string {
  if (loan.dir === "in") {
    return lang === "en" ? `Return to ${loan.person}: ${loan.item} (${loan.days} d)` : `À rendre à ${loan.person} : ${loan.item} (${loan.days} j)`;
  }
  return lang === "en"
    ? `Hey ${loan.person}, do you still have my ${loan.item}? No rush, just checking in.`
    : `Salut ${loan.person}, tu as toujours « ${loan.item} » ? Pas d’urgence, c’est juste pour savoir.`;
}

export function computeLoanTagWidth(total: number, tagsWidth: number): number {
  const count = Math.max(1, total);
  if (tagsWidth < 430) return 96;
  const slot = (tagsWidth - 8) / count;
  return count <= 4 ? clamp(Math.floor(slot - 10), 96, 108) : clamp(Math.floor(slot - 6), 72, 96);
}

export function computeLoanTagTransform(index: number, total: number, tagsWidth: number): string {
  const count = Math.max(1, total);
  const tagW = computeLoanTagWidth(count, tagsWidth);
  const t = count === 1 ? 0.5 : (index + 0.5) / count;
  const y = cordY(t);
  const slope = 80 * (1 - 2 * t);
  const x = clamp(t * tagsWidth - tagW / 2, 4, Math.max(4, tagsWidth - tagW - 4));
  return `translate(${x.toFixed(1)}px,${(y - 2).toFixed(1)}px) rotate(${(-slope * 0.05).toFixed(2)}deg)`;
}
