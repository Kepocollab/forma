/* Structured prompt & fileContext argument extractor for the 20 Outils. */
import type { OutilCustomArgs, OutilId, OutilLang } from "./outilsCatalog";

const EN_FRIENDS = ["You", "Alex", "Sam", "Maya", "Liam", "Noah"] as const;
const FR_FRIENDS = ["Toi", "Alex", "Sam", "Maya", "Léo", "Noé"] as const;

const parseClock = (raw: string): string | undefined => {
  const m = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/.exec(raw);
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : undefined;
};

const parseLines = (raw?: string): string[] =>
  (raw ?? "").split(/\r?\n/).map((l) => l.replace(/^[\-*•\s]+|^\[[ xX]?\]\s*/, "").trim()).filter(Boolean);

function extractBillArgs(prompt: string, fileContext: string | undefined, lang: OutilLang): OutilCustomArgs {
  const fr = lang === "fr";
  const tip = /\b(5|10)\s*%/i.exec(prompt)?.[1];
  const fileItems = fileContext
    ? parseLines(fileContext).map((l) => {
        const m = /^(.+?)\s*[:\-]\s*[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?$/.exec(l);
        return m ? `${m[1]!.trim()}:${m[2]!.replace(",", ".")}` : "";
      }).filter(Boolean).slice(0, 10)
    : [];
  const countMatch = /\b(?:between|among|for|entre|[aà])\s+(\d)\s*(?:friends?|people|persons?|pers|amis?|personnes?)\b|\b(\d)\s*(?:friends?|people|amis?|personnes?)\b/i.exec(prompt);
  const rawCount = countMatch ? Number(countMatch[1] ?? countMatch[2]) : 0;
  const count = rawCount >= 2 && rawCount <= 6 ? rawCount : 0;
  const peoplePool = fr ? FR_FRIENDS : EN_FRIENDS;
  const people = count > 0 ? [...peoplePool.slice(0, count)] : undefined;
  const totalMatch = /[$€£]\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp|pounds?)/i.exec(prompt);
  const rawTotal = totalMatch ? (totalMatch[1] ?? totalMatch[2])?.replace(",", ".") : undefined;
  const amount = rawTotal && Number(rawTotal) > 0 ? Number(rawTotal).toFixed(2) : undefined;
  const mealMatch = /\b(dinner|lunch|brunch|drinks|d[iî]ner|d[eé]jeuner|resto|restaurant)\b/i.exec(prompt)?.[1]?.toLowerCase();
  const place = mealMatch === "dinner" ? "Dinner"
    : mealMatch === "lunch" ? "Lunch"
      : mealMatch === "brunch" ? "Brunch"
        : mealMatch === "drinks" ? "Drinks"
          : mealMatch?.startsWith("d") ? "Dîner"
            : mealMatch?.startsWith("rest") ? "Restaurant"
              : amount ? (fr ? "Addition" : "Bill") : undefined;
  const items = fileItems.length > 0
    ? fileItems
    : amount
      ? [`${place ?? (fr ? "Addition" : "Bill")}:${amount}:${Array(count || 3).fill("1").join(",")}`]
      : [];
  return {
    ...(place ? { place } : {}),
    ...(people ? { people } : {}),
    ...(tip ? { tip: Number(tip) } : {}),
    ...(items.length ? { items } : {}),
  };
}

