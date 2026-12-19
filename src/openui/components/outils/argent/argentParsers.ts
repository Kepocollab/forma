/* Prop, paste & OpenUI state parsers for the 5 Argent tools. */
import { loadLastToolState } from "../cadre/outilBudgetStore";
import { clamp, parseNum } from "../cadre/outilKit";
import type {
  BillItemData,
  EnvelopeEntry,
  Lang,
  ScaleItemData,
  SubEntry,
  UnitKind,
} from "./argentLogic";

const DEFAULT_ENVELOPES_FR = ["Courses:80:46", "Sorties:40:28", "Transport:25:4"];
const DEFAULT_ENVELOPES_EN = ["Groceries:80:46", "Dining:40:28", "Transit:25:4"];
const DEFAULT_PEOPLE_FR = ["Toi", "Léa", "Sam"];
const DEFAULT_PEOPLE_EN = ["You", "Lea", "Sam"];
const DEFAULT_BILL_ITEMS_FR = [
  "Pizza margherita:13:1,0,0",
  "Linguine:16:0,1,0",
  "Burrata:11:1,0,1",
  "Vin, la bouteille:24:1,1,1",
  "Tiramisu:7:0,0,1",
];
const DEFAULT_BILL_ITEMS_EN = [
  "Margherita pizza:13:1,0,0",
  "Linguine:16:0,1,0",
  "Burrata:11:1,0,1",
  "Bottle of wine:24:1,1,1",
  "Tiramisu:7:0,0,1",
];
const DEFAULT_SUBS_FR = [
  "Salle de sport:1:29.90",
  "Streaming vidéo:4:13.49",
  "Journal en ligne:9:9.99",
  "Musique:18:11.99",
  "Stockage en ligne:22:2.99",
];
const DEFAULT_SUBS_EN = [
  "Gym membership:1:29.90",
  "Video streaming:4:13.49",
  "Daily news:9:9.99",
  "Music plan:18:11.99",
  "Cloud storage:22:2.99",
];

function cleanId(prefix: string, idx: number): string {
  return `${prefix}-${idx}`;
}

export function normalizeUnit(raw: string): UnitKind | null {
  const token = raw.trim().toLowerCase().replace(/\.$/, "");
  if (token === "g" || token === "gr") return "g";
  if (token === "kg") return "kg";
  if (token === "ml" || token === "milliliter" || token === "milliliters" || token === "millilitre" || token === "millilitres") return "ml";
  if (token === "cl") return "cl";
  if (token === "l" || token === "lt" || token === "liter" || token === "liters" || token === "litre" || token === "litres") return "L";
  if (token === "pièce" || token === "piece" || token === "pièces" || token === "pieces" || token === "unit" || token === "u") {
    return "pièce";
  }
  return null;
}

const SUMMARY_ENVELOPE_RE = /^(?:total|grand\s*total|somme|sum|sous[- ]?total|subtotal|bilan|balance|solde)\b/i;

export function parseEnvelopes(raw: readonly string[], lang: Lang): EnvelopeEntry[] {
  const source = raw.length > 0 ? raw : lang === "en" ? DEFAULT_ENVELOPES_EN : DEFAULT_ENVELOPES_FR;
  const out: EnvelopeEntry[] = [];
  source.forEach((line, idx) => {
    const parts = line.split(/[:;|]/).map((p) => p.trim());
    const name = parts[0];
    if (!name || (source.length > 1 && SUMMARY_ENVELOPE_RE.test(name))) return;
    const budget = parseNum(parts[1] ?? "");
    const safeBudget = Number.isFinite(budget) && budget > 0 ? budget : 50;
    const leftParsed = parseNum(parts[2] ?? "");
    const left = Number.isFinite(leftParsed) ? leftParsed : safeBudget;
    out.push({ id: cleanId("env", idx), name: name.slice(0, 24), budget: safeBudget, left });
  });
  return out;
}

export type EnvelopePasteAction =
  | { readonly kind: "spend"; readonly amount: number }
  | { readonly kind: "upsert"; readonly name: string; readonly budget: number; readonly left: number };

export function parseEnvelopePaste(text: string): EnvelopePasteAction | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/[:;|]/.test(trimmed)) {
    const parts = trimmed.split(/[:;|]/).map((p) => p.trim());
    const name = parts[0];
    const budget = parseNum(parts[1] ?? "");
    if (!name || !(budget > 0)) return null;
    const leftParsed = parseNum(parts[2] ?? "");
    const left = Number.isFinite(leftParsed) ? leftParsed : budget;
    return { kind: "upsert", name: name.slice(0, 24), budget, left };
  }
  const cleanNum = trimmed.replace(/[€$£\s]/g, "").replace(/^[−-]/, "");
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(cleanNum)) return null;
  const amount = parseNum(cleanNum);
  return amount > 0 ? { kind: "spend", amount } : null;
}

