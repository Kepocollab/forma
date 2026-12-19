/* Pure logic for ShoppingList & WeeklyMenu (Maison terra ink). */
import { clamp, type SharedShoppingItem } from "../cadre";

export const CAT_ORDER = [
  "Fruits & légumes",
  "Frais",
  "Boulangerie",
  "Épicerie",
  "Maison",
  "Divers",
] as const;

export type ShoppingCategory = (typeof CAT_ORDER)[number];
const CAT_LABELS_EN: Record<ShoppingCategory, string> = { "Fruits & légumes": "Produce", Frais: "Fresh", Boulangerie: "Bakery", "Épicerie": "Pantry", Maison: "Home", Divers: "Other" };
export const aisleLabel = (cat: ShoppingCategory, lang: "fr" | "en" = "fr"): string => (lang === "en" ? CAT_LABELS_EN[cat] : cat);

export interface ShoppingItem {
  readonly id: string;
  readonly name: string;
  readonly q: number;
  readonly cat: ShoppingCategory;
  readonly done: boolean;
  readonly src: string;
  readonly sharedId?: string;
}

export interface ShoppingState {
  readonly items: readonly ShoppingItem[];
  readonly absorbedIds: readonly string[];
  readonly seq: number;
}

export const DEFAULT_SHOPPING_SEED: readonly (readonly [string, number])[] = [
  ["Pommes", 6],
  ["Avocats", 2],
  ["Lait demi-écrémé", 1],
  ["Yaourts nature", 4],
  ["Pâtes", 1],
  ["Café", 1],
  ["Lessive", 1],
];
const DEFAULT_SHOPPING_SEED_EN: readonly (readonly [string, number])[] = [
  ["Apples", 6], ["Avocados", 2], ["Milk", 1], ["Plain yogurt", 4], ["Pasta", 1], ["Coffee", 1], ["Laundry soap", 1],
];

const KEYWORD_MAP: Readonly<Record<Exclude<ShoppingCategory, "Divers">, readonly string[]>> = {
  "Fruits & légumes": [
    "pomme de terre", "pommes de terre", "pomme", "poire", "banane", "avocat", "tomate",
    "salade", "carotte", "oignon", "ail", "citron", "epinard", "courgette", "poivron",
    "champignon", "poireau", "basilic", "fruit", "legume", "orange", "fraise", "persil", "concombre",
    "apple", "pear", "banana", "avocado", "tomato", "lettuce", "salad", "carrot", "onion", "garlic", "lemon", "lime",
    "spinach", "zucchini", "pepper", "mushroom", "leek", "basil", "potato", "cucumber", "broccoli", "berry", "berries",
    "strawberry", "strawberries", "blueberry", "blueberries", "grape", "celery", "kale", "ginger", "parsley", "cilantro", "herb",
  ],
  Frais: [
    "lait", "yaourt", "beurre", "creme", "fromage", "comte", "parmesan", "oeuf",
    "jambon", "poulet", "viande", "poisson", "mozzarella", "saumon",
    "oat milk", "almond milk", "soy milk", "sour cream", "cottage cheese", "orange juice",
    "milk", "yogurt", "butter", "cream", "cheese", "egg", "ham", "chicken", "beef", "fish", "salmon",
    "tofu", "bacon", "turkey", "pork", "steak", "shrimp", "sausage", "juice",
  ],
  Boulangerie: ["pain", "baguette", "croissant", "brioche", "sourdough", "bread", "bun", "loaf", "bagel", "muffin", "pita", "roll"],
  "Épicerie": [
    "lait de coco", "pignon", "pate", "riz", "farine", "sucre", "huile", "cafe", "the",
    "lentille", "sel", "conserve", "sauce", "chocolat", "cereale", "curry", "tortilla", "miel", "biscuit",
    "coconut milk", "pine nut", "olive oil", "peanut butter", "sparkling water",
    "pasta", "spaghetti", "noodle", "rice", "flour", "sugar", "oil", "vinegar", "coffee", "espresso", "tea",
    "lentil", "bean", "chickpea", "salt", "chocolate", "cereal", "oat", "granola", "honey", "jam", "soup", "broth",
    "cracker", "nut", "almond", "chip", "cookie", "snack", "water", "spice",
  ],
  Maison: [
    "lessive", "eponge", "papier", "savon", "liquide vaisselle", "sac poubelle", "dentifrice",
    "toilet paper", "paper towel", "trash bag", "laundry", "detergent", "sponge", "soap", "dish", "toothpaste", "shampoo", "tissue", "foil",
  ],
};

const SORTED_KEYWORDS: readonly (readonly [string, ShoppingCategory])[] = Object.entries(KEYWORD_MAP)
  .flatMap(([cat, words]) => words.map((w) => [w, cat as ShoppingCategory] as const))
  .sort((a, b) => b[0].length - a[0].length);