/** Extracts safe structured arguments from prompt + optional fileContext without fabricating missing data. */
export function extractOutilArgs(
  toolId: OutilId,
  prompt: string,
  fileContext?: string,
  lang: OutilLang = "en",
): OutilCustomArgs {
  const combined = fileContext ? `${prompt}\n${fileContext}` : prompt;
  if (toolId === "minuteur") {
    const isPomodoro = /\bpomodoro\b/i.test(prompt);
    const m = /\b(\d{1,2})[\s-]*(?:min(?:utes?)?|mn|m)\b/i.exec(combined);
    const hr = /\b1[\s-]*(?:h|hour|heure)\b/i.exec(combined);
    const rawFor = /\b(?:for|pour)\s+(?:the\s+|my\s+|les?\s+|la\s+|l'|des?\s+)?([a-zà-ÿ][a-zà-ÿ' -]{1,20})/i.exec(prompt)?.[1];
    const forLabel = rawFor?.replace(/\s+\d.*$/, "").trim();
    const label = isPomodoro ? "Pomodoro" : /\b(oeufs?|œufs?|p[aâ]tes?|riz|th[eé]|caf[eé]|four|infusion|g[aâ]teau|pasta|eggs?|rice|tea|oven|cake|pizza|bread|lasagna|cookies)\b/i.exec(prompt)?.[1] ?? (forLabel && forLabel.length >= 2 ? forLabel : undefined);
    const minutes = m ? Number(m[1]) : hr ? 60 : isPomodoro ? 25 : undefined;
    return { ...(minutes !== undefined ? { minutes } : {}), ...(label ? { title: label[0]!.toUpperCase() + label.slice(1) } : {}) };
  }
  if (toolId === "routine") {
    return { ...(parseClock(prompt) ? { departure: parseClock(prompt) } : {}) };
  }
  if (toolId === "partir") {
    const mode = /\b(?:pied|walk)\b/i.test(prompt) ? "walk" : /\b(?:v[eé]lo|bike)\b/i.test(prompt) ? "bike" : /\b(?:voiture|car)\b/i.test(prompt) ? "car" : undefined;
    const summary = /^SUMMARY\s*:\s*(.+)$/im.exec(fileContext ?? "")?.[1]?.trim();
    const dt = /^DTSTART[^:]*:\s*\d{8}T(\d{2})(\d{2})/im.exec(fileContext ?? "");
    const at = parseClock(prompt) ?? (dt ? `${dt[1]}:${dt[2]}` : undefined);
    const ev = summary ?? /\b(dentiste|gare|a[eé]roport|r[eé]union|m[eé]decin|train|avion|dentist|station)\b/i.exec(prompt)?.[1];
    return { ...(ev ? { event: ev[0]!.toUpperCase() + ev.slice(1) } : {}), ...(at ? { at } : {}), ...(mode ? { mode } : {}) };
  }
  if (toolId === "sommeil") {
    const mode = /\b(?:maintenant|now|ce soir)\b/i.test(prompt) ? "now" : "wake";
    return { ...(parseClock(prompt) ? { wake: parseClock(prompt) } : {}), mode };
  }
  if (toolId === "rebours") {
    const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(combined)?.[1];
    const sum = /^SUMMARY\s*:\s*(.+)$/im.exec(fileContext ?? "")?.[1]?.trim();
    const dt = /^DTSTART[^:]*:\s*(\d{4})(\d{2})(\d{2})/im.exec(fileContext ?? "");
    const dtIso = dt ? `${dt[1]}-${dt[2]}-${dt[3]}` : undefined;
    const dateVal = iso ?? dtIso;
    const label = sum ?? /\b(vacances|vacs|anniversaire|anniv|no[eë]l|d[eé]part|projet|vacation|holiday|birthday)\b/i.exec(prompt)?.[1];
    return dateVal ? { events: [`${label ?? (lang === "fr" ? "Événement" : "Event")}:${dateVal}`] } : {};
  }
  if (toolId === "enveloppes") {
    const isMonth = /\b(?:month(?:ly)?|per\s+month|mensuel(?:le)?s?|par\s+mois|du\s+mois|ce\s+mois|pour\s+le\s+mois)\b/i.test(prompt)
      && !/\b(?:week(?:ly)?|per\s+week|semaine|hebdo)\b/i.test(prompt);
    const period: "month" | "week" | undefined = isMonth ? "month" : undefined;
    const fromFile = fileContext
      ? parseLines(fileContext).map((l) => {
          const sep = l.includes(";") ? ";" : ",";
          const p = l.split(sep).map((s) => s.trim());
          if (p.length >= 2 && /\d/.test(p[1] ?? "")) {
            const b = Number.parseFloat(p[1]!.replace(/[^\d.,]/g, "").replace(",", "."));
            const leftRaw = p[2] ? Number.parseFloat(p[2].replace(/[^\d.,]/g, "").replace(",", ".")) : b;
            if (Number.isFinite(b) && b > 0) return `${p[0]}:${b}:${Number.isFinite(leftRaw) ? leftRaw : b}`;
          }
          return "";
        }).filter(Boolean).slice(0, 6)
      : [];
    const fromPrompt: string[] = [];
    const envRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,22}?)\s*[:\-]?\s*[$€£]?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|euros?|usd)?(?=\s*(?:,|;|\band\b|\bet\b|$))/gi;
    for (let m = envRe.exec(prompt); m; m = envRe.exec(prompt)) {
      const name = m[1]!.replace(/^(?:monthly|weekly|budget|envelopes?|enveloppes?|mensuel(?:le)?s?|pour|for|with|avec|of|de|du|des)\s+/i, "").trim();
      const val = Number.parseFloat(m[2]!.replace(",", "."));
      if (name.length >= 2 && Number.isFinite(val) && val > 0 && !/^(?:monthly|weekly|budget|envelopes?)$/i.test(name)) {
        fromPrompt.push(`${name[0]!.toUpperCase() + name.slice(1)}:${val}:${val}`);
      }
    }
    const envelopes = fromFile.length ? fromFile : fromPrompt.slice(0, 6);
    return { ...(envelopes.length ? { envelopes } : {}), ...(period ? { period } : {}) };
  }
  if (toolId === "abonnements" && fileContext) {
    const subs = parseLines(fileContext).map((l) => {
      const sep = l.includes(";") ? ";" : ",";
      const parts = l.split(sep).map((p) => p.trim());
      if (parts.length >= 3 && /\d/.test(parts[2] ?? "")) return `${parts[0]}:${parts[1]}:${parts[2]!.replace(",", ".")}`;
      return "";
    }).filter(Boolean);
    return subs.length ? { subs } : {};
  }
  if (toolId === "courses") {
    const fileItems = fileContext ? parseLines(fileContext).slice(0, 18) : [];
    const inline = /(?:avec|ajoute|add|buy|acheter|:)\s+(.+)$/i.exec(prompt)?.[1]?.split(/[,;]|\bet\b|\band\b/i).map((s) => s.trim()).filter((s) => s.length >= 2) ?? [];
    const items = inline.length ? inline : fileItems;
    return items.length ? { items } : {};
  }
  if (toolId === "recette") {
    const lines = fileContext ? parseLines(fileContext) : [];
    const title = lines[0]?.replace(/^#+\s*/, "").slice(0, 36);
    const serv = /(\d{1,2})\s*(?:pers|personnes?|servings?)/i.exec(combined)?.[1];
    const ingredients = lines.slice(1).filter((l) => /\d/.test(l) && l.length < 48 && !/\b(?:pour\s+\d+|pers(?:onnes?)?|servings?)\b/i.test(l)).slice(0, 10);
    const dishFromPrompt = /\brecette\s+(?:de|du|des|d')?\s*([a-zà-ÿ' -]{3,28})/i.exec(prompt)?.[1]?.trim();
    const resolvedTitle = title || (dishFromPrompt ? dishFromPrompt[0]!.toUpperCase() + dishFromPrompt.slice(1) : undefined);
    return { ...(resolvedTitle ? { title: resolvedTitle } : {}), ...(serv ? { servings: Number(serv) } : {}), ...(ingredients.length ? { ingredients } : {}) };
  }
  if (toolId === "addition") return extractBillArgs(prompt, fileContext, lang);
  if (toolId === "prets" && fileContext) {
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
  if (toolId === "eau") {
    const liters = /(\d+(?:[.,]\d+)?)\s*(?:l|litres?|liters?)\b/i.exec(prompt)?.[1];
    const ml = /(\d{2,4})\s*ml\b/i.exec(prompt)?.[1];
    const cl = /(\d{1,3})\s*cl\b/i.exec(prompt)?.[1];
    const goalMl = liters ? Math.round(parseFloat(liters.replace(",", ".")) * 1000) : undefined;
    const drink = ml ? Number(ml) : cl ? Number(cl) * 10 : undefined;
    return { ...(goalMl ? { goalMl } : {}), ...(drink ? { drinks: [drink] } : {}) };
  }
  if (toolId === "tirelire") {
    const target = /(\d{2,5})\s*(?:€|eur|euros?|\$|£)/i.exec(prompt)?.[1];
    const goal = /\bpour\s+(?:un|une|mon|ma|le|la)?\s*([a-zà-ÿ]{3,20})/i.exec(prompt)?.[1];
    return { ...(target ? { target: Number(target) } : {}), ...(goal ? { goal: goal[0]!.toUpperCase() + goal.slice(1) } : {}) };
  }
  return {};
}
