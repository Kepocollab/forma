/* Extended prompt & file argument extractors for Argent, Maison, and Vivant Outils. */
import type { OutilCustomArgs, OutilLang } from "./outilsCatalog";

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const parseNum = (raw: string): number => Number.parseFloat(raw.replace(/,/g, ".").replace(/\s+/g, ""));
const parseUsNum = (raw: string): number => {
  const s = raw.replace(/\s+/g, "");
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) return Number.parseFloat(s.replace(/,/g, ""));
  return Number.parseFloat(s.replace(",", "."));
};
const parseLines = (raw?: string): string[] =>
  (raw ?? "").split(/\r?\n/).map((l) => l.replace(/^[\-*•\s]+|^\[[ xX]?\]\s*/, "").trim()).filter(Boolean);

const splitList = (raw: string): string[] =>
  raw.split(/[,;\n]+|\s+\b(?:and|et)\b\s+|&/i)
    .map((s) => s.replace(/[.!?]+$/, "").trim())
    .filter((s) => s.length >= 2);

const SUB_LEAD_RE = /^(?:(?:track|open|manage|my|monthly|weekly|subscriptions?|abonnements?|add|ajoute(?:r)?|with|avec|for|pour)\s+)+/i;
const SUB_PRICE_RE = /(?:[$€£]\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp|pounds?))/i;
const SUB_DAY_RE = /\b(?:day|le|on|jour)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th|er)\b/i;

export function extractSubArgs(prompt: string, fileContext?: string): OutilCustomArgs {
  if (fileContext) {
    const subs = parseLines(fileContext).map((l) => {
      const sep = l.includes(";") ? ";" : ",";
      const parts = l.split(sep).map((p) => p.trim());
      if (parts.length >= 3 && /\d/.test(parts[2] ?? "")) return `${parts[0]}:${parts[1]}:${parts[2]!.replace(",", ".")}`;
      return "";
    }).filter(Boolean);
    if (subs.length) return { subs };
  }
  const body = /:\s*(.+)$/.exec(prompt)?.[1] ?? prompt;
  const subs: string[] = [];
  for (const chunk of splitList(body)) {
    const cleaned = chunk.replace(SUB_LEAD_RE, "").trim();
    const pm = SUB_PRICE_RE.exec(cleaned);
    if (!pm) continue;
    const price = parseNum(pm[1] ?? pm[2] ?? "");
    if (!Number.isFinite(price) || price <= 0) continue;
    const dm = SUB_DAY_RE.exec(cleaned);
    const rawDay = dm ? Number(dm[1] ?? dm[2]) : 1;
    const day = Number.isFinite(rawDay) && rawDay >= 1 && rawDay <= 31 ? Math.round(rawDay) : 1;
    const name = cleaned
      .replace(SUB_PRICE_RE, " ")
      .replace(SUB_DAY_RE, " ")
      .replace(/\b(?:per|par|\/)\s*(?:month|mo|mois)\b/gi, " ")
      .replace(/^[\s:\-–]+|[\s:\-–]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length >= 2) subs.push(`${cap(name.slice(0, 28))}:${day}:${price.toFixed(2)}`);
  }
  return subs.length ? { subs: subs.slice(0, 10) } : {};
}

const SAVED_RE = /(?:[$€£]\s*(\d[\d,]*(?:[.,]\d+)?)|(\d[\d,]*(?:[.,]\d+)?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp))\s*(?:already\s+)?(?:saved|[eé]pargn[eé]s?|de\s+c[oô]t[eé])|(?:saved|[eé]pargn[eé]s?)\s*[:=]?\s*[$€£]?\s*(\d[\d,]*(?:[.,]\d+)?)/i;
const WEEKLY_RE = /(?:[$€£]\s*(\d[\d,]*(?:[.,]\d+)?)|(\d[\d,]*(?:[.,]\d+)?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp))\s*(?:\/|per\s+|par\s+|a\s+)(?:week|wk|semaine)/i;
const ANY_MONEY_RE = /[$€£]\s*(\d[\d,]*(?:[.,]\d+)?)|(\d[\d,]*(?:[.,]\d+)?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp)/i;

