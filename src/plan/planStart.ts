import { monthFromWord, parseIsoDay, toIso } from "./planDates";
import { durationAt, tokenize, type Token } from "./planTokens";

function yearAt(tokens: readonly Token[], index: number): number | null {
  const token = tokens[index];
  if (!token || token.num === null || token.num < 1900 || token.num > 2999) return null;
  return token.num;
}

function dayAt(tokens: readonly Token[], index: number): number | null {
  const token = tokens[index];
  if (!token || token.num === null || token.num < 1 || token.num > 31) return null;
  return token.num;
}

const ORDINALS = ["er", "st", "nd", "rd", "th", "eme"];

function isoFromParts(year: number | null, month: number, day: number, today: string): string | null {
  const now = parseIsoDay(today);
  if (!now) return null;
  let y = year ?? now.year;
  if (year === null && (month < now.month || (month === now.month && day < now.day))) y += 1;
  const iso = toIso({ year: y, month, day });
  return parseIsoDay(iso) ? iso : null;
}

/** Finds "1er mai 2027", "May 1, 2027", "1 May" or "2027-05-01" and marks the tokens it used. */
export function findStartDate(text: string, tokens: readonly Token[], today: string, used: Set<number>): string | null {
  for (let i = 0; i + 9 < text.length + 1; i += 1) {
    const slice = text.slice(i, i + 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(slice) && parseIsoDay(slice)) {
      const at = tokenize(text.slice(0, i)).length;
      if (!slice.split("-").every((raw, offset) => tokens[at + offset]?.raw === raw)) continue;
      for (let offset = 0; offset < 3; offset += 1) used.add(at + offset);
      return slice;
    }
  }
  const keyAt = (index: number) => tokens[index]?.key ?? "";
  for (let i = 0; i < tokens.length; i += 1) {
    const day = dayAt(tokens, i);
    if (day !== null) {
      let j = i + 1;
      if (ORDINALS.includes(keyAt(j))) j += 1;
      const month = tokens[j] && tokens[j]?.num === null ? monthFromWord(keyAt(j)) : null;
      if (month !== null) {
        const year = yearAt(tokens, j + 1);
        const iso = isoFromParts(year, month, day, today);
        if (iso) {
          for (let k = i; k <= j + (year === null ? 0 : 1); k += 1) used.add(k);
          return iso;
        }
      }
    }
    const month = tokens[i]?.num === null ? monthFromWord(keyAt(i)) : null;
    const after = dayAt(tokens, i + 1);
    if (month !== null && after !== null && durationAt(tokens, i + 1) === null) {
      let j = i + 2;
      if (ORDINALS.includes(keyAt(j))) j += 1;
      if (tokens[j]?.sep === "," && yearAt(tokens, j + 1) !== null) j += 1;
      const year = yearAt(tokens, j);
      const iso = isoFromParts(year, month, after, today);
      if (iso) {
        for (let k = i; k < j + (year === null ? 0 : 1); k += 1) used.add(k);
        return iso;
      }
    }
  }
  return null;
}