export function parseBillData(
  rawPeople: readonly string[],
  rawItems: readonly string[],
  lang: Lang,
): { readonly people: readonly string[]; readonly items: BillItemData[] } {
  const people = (rawPeople.length > 0 ? rawPeople : lang === "en" ? DEFAULT_PEOPLE_EN : DEFAULT_PEOPLE_FR)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 6);
  const effectivePeople = people.length > 0 ? people : (lang === "en" ? DEFAULT_PEOPLE_EN : DEFAULT_PEOPLE_FR);
  const source = rawItems.length > 0 ? rawItems : lang === "en" ? DEFAULT_BILL_ITEMS_EN : DEFAULT_BILL_ITEMS_FR;
  const items: BillItemData[] = [];
  source.forEach((line, idx) => {
    const parts = line.split(/[:;|]/).map((p) => p.trim());
    let name = parts[0] ?? "", price = parseNum((parts[1] ?? "").replace(/[€$£]/g, "")), maskRaw = parts[2] ?? "";
    if (!name || !(price > 0)) {
      const m = /^(.+?)\s+[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?$/.exec(line.trim());
      if (m) { name = m[1]?.trim() ?? ""; price = parseNum(m[2] ?? ""); maskRaw = ""; }
    }
    if (!name || !(price > 0)) return;
    let who = effectivePeople.map(() => false);
    if (maskRaw) {
      const tokens = maskRaw.split(",").map((t) => t.trim());
      if (tokens.every((t) => t === "0" || t === "1")) {
        who = effectivePeople.map((_, i) => tokens[i] === "1");
      } else {
        const lowerTokens = new Set(tokens.map((t) => t.toLowerCase()));
        who = effectivePeople.map((p) => lowerTokens.has(p.toLowerCase()) || lowerTokens.has(p[0]?.toLowerCase() ?? ""));
      }
    }
    if (!who.some(Boolean)) who = effectivePeople.map(() => true);
    const displayName = lang === "en" && /^addition$/i.test(name.trim()) ? "Bill" : name;
    items.push({ id: cleanId("item", idx), name: displayName.slice(0, 40), price, who });
  });
  return { people: effectivePeople, items };
}

