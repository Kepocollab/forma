import { timeLabel } from "@/day/clock";
import { money } from "@/ledger/format";
import { MAX_CLAUSE_CHARS, durationText, type DigestLang } from "./todayText";

export type { DigestLang } from "./todayText";
export type DayTone = "ok" | "late" | "done";

/** A label-free sentence fragment and the form it takes when it opens the sentence. */
export interface ClauseFacts {
  /** Joinable fragment: lowercase start, no final punctuation. */
  fact: string;
  /** Same clause with its own subject, used when it opens the sentence. */
  lead: string;
  /** Fractional part of a money figure, rendered smaller; a substring of `fact`. */
  cents?: string;
}

const CURRENCY_DECIMALS = new Map<string, string>();

/** The locale's own decimal separator, so the emphasis never guesses "," or ".". */
function decimalSeparator(lang: DigestLang): string {
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  const cached = CURRENCY_DECIMALS.get(locale);
  if (cached !== undefined) return cached;
  let value = "";
  try {
    const parts = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).formatToParts(1.5);
    value = parts.find((part) => part.type === "decimal")?.value ?? "";
  } catch {
    value = "";
  }
  CURRENCY_DECIMALS.set(locale, value);
  return value;
}

function centsSuffix(amount: string, cents: number, lang: DigestLang): string {
  const rest = cents % 100;
  if (!rest) return "";
  const separator = decimalSeparator(lang);
  const suffix = `${separator}${String(rest).padStart(2, "0")}`;
  return separator && amount.includes(suffix) ? suffix : "";
}

/**
 * One figure per clause: whole units from ten up (never overstate a balance),
 * the exact cents below ten, where the decimals still carry meaning.
 */
function figure(cents: number, lang: DigestLang, currency: string): { text: string; cents: string } | null {
  if (!currency || !Number.isInteger(cents) || cents < 0) return null;
  const whole = cents >= 1000;
  let text: string;
  try {
    text = money(whole ? Math.floor(cents / 100) * 100 : cents, { lang, currency });
  } catch {
    return null;
  }
  return { text, cents: whole ? "" : centsSuffix(text, cents, lang) };
}

/** "you can finish by 18:00" · "you're 25 min over by 18:00" · "your day is done". */
export function dayFacts(tone: DayTone, finish: number, deadline: number | null, lang: DigestLang): ClauseFacts {
  const fr = lang === "fr";
  if (tone === "done") {
    const text = fr ? "votre journée est terminée" : "your day is done";
    return { fact: text, lead: text };
  }
  if (tone === "late") {
    const limit = deadline ?? finish;
    const over = durationText(finish - limit);
    const text = fr
      ? `vous finissez ${over} après ${timeLabel(limit)}`
      : `you’re ${over} over by ${timeLabel(limit)}`;
    return { fact: text, lead: text };
  }
  const text = fr ? `vous pouvez finir à ${timeLabel(finish)}` : `you can finish by ${timeLabel(finish)}`;
  return { fact: text, lead: text };
}

/** "have €43 safe to spend today" — the subject is implied by the opening clause. */
export function moneyFacts(cents: number, currency: string, lang: DigestLang): ClauseFacts | null {
  const amount = figure(cents, lang, currency);
  if (!amount) return null;
  const fr = lang === "fr";
  return {
    fact: fr ? `avoir ${amount.text} disponibles aujourd’hui` : `have ${amount.text} safe to spend today`,
    lead: fr ? `vous avez ${amount.text} disponibles aujourd’hui` : `you have ${amount.text} safe to spend today`,
    ...(amount.cents ? { cents: amount.cents } : {}),
  };
}

/** "you're €42 over budget" — a negative balance is stated, never hidden. */
export function overFacts(cents: number, currency: string, lang: DigestLang): ClauseFacts | null {
  if (!(cents > 0)) return null;
  const amount = figure(cents, lang, currency);
  if (!amount) return null;
  const text = lang === "fr"
    ? `vous dépassez le budget de ${amount.text}`
    : `you’re ${amount.text} over budget`;
  return { fact: text, lead: text, ...(amount.cents ? { cents: amount.cents } : {}) };
}

