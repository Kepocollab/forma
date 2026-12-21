/**
 * Offline Niveau 0 unit/timezone conversions (Imperial <-> Metric + PT/ET/CET)
 * and honest offline foreign-sentence fallback for TRAIT Canvas Tracé.
 */
import { parseNum, q, type Lang } from "./lassoOfflineTable";

const UNIT_CONV_RE =
  /(?:^|[^\w.\d])([-−]?(?:\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?)\s*(°\s*[FC]|deg(?:rees?)?\s*[FC]|miles?|mi\b(?!\s*[-–/])|km|kilom[eè]t(?:er|re)s?|lbs?|pounds?|kg|kilogram(?:me)?s?|oz|ounces?|grams?|grammes?|g(?![/²³\w])|ft|feet|inches?|cm|centim[eè]t(?:er|re)s?)\b(?!\s*\/)/i;
const STANDALONE_IN_RE = /^\s*([-−]?\d+(?:[.,]\d+)?)\s*(in)\.?\s*$/i;
const TZ_TIME_RE =
  /\b(?:([01]?\d|2[0-3])\s*(?:[:hH]\s*([0-5]\d)|[hH]\b)\s*(AM|PM)?|([1-9]|1[0-2])\s*(AM|PM))\s*(PST|PDT|PT|EST|EDT|ET|CEST|CET)\b/i;
const EN_HINT_RE = /\b(?:the|should|before|with|that|this|from|have|will|would|could|their|about|without|over-engineering|prototype|edge cases|we|you|are|is|not|for)\b/gi;
const FR_HINT_RE = /\b(?:les|des|une|dans|pour|avec|mais|sans|sur|qui|que|est|sont|nous|vous|cette|cet|aussi|avant|après|très|tout|fait)\b/gi;

const TZ_OFFSETS: Readonly<Record<string, number>> = {
  PT: -8, PST: -8, PDT: -7, ET: -5, EST: -5, EDT: -4, CET: 1, CEST: 2,
};

export function fmtCanvasDec(n: number, lang: Lang): string {
  const s = (Math.round(n * 10) / 10).toString();
  return lang === "fr" ? s.replace(".", ",") : s;
}

function fmtClock(minutesFromMidnight: number, tzLabel: string, lang: Lang): string {
  const dayDelta = Math.floor(minutesFromMidnight / 1440);
  const norm = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, "0");
  const mm = String(norm % 60).padStart(2, "0");
  const unit = lang === "fr" ? "j" : "d";
  const tag = dayDelta > 0 ? ` (+${dayDelta}${unit})` : dayDelta < 0 ? ` (${dayDelta}${unit})` : "";
  return `${hh}:${mm} ${tzLabel}${tag}`;
}

function emitTranslateCard(converted: string, pair: string, nuance: string): string {
  return nuance
    ? `root = Surface([tr])\ntr = TranslateCard(${q(converted, 120)}, ${q(pair, 28)}, ${q(nuance, 120)})`
    : `root = Surface([tr])\ntr = TranslateCard(${q(converted, 120)}, ${q(pair, 28)})`;
}

function buildTimezoneTranslateCanvas(joined: string, lang: Lang): string | null {
  const m = TZ_TIME_RE.exec(joined);
  if (!m) return null;
  const rawHour = Number(m[1] ?? m[4]);
  const mins = m[2] ? Number(m[2]) : 0;
  const mer = (m[3] ?? m[5] ?? "").toUpperCase();
  const tz = m[6]!.toUpperCase();
  const srcOff = TZ_OFFSETS[tz];
  if (!Number.isFinite(rawHour) || srcOff === undefined) return null;
  let hour24 = rawHour;
  if (mer === "AM") {
    if (rawHour < 1 || rawHour > 12) return null;
    hour24 = rawHour === 12 ? 0 : rawHour;
  } else if (mer === "PM") {
    if (rawHour < 1 || rawHour > 12) return null;
    hour24 = rawHour === 12 ? 12 : rawHour + 12;
  }
  const baseMin = hour24 * 60 + mins;
  const dst = tz === "PDT" || tz === "EDT" || tz === "CEST";
  const fmtOff = (o: number) => `UTC${o >= 0 ? `+${o}` : o}`;
  if (tz === "CET" || tz === "CEST") {
    const etName = dst ? "EDT" : "ET", ptName = dst ? "PDT" : "PT";
    const etOff = dst ? -4 : -5, ptOff = dst ? -7 : -8;
    const converted = `${fmtClock(baseMin + (etOff - srcOff) * 60, etName, lang)} · ${fmtClock(baseMin + (ptOff - srcOff) * 60, ptName, lang)}`;
    return emitTranslateCard(converted, `${tz} → ${etName} / ${ptName}`, `${fmtOff(srcOff)} → ${fmtOff(etOff)} / ${fmtOff(ptOff)}`);
  }
  const targetName = dst ? "CEST" : "CET", targetOff = dst ? 2 : 1;
  const converted = fmtClock(baseMin + (targetOff - srcOff) * 60, targetName, lang);
  return emitTranslateCard(converted, `${tz} → ${targetName}`, `${fmtOff(srcOff)} → ${fmtOff(targetOff)}`);
}

