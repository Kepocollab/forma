/**
 * Dependency-free tokenizer shared (line for line) with engine-rs/src/plan/tokens.rs
 * so Instant TypeScript and Rust produce identical plans.
 */
export interface Token {
  raw: string;
  key: string;
  num: number | null;
  sep: "" | "," | ".";
}

const FOLD: Record<string, string> = {
  à: "a", á: "a", â: "a", ã: "a", ä: "a", å: "a", ç: "c", è: "e", é: "e", ê: "e", ë: "e", ì: "i", í: "i",
  î: "i", ï: "i", ñ: "n", ò: "o", ó: "o", ô: "o", õ: "o", ö: "o", ù: "u", ú: "u", û: "u", ü: "u", ý: "y",
  ÿ: "y", œ: "oe", æ: "ae",
};

export function foldKey(word: string): string {
  let out = "";
  for (const ch of word.toLowerCase()) out += FOLD[ch] ?? ch;
  return out;
}

function isLetter(ch: string): boolean {
  return ch.toLowerCase() !== ch.toUpperCase() || FOLD[ch.toLowerCase()] !== undefined;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let buffer = "";
  let bufferKind: "word" | "num" | "" = "";
  const flush = () => {
    if (buffer.length === 0) return;
    tokens.push(
      bufferKind === "num"
        ? { raw: buffer, key: buffer, num: Number(buffer), sep: "" }
        : { raw: buffer, key: foldKey(buffer), num: null, sep: "" },
    );
    buffer = "";
    bufferKind = "";
  };
  const pushSep = (sep: "," | ".") => {
    flush();
    const last = tokens[tokens.length - 1];
    if (last && last.sep !== "") {
      if (sep === ".") last.sep = ".";
      return;
    }
    if (tokens.length > 0) tokens.push({ raw: sep, key: sep, num: null, sep });
  };
  for (const ch of text) {
    if (isDigit(ch)) {
      if (bufferKind === "word") flush();
      bufferKind = "num";
      buffer += ch;
    } else if (isLetter(ch)) {
      if (bufferKind === "num") flush();
      bufferKind = "word";
      buffer += ch;
    } else if (ch === "." || ch === "!" || ch === "?" || ch === ";" || ch === "\n") {
      pushSep(".");
    } else if (ch === ",") {
      pushSep(",");
    } else {
      flush();
    }
  }
  flush();
  return tokens;
}

const NUMBER_WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11,
  douze: 12, quinze: 15, vingt: 20, trente: 30, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};

const DAY_UNITS: Record<string, number> = {
  jour: 1, jours: 1, j: 1, journee: 1, journees: 1, day: 1, days: 1, d: 1,
  semaine: 7, semaines: 7, sem: 7, week: 7, weeks: 7, wk: 7, wks: 7,
};

const SECOND_UNITS = new Set(["seconde", "secondes", "sec", "secs", "s", "second", "seconds"]);

export function numberAt(tokens: readonly Token[], index: number): number | null {
  const token = tokens[index];
  if (!token) return null;
  if (token.num !== null) return token.num;
  return NUMBER_WORDS[token.key] ?? null;
}

/** A duration is a number (digits or word) immediately followed by a day/week unit. */
export function durationAt(tokens: readonly Token[], index: number): number | null {
  const value = numberAt(tokens, index);
  const unit = tokens[index + 1];
  if (value === null || !unit || unit.sep !== "") return null;
  const factor = DAY_UNITS[unit.key];
  if (factor === undefined) return null;
  return value * factor;
}

/** A whole-day duration must not be picked from a range or a decimal. */
export function hasUnresolvedDays(text: string): boolean {
  const marked = tokenize(text.replace(/[‐‑‒–—−-]/g, " formaxrange "));
  const tokens = marked.filter((token, i) => token.key !== "formaxrange" ||
    numberAt(marked, i - 1) === null || !Object.hasOwn(DAY_UNITS, marked[i + 1]?.key ?? ""));
  const ranges = ["a", "to", "ou", "or", "formaxrange"];
  return tokens.some((_token, i) => {
    if (durationAt(tokens, i) === null) return false;
    const between = tokens[i - 1];
    const left = numberAt(tokens, i - 2) !== null;
    const leftDuration = durationAt(tokens, i - 3) !== null;
    const markedPair = ["et", "and"].includes(between?.key ?? "") &&
      ["entre", "between"].includes(tokens[i - 3]?.key ?? "");
    return ((ranges.includes(between?.key ?? "") || markedPair) && (left || leftDuration)) ||
      (left && (between?.sep === "." || between?.sep === ","));
  });
}

export function secondsAt(tokens: readonly Token[], index: number): number | null {
  const value = numberAt(tokens, index);
  const unit = tokens[index + 1];
  if (value === null || !unit || !SECOND_UNITS.has(unit.key)) return null;
  return value;
}

export function hasKey(tokens: readonly Token[], keys: readonly string[]): boolean {
  return tokens.some((token) => keys.includes(token.key));
}

export function hasPair(tokens: readonly Token[], first: string, second: string): boolean {
  return tokens.some((token, index) => token.key === first && tokens[index + 1]?.key === second);
}

/** Splits on "." separators; empty segments are dropped. */
export function splitSentences(tokens: readonly Token[]): Token[][] {
  const out: Token[][] = [];
  let current: Token[] = [];
  for (const token of tokens) {
    if (token.sep === ".") {
      if (current.length > 0) out.push(current);
      current = [];
    } else current.push(token);
  }
  if (current.length > 0) out.push(current);
  return out;
}

export interface Clause {
  tokens: Token[];
  sequential: boolean;
}

const CONNECTORS = ["puis", "ensuite", "then"];

export function splitClauses(sentence: readonly Token[]): Clause[] {
  const out: Clause[] = [];
  let current: Token[] = [];
  let sequential = false;
  const close = (nextSequential: boolean) => {
    if (current.length > 0) out.push({ tokens: current, sequential });
    current = [];
    sequential = nextSequential;
  };
  for (let i = 0; i < sentence.length; i++) {
    const token = sentence[i]!;
    const next = sentence[i + 1]?.key;
    if (token.sep === ",") close(false);
    else if (CONNECTORS.includes(token.key)) close(true);
    else if ((token.key === "followed" && next === "by") || (["suivi", "suivie"].includes(token.key) && next === "de")) {
      close(true);
      i += 1;
    } else current.push(token);
  }
  close(false);
  return out;
}