export function normText(s: string): string {
  return s.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

export function catOf(name: string): ShoppingCategory {
  const s = normText(name);
  const hit = SORTED_KEYWORDS.find(([k]) => new RegExp(`(^|[^a-z])${k}`).test(s));
  return hit ? hit[1] : "Divers";
}

export function parseShoppingItem(raw: string): { q: number; name: string } {
  const cleaned = raw.trim().replace(/^[\-*•]\s+|^\[[ xX]?\]\s*/, "").trim();
  const lead = cleaned.match(/^(\d+)\s*(?:x\s+)?(.+)$/i);
  if (lead?.[1] && lead[2]) {
    const name = lead[2].trim();
    return { q: clamp(Number(lead[1]), 1, 99), name: name.charAt(0).toUpperCase() + name.slice(1) };
  }
  const trail = cleaned.match(/^(.+?)\s*[×x]\s*(\d+)$/i);
  if (trail?.[1] && trail[2]) {
    const name = trail[1].trim();
    return { q: clamp(Number(trail[2]), 1, 99), name: name.charAt(0).toUpperCase() + name.slice(1) };
  }
  return { q: 1, name: cleaned.charAt(0).toUpperCase() + cleaned.slice(1) };
}

export function parseShoppingPaste(raw: string): Array<{ q: number; name: string }> {
  return raw
    .split(/[\r\n,;]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(parseShoppingItem)
    .filter((item) => item.name.length > 0);
}

export function buildInitialShopping(rawItems: readonly string[], lang: "fr" | "en" = "fr"): ShoppingState {
  const seed = lang === "en" ? DEFAULT_SHOPPING_SEED_EN : DEFAULT_SHOPPING_SEED;
  const source = rawItems.length > 0 ? rawItems.map(parseShoppingItem) : seed.map(([name, q]) => ({ name, q }));
  let seq = 0;
  const items: ShoppingItem[] = [];
  for (const entry of source) {
    if (!entry.name) continue;
    const hitIdx = items.findIndex((i) => normText(i.name) === normText(entry.name));
    if (hitIdx >= 0) {
      const hit = items[hitIdx]!;
      items[hitIdx] = { ...hit, q: clamp(hit.q + entry.q, 1, 99) };
      continue;
    }
    seq += 1;
    items.push({ id: `c-${seq}`, name: entry.name, q: entry.q, cat: catOf(entry.name), done: false, src: "" });
  }
  return { items, absorbedIds: [], seq };
}

/** Merges unseen shared shopping entries (e.g. from WeeklyMenu) into ShoppingList state. */
export function mergeSharedIntoShopping(
  state: ShoppingState,
  shared: readonly SharedShoppingItem[],
): { next: ShoppingState; addedIds: string[] } | null {
  const absorbed = new Set(state.absorbedIds);
  const unseen = shared.filter((s) => !absorbed.has(s.id));
  if (unseen.length === 0) return null;
  let seq = state.seq;
  const nextItems = state.items.map((it) => ({ ...it }));
  const addedIds: string[] = [];
  for (const s of unseen) {
    absorbed.add(s.id);
    const parsed = parseShoppingItem(s.qty ? `${s.qty} ${s.label}` : s.label);
    const hitIdx = nextItems.findIndex((i) => !i.done && normText(i.name) === normText(parsed.name));
    if (hitIdx >= 0) {
      const hit = nextItems[hitIdx]!;
      nextItems[hitIdx] = {
        ...hit,
        q: clamp(hit.q + parsed.q, 1, 99),
        src: hit.src || s.source || "menu",
        sharedId: hit.sharedId ?? s.id,
      };
    } else {
      seq += 1;
      const id = `c-${seq}`;
      nextItems.push({
        id,
        name: parsed.name,
        q: parsed.q,
        cat: catOf(parsed.name),
        done: Boolean(s.checked),
        src: s.source || "menu",
        sharedId: s.id,
      });
      addedIds.push(id);
    }
  }
  return { next: { items: nextItems, absorbedIds: Array.from(absorbed), seq }, addedIds };
}

/* ── WeeklyMenu ── */
export const DISHES = {
  pesto: ["Pâtes au pesto", ["Pâtes", "Basilic", "Parmesan", "Pignons"]],
  omelette: ["Omelette, salade", ["Œufs", "Salade", "Tomates"]],
  soupe: ["Soupe de légumes", ["Carottes", "Poireaux", "Pommes de terre"]],
  curry: ["Curry de lentilles", ["Lentilles corail", "Lait de coco", "Curry", "Oignon"]],
  poulet: ["Poulet rôti", ["Poulet", "Pommes de terre", "Citron"]],
  gratin: ["Gratin de courgettes", ["Courgettes", "Crème", "Comté"]],
  tacos: ["Tacos maison", ["Tortillas", "Viande hachée", "Tomates", "Salade"]],
  restes: ["Restes", []],
} as const satisfies Record<string, readonly [string, readonly string[]]>;

export const DISHES_EN: Readonly<Record<DishKey, readonly [string, readonly string[]]>> = {
  pesto: ["Pesto pasta", ["Pasta", "Basil", "Parmesan", "Pine nuts"]],
  omelette: ["Omelet & salad", ["Eggs", "Salad", "Tomatoes"]],
  soupe: ["Vegetable soup", ["Carrots", "Leeks", "Potatoes"]],
  curry: ["Lentil curry", ["Red lentils", "Coconut milk", "Curry", "Onion"]],
  poulet: ["Roast chicken", ["Chicken", "Potatoes", "Lemon"]],
  gratin: ["Zucchini gratin", ["Zucchini", "Cream", "Cheese"]],
  tacos: ["Homemade tacos", ["Tortillas", "Ground beef", "Tomatoes", "Salad"]],
  restes: ["Leftovers", []],
};

export type DishKey = keyof typeof DISHES;
export type MenuCellEntry = DishKey | (string & {}) | null;
export type MenuGrid = [MenuCellEntry, MenuCellEntry][];

export function isDishKey(val: string | null | undefined): val is DishKey {
  return Boolean(val && Object.prototype.hasOwnProperty.call(DISHES, val));
}

export function matchDishKey(raw: string): DishKey | null {
  const n = normText(raw);
  if (!n) return null;
  for (const [key, [label]] of Object.entries(DISHES)) {
    const enLabel = DISHES_EN[key as DishKey][0];
    if (normText(key) === n || normText(label) === n || normText(enLabel) === n) return key as DishKey;
  }
  for (const [key, [label]] of Object.entries(DISHES)) {
    const enLabel = DISHES_EN[key as DishKey][0];
    if (normText(label).includes(n) || n.includes(normText(label)) || normText(enLabel).includes(n) || n.includes(normText(enLabel))) return key as DishKey;
  }
  return null;
}

export function dishLabelOf(val: MenuCellEntry, lang: "fr" | "en" = "fr"): string {
  if (!val) return "";
  return isDishKey(val) ? (lang === "en" ? DISHES_EN[val][0] : DISHES[val][0]) : val;
}

export function ingredientsOf(cells: readonly (readonly (string | null)[])[], fromDay: number, lang: "fr" | "en" = "fr"): string[] {
  const out: string[] = [];
  cells.forEach((row, day) => {
    if (day < fromDay) return;
    row.forEach((val) => {
      if (!val || !isDishKey(val)) return;
      (lang === "en" ? DISHES_EN[val][1] : DISHES[val][1]).forEach((ing) => { if (!out.includes(ing)) out.push(ing); });
    });
  });
  return out;
}

export function defaultMenu(todayIndex: number): MenuGrid {
  const grid: MenuGrid = Array.from({ length: 7 }, () => [null, null]);
  const set = (d: number, m: 0 | 1, k: DishKey) => {
    const row = grid[d];
    if (d >= 0 && d < 7 && row) row[m] = k;
  };
  set(todayIndex - 1, 1, "gratin");
  set(todayIndex, 1, "curry");
  set(todayIndex + 1, 0, "restes");
  set(todayIndex + 1, 1, "pesto");
  set(todayIndex + 2, 1, "omelette");
  set(todayIndex + 3, 1, "tacos");
  set(todayIndex + 4, 0, "poulet");
  set(todayIndex + 5, 1, "soupe");
  return grid;
}

const DAY_PREFIXES = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"] as const;
const DAY_PREFIXES_EN = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export function parseMenuMeals(meals: readonly string[], todayIndex: number): MenuGrid {
  const grid: MenuGrid = Array.from({ length: 7 }, () => [null, null]);
  let cursor = clamp(todayIndex, 0, 6) * 2;
  for (const raw of meals) {
    const txt = raw.trim();
    if (!txt) continue;
    const colon = txt.match(/^([^:]+):\s*(.+)$/);
    if (colon?.[1] && colon[2]) {
      const head = normText(colon[1]);
      const dishRaw = colon[2].trim();
      const val: MenuCellEntry = matchDishKey(dishRaw) ?? dishRaw;
      const numPair = head.match(/^(\d)\s*[,/-]\s*([01])$/);
      if (numPair?.[1] && numPair[2]) {
        const row = grid[Number(numPair[1])];
        if (row) row[Number(numPair[2]) as 0 | 1] = val;
        continue;
      }
      const dIdx = DAY_PREFIXES.findIndex((p, i) => head.startsWith(p) || head.startsWith(DAY_PREFIXES_EN[i]!));
      if (dIdx >= 0) {
        const row = grid[dIdx];
        if (row) row[/\b(soir|diner|dinner|evening)\b/.test(head) ? 1 : 0] = val;
        continue;
      }
    }
    const row = grid[Math.floor(cursor / 2) % 7];
    if (row) row[(cursor % 2) as 0 | 1] = matchDishKey(txt) ?? txt;
    cursor += 1;
  }
  return grid;
}