/** Converts standalone units (°F↔°C, mi↔km, lb↔kg, oz↔g, ft→m, in↔cm) and PT/ET/CET times into a Niveau 0 TranslateCard. */
export function buildUnitTranslateCanvas(joined: string, lang: Lang): string | null {
  if (joined.length > 90) return null;
  const tzCard = buildTimezoneTranslateCanvas(joined, lang);
  if (tzCard) return tzCard;
  const m = UNIT_CONV_RE.exec(joined) ?? STANDALONE_IN_RE.exec(joined);
  const val = m ? parseNum(m[1]!.replace("−", "-")) : null;
  if (!m || val === null) return null;
  const rawUnit = m[2]!;
  if (rawUnit === "G") return null;
  const u = rawUnit.toLowerCase().replace(/\s+/g, "");
  let converted = "", pair = "", nuance = "";
  if (u === "°f" || (u.startsWith("deg") && u.endsWith("f"))) {
    converted = `${fmtCanvasDec(((val - 32) * 5) / 9, lang)} °C`; pair = "°F → °C";
    nuance = lang === "fr" ? `Conversion exacte de ${m[1]} °F.` : `Exact conversion from ${m[1]} °F.`;
  } else if (u === "°c" || (u.startsWith("deg") && u.endsWith("c"))) {
    converted = `${fmtCanvasDec((val * 9) / 5 + 32, lang)} °F`; pair = "°C → °F";
  } else if (u === "mi" || u.startsWith("mile")) {
    converted = `${fmtCanvasDec(val * 1.60934, lang)} km`; pair = "mi → km";
  } else if (u === "km" || u.startsWith("kilom")) {
    converted = `${fmtCanvasDec(val / 1.60934, lang)} mi`; pair = "km → mi";
  } else if (u === "lb" || u === "lbs" || u.startsWith("pound")) {
    converted = `${fmtCanvasDec(val * 0.453592, lang)} kg`; pair = "lb → kg";
  } else if (u === "kg" || u.startsWith("kilog")) {
    converted = `${fmtCanvasDec(val / 0.453592, lang)} lb`; pair = "kg → lb";
  } else if (u === "oz" || u.startsWith("ounce")) {
    converted = `${fmtCanvasDec(val * 28.3495, lang)} g`; pair = "oz → g";
  } else if (u === "g" || u.startsWith("gram")) {
    converted = `${fmtCanvasDec(val / 28.3495, lang)} oz`; pair = "g → oz";
  } else if (u === "ft" || u === "feet") {
    converted = `${fmtCanvasDec(val * 0.3048, lang)} m`; pair = "ft → m";
  } else if (u === "in" || u.startsWith("inch")) {
    converted = `${fmtCanvasDec(val * 2.54, lang)} cm`; pair = "in → cm";
  } else if (u === "cm" || u.startsWith("centim")) {
    converted = `${fmtCanvasDec(val / 2.54, lang)} in`; pair = "cm → in";
  } else {
    return null;
  }
  return emitTranslateCard(converted, pair, nuance);
}

/** Detects a foreign-language sentence offline and emits an honest AI-required fallback (never raw untranslated TranslateCard). */
export function buildForeignTranslateCanvas(joined: string, lang: Lang): string | null {
  const words = joined.split(/\s+/).filter(Boolean);
  if (words.length < 4 || words.length > 45 || /[:|\t]/.test(joined)) return null;
  const enHits = (joined.match(EN_HINT_RE) ?? []).length;
  const frHits = (joined.match(FR_HINT_RE) ?? []).length;
  const isEnInFr = lang === "fr" && enHits >= 3 && frHits === 0;
  const isFrInEn = lang === "en" && frHits >= 3 && enHits === 0;
  if (!isEnInFr && !isFrInEn) return null;
  const pair = isEnInFr ? "EN → FR" : "FR → EN";
  const title = lang === "fr" ? `Traduction (${pair})` : `Translation (${pair})`;
  const note = lang === "fr"
    ? "Mode hors ligne : active une clé IA dans Réglages pour traduire cette phrase en direct."
    : "Offline mode: add an AI key in Settings to translate this sentence live.";
  return `root = Surface([fb])\nfb = OutilFallback(${q(title, 48)}, ${q(note, 140)}, ${q(lang)})`;
}