export function extractSavingsArgs(prompt: string): OutilCustomArgs {
  let rest = prompt;
  const sm = SAVED_RE.exec(rest);
  const saved = sm ? parseUsNum(sm[1] ?? sm[2] ?? sm[3] ?? "") : undefined;
  if (sm) rest = rest.replace(sm[0], " ");
  const wm = WEEKLY_RE.exec(rest);
  const weekly = wm ? parseUsNum(wm[1] ?? wm[2] ?? "") : undefined;
  if (wm) rest = rest.replace(wm[0], " ");
  const tm = ANY_MONEY_RE.exec(rest);
  const target = tm ? parseUsNum(tm[1] ?? tm[2] ?? "") : undefined;

  const afterMoneyGoal = /\b(?:for|pour)\s+(?:a|an|my|the|un|une|mon|ma|le|la)?\s*(?:[$€£]\s*\d[\d,]*(?:[.,]\d+)?|\d[\d,]*(?:[.,]\d+)?\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp))\s+([a-zà-ÿ][a-zà-ÿ' -]{1,28}?)(?=\s*[,;.]|$|\s+(?:with|avec|already|\d|[$€£]))/i.exec(rest)?.[1];
  const plainGoal = /\b(?:for|pour)\s+(?:a|an|my|the|un|une|mon|ma|le|la)?\s*([a-zà-ÿ][a-zà-ÿ' -]{2,28}?)(?=\s*[,;.]|$|\s+(?:with|avec|already|\d|[$€£]))/i.exec(rest)?.[1];
  const rawGoal = (afterMoneyGoal ?? plainGoal)?.trim();
  const goal = rawGoal && !/^(?:savings?|jar|goal|tirelire|objectif|week|semaine)$/i.test(rawGoal) ? cap(rawGoal) : undefined;
  return {
    ...(goal ? { goal } : {}),
    ...(target !== undefined && Number.isFinite(target) && target >= 10 ? { target } : {}),
    ...(saved !== undefined && Number.isFinite(saved) && saved >= 0 ? { saved } : {}),
    ...(weekly !== undefined && Number.isFinite(weekly) && weekly >= 5 ? { weekly } : {}),
  };
}

function normScaleUnit(raw: string): string {
  const u = raw.trim().toLowerCase().replace(/\.$/, "");
  if (u === "gr" || u === "g") return "g";
  if (u === "kg") return "kg";
  if (u === "ml") return "ml";
  if (u === "cl") return "cl";
  if (u === "l" || u.startsWith("lit")) return "L";
  if (u === "oz" || u.startsWith("ounce")) return "oz";
  if (u === "lb" || u === "lbs") return "lb";
  return "pièce";
}

function parseScaleSide(raw: string, prefix: string): string | null {
  const pm = SUB_PRICE_RE.exec(raw);
  const qm = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|cl|liters?|litres?|l|ounces?|oz|lbs?|pi[eè]ces?|units?)\b/i.exec(raw);
  if (!pm || !qm) return null;
  const price = parseNum(pm[1] ?? pm[2] ?? "");
  const qty = parseNum(qm[1] ?? "");
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) return null;
  const unit = normScaleUnit(qm[2]!);
  const qtyLabel = `${Number.isInteger(qty) ? qty : qty}${unit === "oz" || unit === "lb" ? ` ${unit}` : unit}`;
  const label = prefix ? `${prefix} ${qtyLabel}` : qtyLabel;
  return `${label}:${price.toFixed(2)}:${qty}:${unit}`;
}

export function extractUnitScaleArgs(prompt: string): OutilCustomArgs {
  const body = /(?:unit\s+price|prix\s+au\s+(?:kilo|litre))[^:\n]*:\s*(.+)$/i.exec(prompt)?.[1] ?? prompt;
  const parts = body.split(/\s+(?:vs\.?|versus|contre)\s+/i);
  if (parts.length < 2) return {};
  const left = parts[0]!.trim();
  const right = parts[1]!.trim();
  const firstNumIdx = left.search(/[$€£]|\d/);
  const rawPrefix = firstNumIdx > 1 ? left.slice(0, firstNumIdx).replace(/^(?:compare|comparer?)\s+(?:unit\s+price\s*:?\s*)?/i, "").replace(/[:\-–,\s]+$/, "").trim() : "";
  const prefix = rawPrefix.length >= 2 && rawPrefix.length <= 24 ? cap(rawPrefix) : "";
  const itemA = parseScaleSide(left, prefix);
  const itemB = parseScaleSide(right, prefix);
  return itemA && itemB ? { itemA, itemB } : {};
}

export function extractRecipeArgs(prompt: string, fileContext?: string): OutilCustomArgs {
  const combined = fileContext ? `${prompt}\n${fileContext}` : prompt;
  const lines = fileContext ? parseLines(fileContext) : [];
  const fileTitle = lines[0]?.replace(/^#+\s*/, "").slice(0, 36);
  const servMatch = /(\d{1,2})\s*(?:pers|personnes?|servings?|people|portions?)|\bserves\s+(\d{1,2})\b/i.exec(combined);
  const serv = servMatch ? Number(servMatch[1] ?? servMatch[2]) : undefined;
  const ingredients = lines.slice(1).filter((l) => /\d/.test(l) && l.length < 48 && !/\b(?:pour\s+\d+|pers(?:onnes?)?|servings?)\b/i.test(l)).slice(0, 10);
  const frDish = /\brecettes?\s+(?:de|du|des|d')?\s*([a-zà-ÿ][a-zà-ÿ' -]{2,28}?)(?=\s+pour\s+\d|[,;.!?]|$)/i.exec(prompt)?.[1]?.trim();
  const enPrefixDish = /^(?:(?:make|give|show|open|draw)\s+(?:me\s+)?(?:a\s+|an\s+)?)?([a-zà-ÿ][a-zà-ÿ' -]{2,28}?)\s+recipes?\b/i.exec(prompt.trim())?.[1]?.trim();
  const enForDish = /\brecipes?\s+(?:for|of)\s+(?:a\s+|an\s+|some\s+)?([a-zà-ÿ][a-zà-ÿ' -]{2,28}?)(?=\s+(?:for\s+\d|serves\s+\d)|[,;.!?]|$)/i.exec(prompt)?.[1]?.trim();
  const dish = frDish || enPrefixDish || enForDish;
  const resolvedTitle = fileTitle || (dish && !/^(?:quick|easy|simple|my|a|the)$/i.test(dish) ? cap(dish) : undefined);
  return {
    ...(resolvedTitle ? { title: resolvedTitle } : {}),
    ...(serv !== undefined && Number.isFinite(serv) ? { servings: serv } : {}),
    ...(ingredients.length ? { ingredients } : {}),
  };
}

export function extractChoreArgs(prompt: string): OutilCustomArgs {
  const colonIdx = prompt.indexOf(":");
  if (colonIdx < 0) return {};
  const head = prompt.slice(0, colonIdx);
  const tail = prompt.slice(colonIdx + 1);
  const pplRaw = /\b(?:for|pour|between|entre|with|avec)\s+(.+)$/i.exec(head)?.[1] ?? "";
  const people = splitList(pplRaw).map(cap).slice(0, 6);
  const chores = splitList(tail).map(cap).slice(0, 8);
  return {
    ...(people.length >= 2 ? { people } : {}),
    ...(chores.length >= 2 ? { chores } : {}),
  };
}

const LOAN_STOP = new Set(["my", "the", "a", "an", "me", "him", "her", "them", "it", "mon", "ma", "le", "la"]);

export function extractLoanArgs(prompt: string, fileContext?: string): OutilCustomArgs {
  if (fileContext) {
    try {
      const parsed: unknown = JSON.parse(fileContext);
      if (Array.isArray(parsed)) {
        const loans = parsed.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const r = entry as Record<string, unknown>;
          if (typeof r.item === "string" && typeof r.person === "string") {
            return [`${r.item}:${r.person}:${typeof r.days === "number" ? r.days : 0}:${r.dir === "in" ? "in" : "out"}`];
          }
          return [];
        }).slice(0, 10);
        if (loans.length) return { loans };
      }
    } catch { /* non-JSON loan context falls back gracefully */ }
  }
  const item = /\b(?:borrowed|lent|pr[eê]t[eé]r?|emprunt[eé]r?)\s+(?:my|a|an|the|mon|ma|un|une|le|la)\s+([a-zà-ÿ][a-zà-ÿ' -]{1,24}?)(?=[?!.,;]|$|\s+(?:to|from|[aà]|de|chez|\d))/i.exec(prompt)?.[1]?.trim();
  const personMatch = /\b(?:to|from|[aà]|chez)\s+([A-ZÀ-Ÿ][a-zà-ÿ]{1,20})\b/.exec(prompt);
  const person = personMatch?.[1] && !LOAN_STOP.has(personMatch[1].toLowerCase()) ? personMatch[1] : undefined;
  const days = Number(/\b(\d{1,3})\s*(?:days?|jours?|j\b)/i.exec(prompt)?.[1] ?? "0");
  const dir = /\b(?:i\s+borrowed|m'a\s+pr[eê]t[eé]|borrowed\s+from)\b/i.test(prompt) ? "in" : "out";
  return item && person ? { loans: [`${cap(item)}:${person}:${Number.isFinite(days) ? days : 0}:${dir}`] } : {};
}

export function extractHabitArgs(prompt: string): OutilCustomArgs {
  const body = /(?:\b(?:for|pour)\s+|:\s*)(.+)$/i.exec(prompt)?.[1];
  if (!body) return {};
  const habits = splitList(body)
    .filter((s) => !/^(?:7[- ]?day|daily|weekly|habits?|habitudes?|tracker|grid|this\s+week|the\s+week|today|cette\s+semaine|aujourd'hui|7\s+days|a\s+week)$/i.test(s))
    .map(cap)
    .slice(0, 8);
  return habits.length ? { habits } : {};
}

export function extractPlantArgs(prompt: string, lang: OutilLang): OutilCustomArgs {
  const body = /(?:\b(?:for|pour)\s+(?:my\s+|mes\s+|the\s+|les\s+)?|:\s*)(.+)$/i.exec(prompt)?.[1];
  if (!body) return {};
  const plants = splitList(body)
    .filter((s) => !/^(?:plants?|plantes?|watering|schedule|arrosage)$/i.test(s))
    .map((raw) => {
      const low = raw.toLowerCase();
      if (low.includes("monstera")) return "Monstera:7:3:monstera";
      if (low.includes("basil")) return `${lang === "fr" ? "Basilic" : "Basil"}:2:1:basil`;
      if (low.includes("cactus")) return "Cactus:14:7:cactus";
      if (low.includes("pothos")) return "Pothos:5:3:pothos";
      return `${cap(raw)}:7:3:pothos`;
    })
    .slice(0, 8);
  return plants.length ? { plants } : {};
}

export function extractFridgeArgs(prompt: string): OutilCustomArgs {
  const body = /(?::\s*|\b(?:with|avec|contains|contient)\s+)(.+)$/i.exec(prompt)?.[1];
  if (!body) return {};
  const items = splitList(body).map((raw) => `${cap(raw)}:2`).slice(0, 12);
  return items.length ? { items } : {};
}
