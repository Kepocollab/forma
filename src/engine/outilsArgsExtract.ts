/* Structured prompt & fileContext argument extractor for the 20 Outils. */
import type { OutilCustomArgs, OutilId, OutilLang } from "./outilsCatalog";

const EN_FRIENDS = ["You", "Alex", "Sam", "Maya", "Liam", "Noah"] as const;
const FR_FRIENDS = ["Toi", "Alex", "Sam", "Maya", "Léo", "Noé"] as const;

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, janv: 1, janvier: 1, january: 1, feb: 2, fev: 2, fevr: 2, fevrier: 2, february: 2,
  mar: 3, mars: 3, march: 3, apr: 4, avr: 4, avril: 4, april: 4, may: 5, mai: 5,
  jun: 6, juin: 6, june: 6, jul: 7, juil: 7, juillet: 7, july: 7, aug: 8, aout: 8, august: 8,
  sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10,
  nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12,
};

const parseClock = (raw: string): string | undefined => {
  const full = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/.exec(raw);
  if (full) return `${full[1]!.padStart(2, "0")}:${full[2]}`;
  const ampm = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i.exec(raw);
  if (ampm) {
    let h = Number(ampm[1]);
    const pm = ampm[3]!.toLowerCase() === "pm";
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${ampm[2] ?? "00"}`;
  }
  const bareH = /\b([01]?\d|2[0-3])\s*[hH]\b/.exec(raw);
  return bareH ? `${bareH[1]!.padStart(2, "0")}:00` : undefined;
};

function buildIsoDate(year: number, month: number, day: number): string | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const dt = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return undefined;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseNaturalIsoDate(raw: string): string | undefined {
  const norm = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const dmy = /\b([0-3]?\d)(?:er|st|nd|rd|th)?\s+([a-z]{3,10})\.?\s+(20\d{2})\b/.exec(norm);
  if (dmy) {
    const mo = MONTHS[dmy[2]!];
    if (mo) return buildIsoDate(Number(dmy[3]), mo, Number(dmy[1]));
  }
  const mdy = /\b([a-z]{3,10})\.?\s+([0-3]?\d)(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(norm);
  if (mdy) {
    const mo = MONTHS[mdy[1]!];
    if (mo) return buildIsoDate(Number(mdy[3]), mo, Number(mdy[2]));
  }
  return undefined;
}

function extractRoutineSteps(prompt: string): string[] {
  const scoped = /\b(?:routine(?:\s+du\s+matin)?|morning\s+routine)\b[^:\n]*:\s*(.+)$/i.exec(prompt)?.[1] ?? prompt;
  const trimmed = scoped.split(/\b(?:et\s+(?:un\s+)?(?:d[eé]compte|compte\s+[aà]\s+rebours)|and\s+(?:a\s+)?countdown)\b/i)[0] ?? scoped;
  const out: string[] = [];
  const re = /(?:^|[,;\n]|\b(?:avec|with|puis|ensuite|et|and|then)\b)\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’& -]{1,28}?)\s*(?::\s*|\s+)(\d{1,2})\s*(?:min(?:utes?)?|mn|m)\b/gi;
  for (let m = re.exec(trimmed); m; m = re.exec(trimmed)) {
    const rawName = m[1]!.replace(/^(?:de|du|de la|des|le|la|les|un|une|ma|mon|mes|my|the|a)\s+/i, "").trim();
    const dur = Number(m[2]);
    if (rawName.length >= 2 && Number.isFinite(dur) && dur >= 1 && dur <= 90) {
      out.push(`${rawName[0]!.toUpperCase() + rawName.slice(1)}:${dur}`);
    }
  }
  return out.slice(0, 8);
}

const parseLines = (raw?: string): string[] =>
  (raw ?? "").split(/\r?\n/).map((l) => l.replace(/^[\-*•\s]+|^\[[ xX]?\]\s*/, "").trim()).filter(Boolean);

function extractBillArgs(prompt: string, fileContext: string | undefined, lang: OutilLang): OutilCustomArgs {
  const fr = lang === "fr";
  const rawTip = /\b(\d{1,2})\s*%/i.exec(prompt)?.[1];
  const tip = rawTip !== undefined ? Math.max(0, Math.min(25, Number(rawTip))) : undefined;
  const fileItems = fileContext
    ? parseLines(fileContext).map((l) => {
        const m = /^(.+?)\s*[:\-]\s*[$€£]?(\d+(?:[.,]\d{1,2})?)\s*[$€£]?$/.exec(l);
        return m ? `${m[1]!.trim()}:${m[2]!.replace(",", ".")}` : "";
      }).filter(Boolean).slice(0, 10)
    : [];
  const countMatch = /\b(?:between|among|for|entre|[aà])\s+(\d)\s*(?:friends?|people|persons?|pers|amis?|personnes?)\b|\b(\d)\s*(?:friends?|people|persons?|ways|amis?|personnes?)\b/i.exec(prompt);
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
    ...(tip !== undefined ? { tip } : {}),
    ...(items.length ? { items } : {}),
  };
}

const SUMMARY_ROW_RE = /^(?:total|grand\s*total|somme|sum|sous[- ]?total|subtotal|bilan|balance|solde)\b/i;
const ENV_HEADER_RE = /^(?:[^:\d]{0,48}?\b(?:envelopp?es?|budget)\b[^:\d]{0,24}):\s*(.+)$/i;
const ENV_LEAD_STOP_RE = /^(?:(?:monthly|weekly|budget|envelopes?|enveloppes?|mensuel(?:le)?s?|pour|for|with|avec|of|de|du|des|mes|my|create|make|open|ouvre|fais[- ]?moi|un|une)\s+)+/i;
const ENV_AMT_FIRST_RE = /^(?:[$€£]\s*(\d{1,5}(?:[.,]\d{1,2})?)|(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp))\s*(?:(?:for|pour|en|in|de|d'|[:\-])\s*)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’& -]{1,24})$/i;
const ENV_NAME_FIRST_RE = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’& -]{1,24}?)\s*[:\-]?\s*(?:[$€£]\s*(\d{1,5}(?:[.,]\d{1,2})?)|(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp)?)$/i;

const CSV_SPENT_COL_RE = /\b(?:actual|spent|used|expended|d[ée]pens[ée]s?|r[ée]el|consomm[ée]s?|sorties?)\b/i;

function extractCsvEnvelopes(fileContext: string): string[] {
  const lines = parseLines(fileContext);
  let thirdIsSpent = false;
  for (const line of lines) {
    if (line.startsWith("[")) continue;
    const sep = line.includes(";") ? ";" : line.includes(",") ? "," : "";
    if (!sep) continue;
    const cols = line.split(sep).map((s) => s.trim());
    if (cols.length >= 2 && !/\d/.test(cols[1] ?? "")) {
      thirdIsSpent = CSV_SPENT_COL_RE.test(cols[2] ?? "");
      break;
    }
  }
  return lines.map((l) => {
    const sep = l.includes(";") ? ";" : ",";
    const p = l.split(sep).map((s) => s.trim());
    const name = p[0] ?? "";
    if (p.length >= 2 && name && !SUMMARY_ROW_RE.test(name) && /\d/.test(p[1] ?? "")) {
      const planned = Number.parseFloat(p[1]!.replace(/[^\d.,]/g, "").replace(",", "."));
      const col2 = p[2] ? Number.parseFloat(p[2].replace(/[^\d.,]/g, "").replace(",", ".")) : Number.NaN;
      if (Number.isFinite(planned) && planned > 0) {
        const left = Number.isFinite(col2)
          ? (thirdIsSpent ? Math.max(0, Math.round((planned - col2) * 100) / 100) : col2)
          : planned;
        return `${name}:${planned}:${left}`;
      }
    }
    return "";
  }).filter(Boolean).slice(0, 6);
}

function extractEnvelopeArgs(prompt: string, fileContext?: string): OutilCustomArgs {
  const isMonth = /\b(?:month(?:ly)?|per\s+month|mensuel(?:le)?s?|par\s+mois|du\s+mois|ce\s+mois|pour\s+le\s+mois)\b/i.test(prompt)
    && !/\b(?:week(?:ly)?|per\s+week|semaine|hebdo)\b/i.test(prompt);
  const period: "month" | "week" | undefined = isMonth ? "month" : undefined;
  const fromFile = fileContext ? extractCsvEnvelopes(fileContext) : [];
  const body = ENV_HEADER_RE.exec(prompt.trim())?.[1] ?? prompt;
  const chunks = body.split(/[,;\n]+|\s+\b(?:and|et)\b\s+/i).map((s) => s.replace(/[.!?]+$/, "").trim()).filter(Boolean);
  const fromPrompt: string[] = [];
  for (const rawChunk of chunks) {
    const chunk = rawChunk.replace(ENV_LEAD_STOP_RE, "").trim();
    const amtFirst = ENV_AMT_FIRST_RE.exec(chunk);
    const nameFirst = amtFirst ? null : ENV_NAME_FIRST_RE.exec(chunk);
    const rawName = amtFirst ? amtFirst[3] : nameFirst?.[1];
    const rawVal = amtFirst ? (amtFirst[1] ?? amtFirst[2]) : (nameFirst?.[2] ?? nameFirst?.[3]);
    const name = rawName?.replace(ENV_LEAD_STOP_RE, "").trim() ?? "";
    const val = rawVal ? Number.parseFloat(rawVal.replace(",", ".")) : Number.NaN;
    if (name.length >= 2 && Number.isFinite(val) && val > 0 && !SUMMARY_ROW_RE.test(name) && !/^(?:monthly|weekly|budget|envelopes?|enveloppes?)$/i.test(name)) {
      fromPrompt.push(`${name[0]!.toUpperCase() + name.slice(1)}:${val}:${val}`);
    }
  }
  const envelopes = fromPrompt.length ? fromPrompt.slice(0, 6) : fromFile;
  return { ...(envelopes.length ? { envelopes } : {}), ...(period ? { period } : {}) };
}

const clampTimerMin = (minutes: number): number => Math.max(1, Math.min(60, Math.round(minutes)));

function extractTimerMinutes(combined: string, isPomodoro: boolean): number | undefined {
  const hm = /\b(\d{1,2})\s*(?:h|hours?|heures?)\s*(?:([0-5]\d)(?:\s*(?:min(?:utes?)?|mn|m))?|([1-9])\s*(?:min(?:utes?)?|mn|m))\b/i.exec(combined);
  if (hm) return clampTimerMin(Number(hm[1]) * 60 + Number(hm[2] ?? hm[3]));
  const ms = /\b(\d{1,2})(?:min|mn|m)([0-5]\d)(?:s(?:ec\w*)?)?\b|\b(\d{1,2})\s*(?:min(?:utes?)?|mn|m)\s*([0-5]?\d)\s*(?:secondes?|seconds?|secs?|s)\b/i.exec(combined);
  if (ms) return clampTimerMin((Number(ms[1] ?? ms[3]) * 60 + Number(ms[2] ?? ms[4])) / 60);
  const m = /\b(\d{1,3})[\s-]*(?:min(?:utes?)?|mn|m)\b/i.exec(combined);
  if (m && Number(m[1]) > 0) return clampTimerMin(Number(m[1]));
  const hr = /\b(\d{1,2})[\s-]*(?:h|hours?|heures?)\b/i.exec(combined);
  if (hr && Number(hr[1]) > 0) return clampTimerMin(Number(hr[1]) * 60);
  const sec = /\b(\d{1,4})[\s-]*(?:secondes?|seconds?|secs?|s)\b/i.exec(combined);
  if (sec && Number(sec[1]) > 0) return clampTimerMin(Number(sec[1]) / 60);
  return isPomodoro ? 25 : undefined;
}

/** Extracts safe structured arguments from prompt + optional fileContext without fabricating missing data. */
export function extractOutilArgs(toolId: OutilId, prompt: string, fileContext?: string, lang: OutilLang = "en"): OutilCustomArgs {
  const combined = fileContext ? `${prompt}\n${fileContext}` : prompt;
  if (toolId === "minuteur") {
    const isPomodoro = /\bpomodoro\b/i.test(prompt);
    const rawFor = /\b(?:for|pour)\s+(?:the\s+|my\s+|les?\s+|la\s+|l'|des?\s+)?([a-zà-ÿ][a-zà-ÿ' -]{1,20})/i.exec(prompt)?.[1];
    const forLabel = rawFor?.replace(/\s+\d.*$/, "").trim();
    const label = isPomodoro ? "Pomodoro" : /\b(oeufs?|œufs?|p[aâ]tes?|riz|th[eé]|caf[eé]|four|infusion|g[aâ]teau|pasta|eggs?|rice|tea|oven|cake|pizza|bread|lasagna|cookies)\b/i.exec(prompt)?.[1] ?? (forLabel && forLabel.length >= 2 ? forLabel : undefined);
    const minutes = extractTimerMinutes(combined, isPomodoro);
    return { ...(minutes !== undefined ? { minutes } : {}), ...(label ? { title: label[0]!.toUpperCase() + label.slice(1) } : {}) };
  }
  if (toolId === "routine") {
    const departure = parseClock(prompt);
    const steps = extractRoutineSteps(prompt);
    return { ...(departure ? { departure } : {}), ...(steps.length ? { steps } : {}) };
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
    const dateVal = iso ?? dtIso ?? parseNaturalIsoDate(combined);
    const clause = /\b(?:d[eé]compte|(?:compte|cpte)\s*[aà]\s*rebours|countdown|rebours)\b(.*)$/i.exec(prompt)?.[1] ?? prompt;
    const label = sum ?? /\b(vacances|vacs|anniversaire|anniv|no[eë]l|d[eé]part|projet|lancement|concours|examen|vacation|holiday|birthday|launch|deadline|exam)\b/i.exec(clause)?.[1];
    return dateVal ? { events: [`${label ?? (lang === "fr" ? "Échéance" : "Countdown")}:${dateVal}`] } : {};
  }
  if (toolId === "enveloppes") return extractEnvelopeArgs(prompt, fileContext);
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
    const inline = /(?:avec|with|ajoute|add|buy|acheter|:)\s+(.+)$/i.exec(prompt)?.[1]?.split(/[,;]|\bet\b|\band\b/i).map((s) => s.replace(/[.!?]+$/, "").trim()).filter((s) => s.length >= 2) ?? [];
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
