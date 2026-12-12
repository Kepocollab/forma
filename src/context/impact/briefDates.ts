import { addDays, dayDiff, monthFromWord, parseIsoDay, toIso } from "@/plan/planDates";
import { foldKey } from "@/plan/planTokens";

export interface ParsedDateHit {
  iso: string;
  raw: string;
  start: number;
  end: number;
  inferredYear: boolean;
}

export interface ParsedDateRange {
  startIso: string;
  endIso: string;
  days: number;
  raw: string;
  start: number;
  end: number;
}

const NUMBER_MAP: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30,
  one: 1, two: 2, three: 3, four: 4, five: 5, six_en: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, a: 1, an: 1,
};

export function parseNumberWord(raw: string): number | null {
  const clean = foldKey(raw.trim());
  if (/^\d+$/.test(clean)) return Number(clean);
  return NUMBER_MAP[clean] ?? null;
}

function buildIso(year: number | null, month: number, day: number, fallbackIso?: string): { iso: string; inferredYear: boolean } | null {
  const fb = fallbackIso ? parseIsoDay(fallbackIso) : null;
  const resolvedYear = year ?? fb?.year ?? new Date().getUTCFullYear();
  const iso = toIso({ year: resolvedYear, month, day });
  if (!parseIsoDay(iso)) return null;
  return { iso, inferredYear: year === null };
}

