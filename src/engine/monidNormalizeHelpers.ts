/* Pure parsing, text-cleaning, numeric and formatting helpers for monidNormalize.ts. */

export type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
export const rec = (v: unknown): Rec => (isRec(v) ? v : {});
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const num = (v: unknown): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return 0;
  const compactStr = v.replace(/[\s\u00a0\u202f]+/g, ""), match = /-?[0-9][0-9.,]*/.exec(compactStr);
  if (!match) return 0;
  const rest = compactStr.slice(match.index + match[0].length).toLowerCase();
  const mult = rest.startsWith("md") || rest.startsWith("b") ? 1e9 : rest.startsWith("m") ? 1e6 : rest.startsWith("k") ? 1e3 : 1;
  const core = match[0].replace(/^-/, "").replace(/[.,]+$/, ""), negative = match[0].startsWith("-");
  const hasDot = core.includes("."), hasComma = core.includes(",");
  let normalized = core;
  if (hasDot && hasComma) {
    const dec = core.lastIndexOf(".") > core.lastIndexOf(",") ? "." : ",";
    const parts = core.split(dec === "." ? "," : ".").join("").split(dec);
    normalized = parts.length > 1 ? `${parts.slice(0, -1).join("")}.${parts[parts.length - 1]}` : parts[0] ?? core;
  } else if (hasComma) {
    normalized = /^\d{1,3}(?:,\d{3})+$/.test(core) ? core.replace(/,/g, "") : core.replace(/,/g, ".");
  } else if (hasDot && (core.match(/\./g)?.length ?? 0) > 1 && /^\d{1,3}(?:\.\d{3})+$/.test(core)) {
    normalized = core.replace(/\./g, "");
  }
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? (negative ? -n : n) * mult : 0;
};

export const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const trimWord = (s: string, max: number): string => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), space = cut.lastIndexOf(" ");
  return `${(space >= Math.floor(max * 0.55) ? cut.slice(0, space) : cut).trimEnd()}…`;
};

export const clean = (s: string, max = 96): string => {
  const normalized = s.replace(/[\u0000-\u001f]+/g, " ").replace(/&quot;|&#34;/gi, " ")
    .replace(/([ldjnmstcq])['’]"/gi, "$1’").replace(/["“”]/g, "").replace(/[|;~]/g, " ").replace(/\s+/g, " ").trim();
  return trimWord(normalized, max);
};

export const https = (v: unknown): string | null => {
  const raw = str(v).trim();
  if (!raw) return null;
  try { const u = new URL(raw); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
};

export const safeUrlCell = (url: string): string => https(url)?.replace(/~/g, "%7E").replace(/;/g, "%3B").replace(/\|/g, "%7C") ?? "";
export const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
export const outputOf = (raw: unknown): unknown => (isRec(raw) && "output" in raw ? raw.output : raw);
export const rowsOf = (raw: unknown, keys: readonly string[]): unknown[] => {
  const out = rec(outputOf(raw));
  for (const key of keys) { const value = out[key]; if (Array.isArray(value)) return value; }
  return [];
};

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : sorted[mid] ?? 0;
}

export function compact(n: number, lang: "fr" | "en"): string {
  const fr = lang !== "en", unit = (v: number, suffix: string): string => `${fr ? v.toFixed(1).replace(".", ",") : v.toFixed(1)}${suffix}`;
  if (n >= 1e9) return unit(n / 1e9, " Md");
  if (n >= 1e6) return unit(n / 1e6, " M");
  if (n >= 1e3) return `${Math.round(n / 1e3)} k`;
  return String(Math.max(0, Math.round(n)));
}

export function priceLabel(n: number, lang: "fr" | "en"): string {
  if (lang === "fr") return `${Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")} €`;
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}