export function parseBillPaste(text: string, peopleCount: number): BillItemData[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: BillItemData[] = [];
  lines.forEach((line, idx) => {
    const match = /^(.+?)(?:[:;\t]\s*|\s+)[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?$/.exec(line);
    if (!match) return;
    const name = match[1]?.trim();
    const price = parseNum(match[2] ?? "");
    if (!name || !(price > 0)) return;
    out.push({
      id: `paste-${Date.now().toString(36)}-${idx}`,
      name: name.slice(0, 40),
      price,
      who: Array.from({ length: Math.max(1, peopleCount) }, () => true),
    });
  });
  return out;
}

export function parseSubs(raw: readonly string[], lang: Lang): SubEntry[] {
  const source = raw.length > 0 ? raw : lang === "en" ? DEFAULT_SUBS_EN : DEFAULT_SUBS_FR;
  const out: SubEntry[] = [];
  source.forEach((line, idx) => {
    const parts = line.split(/[:;|]/).map((p) => p.trim());
    const name = parts[0];
    const day = parseNum(parts[1] ?? "");
    const price = parseNum(parts[2] ?? "");
    if (!name || !(price > 0)) return;
    const offFlag = parts[3]?.toLowerCase();
    const on = offFlag !== "0" && offFlag !== "off" && offFlag !== "false";
    out.push({
      id: cleanId("sub", idx),
      name: name.slice(0, 32),
      day: clamp(Number.isFinite(day) ? Math.round(day) : 1, 1, 31),
      price,
      on,
    });
  });
  return out;
}

export function parseSubPaste(text: string, defaultDay: number): SubEntry[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: SubEntry[] = [];
  lines.forEach((line, idx) => {
    if (/[:;|]/.test(line)) {
      const parts = line.split(/[:;|]/).map((p) => p.trim());
      const name = parts[0];
      if (!name) return;
      if (parts.length >= 3) {
        const day = parseNum(parts[1] ?? "");
        const price = parseNum(parts[2] ?? "");
        if (price > 0) {
          out.push({
            id: `sub-p-${Date.now().toString(36)}-${idx}`,
            name: name.slice(0, 32),
            day: clamp(Number.isFinite(day) ? Math.round(day) : defaultDay, 1, 31),
            price,
            on: true,
          });
        }
        return;
      }
      const price = parseNum(parts[1] ?? "");
      if (price > 0) {
        out.push({ id: `sub-p-${Date.now().toString(36)}-${idx}`, name: name.slice(0, 32), day: clamp(defaultDay, 1, 31), price, on: true });
      }
      return;
    }
    const match = /^(.+?)\s+[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?$/.exec(line);
    if (!match) return;
    const name = match[1]?.trim();
    const price = parseNum(match[2] ?? "");
    if (name && price > 0) {
      out.push({ id: `sub-p-${Date.now().toString(36)}-${idx}`, name: name.slice(0, 32), day: clamp(defaultDay, 1, 31), price, on: true });
    }
  });
  return out;
}

export function parseSavingsPaste(text: string): number | null {
  const clean = text.trim().replace(/[+\s€$£]/g, "");
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(clean)) return null;
  const val = parseNum(clean);
  return val > 0 ? val : null;
}

export function parseScaleItem(raw: string, fallback: ScaleItemData): ScaleItemData {
  const parts = raw.split(/[:;|]/).map((p) => p.trim());
  const name = parts[0] || fallback.name;
  const price = parseNum(parts[1] ?? "");
  const qty = parseNum(parts[2] ?? "");
  const unit = normalizeUnit(parts[3] ?? "") ?? fallback.unit;
  return {
    name: name.slice(0, 22),
    price: price > 0 ? price : fallback.price,
    qty: qty > 0 ? qty : fallback.qty,
    unit,
  };
}

export function parseScalePaste(text: string): Partial<ScaleItemData> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/[:;|]/.test(trimmed)) {
    const parts = trimmed.split(/[:;|]/).map((p) => p.trim());
    if (parts.length >= 4) {
      const price = parseNum(parts[1] ?? "");
      const qty = parseNum(parts[2] ?? "");
      const unit = normalizeUnit(parts[3] ?? "");
      if (price > 0 && qty > 0 && unit) return { name: parts[0]?.slice(0, 22) || undefined, price, qty, unit };
    }
  }
  const match = /^[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?\s*(?:pour|for|\/)?\s*(\d+(?:[.,]\d{1,3})?)\s*(kg|gr|g|ml|cl|lt|l|pièces?|pieces?|unit|u)\b/i.exec(trimmed);
  if (!match) return null;
  const price = parseNum(match[1] ?? "");
  const qty = parseNum(match[2] ?? "");
  const unit = normalizeUnit(match[3] ?? "");
  if (!(price > 0) || !(qty > 0) || !unit) return null;
  return { price, qty, unit };
}

/** Detects generic/reopen Argent prop signatures so closed tools restore last saved state cleanly. */
export function isDefaultArgentProps(toolId: string, propsSig: string): boolean {
  if (!propsSig.startsWith("{")) return false;
  try {
    const p = JSON.parse(propsSig) as Record<string, unknown>;
    if (toolId === "enveloppes") return Array.isArray(p.envelopes) && p.envelopes.length === 0;
    if (toolId === "abonnements") return Array.isArray(p.subs) && p.subs.length === 0;
    if (toolId === "addition") return (p.place === "" || p.place === "Addition" || p.place === "Bill" || p.place === "Chez Paulette") && Array.isArray(p.people) && p.people.length === 0 && Array.isArray(p.items) && p.items.length === 0 && p.tip === 0;
    if (toolId === "tirelire") return (p.goal === "Objectif" || p.goal === "Goal") && p.target === 500 && p.saved === 0 && p.weekly === 25;
    if (toolId === "kilo") return (p.itemA === "Produit A:1:1:kg" || p.itemA === "Item A:1:1:kg") && (p.itemB === "Produit B:1:1:kg" || p.itemB === "Item B:1:1:kg");
  } catch { /* ignore non-JSON signature */ }
  return false;
}

/** Resolves initial state from OpenUI `$state`, matching or reopened `loadLastToolState`, or prop fallback. */
export function resolveArgentState<T>(
  fieldValue: unknown,
  propsSig: string,
  toolId: string,
  validate: (raw: unknown) => T | null,
  fallback: () => T,
): T {
  if (typeof fieldValue === "string" && fieldValue.trim().startsWith("{")) {
    try {
      const parsed = validate(JSON.parse(fieldValue));
      if (parsed) return parsed;
    } catch { /* fall through */ }
  }
  const stored = loadLastToolState<{ readonly sig?: string; readonly data?: unknown }>(toolId);
  if (stored && stored.data !== undefined && (stored.sig === propsSig || isDefaultArgentProps(toolId, propsSig))) {
    const restored = validate(stored.data);
    if (restored) return restored;
  }
  return fallback();
}