/** Extracts an inclusive date range (FR & EN, same-month or cross-month, leap-year safe). */
export function extractDateRange(text: string, fallbackIso?: string): ParsedDateRange | null {
  const isoRe = /(\d{4}-\d{2}-\d{2})\s*(?:au|to|until|through|[–—-])\s*(\d{4}-\d{2}-\d{2})/i;
  const isoMatch = isoRe.exec(text);
  if (isoMatch?.[1] && isoMatch[2] && parseIsoDay(isoMatch[1]) && parseIsoDay(isoMatch[2])) {
    const diff = dayDiff(isoMatch[1], isoMatch[2]);
    if (diff >= 0) {
      return { startIso: isoMatch[1], endIso: isoMatch[2], days: diff + 1, raw: isoMatch[0], start: isoMatch.index, end: isoMatch.index + isoMatch[0].length };
    }
  }

  // FR cross-month: "du 28 février (2028) au 1er mars 2028"
  const frCrossRe = /(?:du\s+)?(\d{1,2})(?:er|e)?\s+([a-zA-ZÀ-ÿ.]+)(?:\s+(\d{4}))?\s+au\s+(\d{1,2})(?:er|e)?\s+([a-zA-ZÀ-ÿ.]+)(?:\s+(\d{4}))?(?:\s+inclus(?:if)?)?/i;
  const frCross = frCrossRe.exec(text);
  if (frCross?.[1] && frCross[2] && frCross[4] && frCross[5]) {
    const m1 = monthFromWord(frCross[2]);
    const m2 = monthFromWord(frCross[5]);
    if (m1 !== null && m2 !== null) {
      const y2 = frCross[6] ? Number(frCross[6]) : null;
      const y1 = frCross[3] ? Number(frCross[3]) : y2;
      const s = buildIso(y1, m1, Number(frCross[1]), fallbackIso);
      const e = buildIso(y2 ?? (y1 !== null && m2 < m1 ? y1 + 1 : y1), m2, Number(frCross[4]), s?.iso ?? fallbackIso);
      if (s && e) {
        const diff = dayDiff(s.iso, e.iso);
        if (diff >= 0) {
          return { startIso: s.iso, endIso: e.iso, days: diff + 1, raw: frCross[0], start: frCross.index, end: frCross.index + frCross[0].length };
        }
      }
    }
  }

  // FR same-month: "du 15 au 22 mai 2027 inclus"
  const frSameRe = /(?:du\s+)?(\d{1,2})(?:er|e)?\s+(?:au|[–—-])\s+(\d{1,2})(?:er|e)?\s+([a-zA-ZÀ-ÿ.]+)(?:\s+(\d{4}))?(?:\s+inclus(?:if)?)?/i;
  const frSame = frSameRe.exec(text);
  if (frSame?.[1] && frSame[2] && frSame[3]) {
    const month = monthFromWord(frSame[3]);
    if (month !== null) {
      const year = frSame[4] ? Number(frSame[4]) : null;
      const s = buildIso(year, month, Number(frSame[1]), fallbackIso);
      const e = buildIso(year, month, Number(frSame[2]), s?.iso ?? fallbackIso);
      if (s && e) {
        const diff = dayDiff(s.iso, e.iso);
        if (diff >= 0) {
          return { startIso: s.iso, endIso: e.iso, days: diff + 1, raw: frSame[0], start: frSame.index, end: frSame.index + frSame[0].length };
        }
      }
    }
  }

  // EN month-first: "from May 15 to (May) 22, 2027" or "May 15–22, 2027"
  const enMonthRe = /(?:from\s+)?([a-zA-Z.]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\s*(?:to|until|through|[–—-])\s*(?:([a-zA-Z.]+)\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?(?:\s+inclusive)?/i;
  const enMonth = enMonthRe.exec(text);
  if (enMonth?.[1] && enMonth[2] && enMonth[5]) {
    const m1 = monthFromWord(enMonth[1]);
    const m2 = enMonth[4] ? monthFromWord(enMonth[4]) : m1;
    if (m1 !== null && m2 !== null) {
      const y2 = enMonth[6] ? Number(enMonth[6]) : null;
      const y1 = enMonth[3] ? Number(enMonth[3]) : y2;
      const s = buildIso(y1, m1, Number(enMonth[2]), fallbackIso);
      const e = buildIso(y2 ?? (y1 !== null && m2 < m1 ? y1 + 1 : y1), m2, Number(enMonth[5]), s?.iso ?? fallbackIso);
      if (s && e) {
        const diff = dayDiff(s.iso, e.iso);
        if (diff >= 0) {
          return { startIso: s.iso, endIso: e.iso, days: diff + 1, raw: enMonth[0], start: enMonth.index, end: enMonth.index + enMonth[0].length };
        }
      }
    }
  }

  // EN day-first: "from 15 to 22 May 2027"
  const enDayRe = /(?:from\s+)?(\d{1,2})(?:st|nd|rd|th)?\s*(?:to|[–—-])\s*(\d{1,2})(?:st|nd|rd|th)?\s+([a-zA-Z.]+)(?:\s*,?\s*(\d{4}))?(?:\s+inclusive)?/i;
  const enDay = enDayRe.exec(text);
  if (enDay?.[1] && enDay[2] && enDay[3]) {
    const month = monthFromWord(enDay[3]);
    if (month !== null) {
      const year = enDay[4] ? Number(enDay[4]) : null;
      const s = buildIso(year, month, Number(enDay[1]), fallbackIso);
      const e = buildIso(year, month, Number(enDay[2]), s?.iso ?? fallbackIso);
      if (s && e) {
        const diff = dayDiff(s.iso, e.iso);
        if (diff >= 0) {
          return { startIso: s.iso, endIso: e.iso, days: diff + 1, raw: enDay[0], start: enDay.index, end: enDay.index + enDay[0].length };
        }
      }
    }
  }
  return null;
}

/** Extracts all single dates in reading order without overlapping spans. */
export function extractAllDates(text: string, fallbackIso?: string): ParsedDateHit[] {
  const hits: ParsedDateHit[] = [];
  const overlaps = (start: number, end: number) => hits.some((h) => start < h.end && end > h.start);

  for (const match of text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
    const raw = match[1];
    if (!raw || match.index === undefined || !parseIsoDay(raw)) continue;
    hits.push({ iso: raw, raw, start: match.index, end: match.index + raw.length, inferredYear: false });
  }

  const dayMonthRe = /\b(\d{1,2})(?:er|e|st|nd|rd|th)?\s+([a-zA-ZÀ-ÿ.]+)(?:\s*,?\s*(\d{4}))?\b/g;
  for (const match of text.matchAll(dayMonthRe)) {
    if (match.index === undefined || !match[1] || !match[2]) continue;
    const end = match.index + match[0].length;
    if (overlaps(match.index, end)) continue;
    const month = monthFromWord(match[2]);
    if (month === null) continue;
    const year = match[3] ? Number(match[3]) : null;
    const built = buildIso(year, month, Number(match[1]), fallbackIso);
    if (built) hits.push({ iso: built.iso, raw: match[0], start: match.index, end, inferredYear: built.inferredYear });
  }

  const monthDayRe = /\b([a-zA-ZÀ-ÿ.]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/g;
  for (const match of text.matchAll(monthDayRe)) {
    if (match.index === undefined || !match[1] || !match[2]) continue;
    const end = match.index + match[0].length;
    if (overlaps(match.index, end)) continue;
    const month = monthFromWord(match[1]);
    if (month === null) continue;
    const year = match[3] ? Number(match[3]) : null;
    const built = buildIso(year, month, Number(match[2]), fallbackIso);
    if (built) hits.push({ iso: built.iso, raw: match[0], start: match.index, end, inferredYear: built.inferredYear });
  }

  return hits.sort((a, b) => a.start - b.start);
}

/** Extracts an optional target deadline (e.g. "Objectif de sortie le 25 mai 2027", "Can we still ship on May 25?", "tient le 25 ?"). */
export function extractTargetDate(text: string, fallbackIso?: string): string | undefined {
  const targetSentenceRe = /(?:objectif(?:\s+de\s+\w+)?|cible|viser|tenir|tient|target|deadline|ship\s+(?:on|by)|launch\s+(?:on|by)|release\s+(?:on|by)|still\s+ship|avant\s+le|pour\s+le)[^.!?\n]*/i;
  const m = targetSentenceRe.exec(text);
  if (!m) return undefined;
  const snippet = m[0];
  const fullDates = extractAllDates(snippet, fallbackIso);
  if (fullDates[0]) return fullDates[0].iso;

  // Bare day reference like "Est-ce qu'on tient le 25 ?"
  const bareDay = /\b(?:le|the|on|by)\s+(\d{1,2})(?:er|st|nd|rd|th)?\b/i.exec(snippet);
  if (bareDay?.[1] && fallbackIso) {
    const fb = parseIsoDay(fallbackIso);
    const day = Number(bareDay[1]);
    if (fb && day >= 1 && day <= 31) {
      let candidate = toIso({ year: fb.year, month: fb.month, day });
      if (parseIsoDay(candidate) && dayDiff(fallbackIso, candidate) < 0) {
        const nextMonth = fb.month === 12 ? { year: fb.year + 1, month: 1, day } : { year: fb.year, month: fb.month + 1, day };
        candidate = toIso(nextMonth);
      }
      if (parseIsoDay(candidate)) return candidate;
    }
  }
  return undefined;
}

/** Splits prose into clean non-empty sentences/lines preserving exact punctuation for quotes. */
export function splitProseSentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.match(/[^.!?]+[.!?]*/g) ?? [trimmed];
    for (const part of parts) {
      const clean = part.trim();
      if (clean.length > 0) out.push(clean);
    }
  }
  return out;
}

export function inclusiveEndIso(startIso: string, days: number): string {
  return addDays(startIso, Math.max(0, Math.round(days) - 1));
}