const SYNTHETIC = /^(?:Example|Exemple)\s*[·:]\s*/u;
const EN_ARTICLE = /^(?:the|a|an)\s/iu;
const FR_ARTICLE = /^(?:l[’']|(?:le|la|les|un|une|des|du|mon|ma|mes|notre|nos|votre|vos|leur|leurs)\s)/iu;
const FR_VOWEL = /^[aeiouyàâäéèêëîïôöûüùœ]/iu;

/** Keeps acronyms intact, folds a title case first letter into the sentence. */
function lowerFirst(text: string): string {
  const first = text.charAt(0);
  if (!/\p{Lu}/u.test(first) || /\p{Lu}/u.test(text.charAt(1))) return text;
  return first.toLocaleLowerCase() + text.slice(1);
}

/** "Example · launch" → "the launch"; "La refonte" → "la refonte". */
export function projectName(title: string, lang: DigestLang): string {
  const clean = title.replace(/\s+/gu, " ").replace(SYNTHETIC, "").trim();
  if (!clean) return lang === "fr" ? "le projet" : "the project";
  if (lang === "fr") {
    if (FR_ARTICLE.test(clean)) return lowerFirst(clean);
    return FR_VOWEL.test(clean) ? `l’${lowerFirst(clean)}` : `le ${lowerFirst(clean)}`;
  }
  return EN_ARTICLE.test(clean) ? lowerFirst(clean) : `the ${lowerFirst(clean)}`;
}

/** The date is never shortened: only the name gives way, then the shorter verb. */
export function projectFacts(title: string, date: string, upcoming: boolean, lang: DigestLang): ClauseFacts {
  const fr = lang === "fr";
  const name = projectName(title, lang);
  const verb = fr ? (upcoming ? " tient toujours le " : " se termine le ") : (upcoming ? " still holds " : " ends ");
  const build = (value: string, join = verb) => `${value}${join}${date}`;
  const full = build(name);
  if (full.length <= MAX_CLAUSE_CHARS) return { fact: full, lead: full };
  if (fr && upcoming) {
    const compact = build(name, " tient le ");
    if (compact.length <= MAX_CLAUSE_CHARS) return { fact: compact, lead: compact };
  }
  const keep = name.length - (full.length - MAX_CLAUSE_CHARS) - 1;
  if (keep >= 4) {
    const cut = name.slice(0, keep);
    const space = cut.lastIndexOf(" ");
    const base = space >= 4 ? cut.slice(0, space) : cut.trimEnd();
    const fitted = build(`${base}…`);
    if (fitted.length <= MAX_CLAUSE_CHARS) return { fact: fitted, lead: fitted };
  }
  return { fact: full, lead: full };
}

/** Only the sentence start is capitalised; the rest keeps its own casing. */
export function sentenceStart(text: string): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  return clean ? clean.charAt(0).toLocaleUpperCase() + clean.slice(1) : clean;
}

/**
 * Connectors are inline words joined to the clause they introduce: the
 * no-break space keeps "and" with its clause instead of orphaning it.
 */
export function clauseConnector(index: number, total: number, lang: DigestLang): string {
  if (index <= 0) return "";
  const fr = lang === "fr";
  if (index < total - 1) return ", ";
  return total === 2 ? (fr ? " et\u00A0" : " and\u00A0") : (fr ? ", et\u00A0" : ", and\u00A0");
}

const SHARED_MODAL = /^(?:vous pouvez|you can)\b/iu;

/** The clause as it reads in the sentence: opening form, then joined forms. */
export function clauseText(
  clause: { lead: string; fact: string },
  index: number,
  previous?: { lead: string; fact: string },
): string {
  if (index === 0) return sentenceStart(clause.lead);
  if (previous && !SHARED_MODAL.test(previous.lead)) return clause.lead;
  return clause.fact;
}

/** The whole briefing as one sentence, exactly as the eye reads it. */
export function sentenceText(clauses: readonly { lead: string; fact: string }[], lang: DigestLang): string {
  const visible = clauses.slice(0, 3);
  if (!visible.length) return "";
  return `${visible.map((clause, index) =>
    `${clauseConnector(index, visible.length, lang)}${clauseText(clause, index, index > 0 ? visible[index - 1] : undefined)}`).join("")}.`;
}
