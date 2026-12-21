/**
 * Table parsing, numeric/currency normalization, card-heading extraction, and
 * `BudgetSplit` / `DataTable` OpenUI Lang 1.0 builders for offline "Tracé" captures.
 */
import { stripInvisibleChars } from "./lassoPrivacy";
import type { LassoExtractedBlock, LassoRect, LassoRegionCapture } from "./lassoTypes";

export type Lang = "fr" | "en";
export interface Cur { readonly symbol: string; readonly unit: string }
export interface MoneyItem extends Cur { readonly label: string; readonly amount: number }
export interface OfferPrice extends MoneyItem { readonly display: string }
export interface ParsedTable { readonly columns: string[]; readonly rows: string[][] }

export const SUMMARY_RE = /^(?:total|grand\s*total|sous[- ]?total|subtotal|somme|sum|solde|balance|ttc|ht)\b/i;
export const MONEY_RE = /(?:(€|EUR|\$|USD|£|GBP|¥|JPY)\s*(\d[\d\s\u00a0\u202f.,]*\d|\d))|(?:(\d[\d\s\u00a0\u202f.,]*\d|\d)\s*(€|EUR|euros?|\$|USD|dollars?|£|GBP|¥|JPY))/i;
export const RATE_RE = /(\d+(?:[.,]\d+)?)\s*%/;
export const BULLET_LINE_RE = /^(?:[-•*☐☑✓✗]\s|\[\s?[xX]?\]\s|\d+[.)]\s)/;
export const PURE_NUM_CELL_RE = /^[\s+\-−€$£¥0-9.,%]+$/;
export const ISO_DATE_RE = /\b(20\d{2}-\d{2}-\d{2})\b/;
export const DMY_DATE_RE = /\b([0-3]?\d)\/([01]?\d)\/(20\d{2})\b/;
export const CLOCK_RE = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/;
export const DURATION_RE = /\b(\d{1,2})\s*(?:min(?:utes?)?|mn)\b/i;

const HEADER_CUR_RE = /(€|\$|£|¥)|\b(EUR|USD|GBP|JPY)\b/i;
const DELTA_COL_RE = /(?:^|[^\p{L}])(?:[ée]cart|delta|diff(?:[ée]rence)?|var(?:iance)?|change|solde|balance)(?:$|[^\p{L}])/iu;
const NON_SUM_COL_RE = /^(?:year|ann[ée]e|id|#|rank|rang|code|index)$/i;
const PURE_NUM_RE = /^[+-]?\d[\d\s\u00a0\u202f.,]*$/;
const LEADING_NUM_RE = /^[+-]?[€$£¥]?\s*\d/;
const YEAR_CELL_RE = /^(?:19|20)\d{2}$/;
const CELL_CUR_STRIP_RE = /(?:€|\$|£|¥|\b(?:EUR|USD|GBP|JPY|euros?|dollars?)\b)/gi;
const HEADING_SEP_RE = /[\t|;,:]/;
const STRUCTURED_BODY_RE = /[:|\t]|^(?:[-•*☐☑✓✗]\s|\[\s?[xX]?\]\s|\d+[.)]\s)/;

export const q = (raw: string, max = 72): string =>
  JSON.stringify(stripInvisibleChars(raw).replace(/\s+/g, " ").trim().slice(0, max));
export const round2 = (n: number): number => Math.round(n * 100) / 100;
export const cleanBlockText = (raw: string): string => stripInvisibleChars(raw).replace(/^\[b\d+\]\s*/i, "").trim();
export const kpiLines = (kpis: readonly [string, string][]): string[] => [
  `kpis = MetricStrip([${kpis.map((_, i) => `m${i}`).join(", ")}])`,
  ...kpis.map(([k, v], i) => `m${i} = MetricTile(${q(k, 28)}, ${q(v, 36)})`),
];
const headerCurrency = (header: string): Cur | null => {
  const m = HEADER_CUR_RE.exec(header);
  return m ? normCurrency((m[1] ?? m[2])!) : null;
};

export function parseNum(raw: string): number | null {
  let s = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (!s) return null;
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = /^[+-]?\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const normCurrency = (raw: string): Cur => {
  const c = raw.trim().toLowerCase();
  return c === "€" || c.startsWith("eur") ? { symbol: "€", unit: "" }
    : c === "$" || c.startsWith("usd") || c.startsWith("dol") ? { symbol: "$", unit: "" }
      : c === "£" || c === "gbp" ? { symbol: "£", unit: "" }
        : c === "¥" || c === "jpy" ? { symbol: "¥", unit: "" }
          : { symbol: "", unit: raw.trim().toUpperCase() };
};

export const fmtMoney = (n: number, sym: string, unit: string, lang: Lang, signed = false): string => {
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "", abs = Math.abs(n);
  const str = abs.toFixed(Math.round(abs * 100) % 100 !== 0 ? 2 : 0).replace(".", lang === "fr" ? "," : ".");
  return sym === "$" ? `${sign}$${str}` : sym ? (lang === "fr" ? `${sign}${str} ${sym}` : `${sign}${sym}${str}`) : unit ? `${sign}${str} ${unit}` : `${sign}${str}`;
};

export function parseCellNumber(raw: string): { value: number; cur: Cur | null } | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%")) return null;
  const cm = MONEY_RE.exec(trimmed), bare = trimmed.replace(CELL_CUR_STRIP_RE, "").trim();
  const value = PURE_NUM_RE.test(bare) ? parseNum(bare) : null;
  return value === null ? null : { value, cur: cm ? normCurrency((cm[1] ?? cm[4])!) : null };
}

/** Detects a standalone card/section heading line (e.g. `Top Edge Budget`, `Starter`, `Team`) before structured body rows. */
export function extractCardHeading(r: LassoRegionCapture, lines: readonly string[]): string | null {
  if (lines.length < 2) return null;
  const first = lines[0]?.trim() ?? "";
  if (first.length < 2 || first.length > 48) return null;
  if (HEADING_SEP_RE.test(first) || BULLET_LINE_RE.test(first)) return null;
  if (MONEY_RE.test(first) || RATE_RE.test(first) || PURE_NUM_CELL_RE.test(first) || parseCellNumber(first) !== null) return null;
  if (ISO_DATE_RE.test(first) || DMY_DATE_RE.test(first) || CLOCK_RE.test(first) || DURATION_RE.test(first)) return null;
  if (/[.!?]$/.test(first) || first.split(/\s+/).length > 6 || !/[A-Za-zÀ-ÿ]{2,}/.test(first)) return null;
  const firstBlock = r.textBlocks.find((b) => !b.private && cleanBlockText(b.text).length > 0);
  const isHeadingRole = firstBlock?.role === "heading" && cleanBlockText(firstBlock.text).split(/\r?\n/)[0]?.trim() === first;
  const hasStructuredBody = lines.slice(1).some((l) => MONEY_RE.test(l) || STRUCTURED_BODY_RE.test(l));
  return isHeadingRole || hasStructuredBody ? first : null;
}

export const regionHeading = (r: LassoRegionCapture, lines: readonly string[], fb: string): string => {
  const cardHeading = extractCardHeading(r, lines);
  return stripInvisibleChars(cardHeading || r.windowMeta?.title || lines[0] || r.windowMeta?.app || fb)
    .replace(/^[-•*#\s]+/, "").replace(/\s+/g, " ").trim().slice(0, 42) || fb;
};

export function reconstructBandLines(blocks?: readonly LassoExtractedBlock[]): string[] | null {
  const items = (blocks ?? []).flatMap((blk) => {
    if (blk.private || blk.rect.w <= 0 || blk.rect.h <= 0 || blk.text.includes("\t") || blk.text.includes("\n")) return [];
    const text = cleanBlockText(blk.text).replace(/\s+/g, " ").trim();
    return !text || /^\[champ priv/i.test(text) ? [] : [{ text, rect: blk.rect }];
  });
  if (items.length < 4) return null;
  items.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const bands: Array<Array<{ text: string; rect: LassoRect }>> = [];
  for (const it of items) {
    const match = bands.find((band) => {
      const ref = band[0]!.rect, tol = Math.max(10, Math.min(ref.h, it.rect.h) * 0.6);
      const dy = Math.min(Math.abs(ref.y - it.rect.y), Math.abs(ref.y + ref.h / 2 - (it.rect.y + it.rect.h / 2)));
      return dy <= tol && band.every((m) => Math.max(0, Math.min(m.rect.x + m.rect.w, it.rect.x + it.rect.w) - Math.max(m.rect.x, it.rect.x)) < Math.min(m.rect.w, it.rect.w) * 0.25);
    });
    if (match) match.push(it); else bands.push([it]);
  }
  return bands.filter((b) => b.length >= 2).length >= 2 ? bands.map((b) => b.sort((a, c) => a.rect.x - c.rect.x).map((x) => x.text).join("\t")) : null;
}

export function regionLines(region: LassoRegionCapture): string[] {
  const base = region.textBlocks.flatMap((blk) => {
    if (blk.private) return [];
    const cleaned = cleanBlockText(blk.text);
    return !cleaned || /^\[champ priv/i.test(cleaned) ? [] : cleaned.split(/\r?\n/).map((p) => p.replace(/[^\S\t]+/g, " ").replace(/ *\t */g, "\t").trim()).filter(Boolean);
  });
  return base.some((l) => l.includes("\t")) ? base : (reconstructBandLines(region.textBlocks) ?? base);
}

export const UNIT_RATE_AFTER_RE = /^\s*(?:\/|\b(?:per|par)\b)\s*(?:1\s*m\b|m\b|million\b|k\b|tok|1000|mo(?:nths?|is)?\b|yrs?\b|years?\b|an(?:s|n[ée]es?)?\b|wk\b|weeks?\b|sem(?:aines?)?\b|seats?\b|users?\b|utilisateurs?\b|si[èe]ges?\b|hr?|hour|heure|kg|l\b|lb|oz|day|jour|km|mi)/i;
export const UNIT_RATE_HEADER_RE = /(?:\/|\b(?:per|par)\b)\s*(?:1\s*m\b|m\b|million\b|k\b|tok|1000|mo(?:nths?|is)?\b|yrs?\b|years?\b|an(?:s|n[ée]es?)?\b|wk\b|weeks?\b|sem(?:aines?)?\b|seats?\b|users?\b|utilisateurs?\b|si[èe]ges?\b|hr?|hour|heure|kg|l\b|lb|oz|day|jour|km|mi)/i;
const OFFER_PRICE_DISPLAY_RE = /(?:€|\$|£|¥)\s*\d[\d\s\u00a0\u202f.,]*(?:\s*(?:\/\s*[a-zÀ-ÿ0-9]+|\b(?:per|par)\s+[a-zÀ-ÿ0-9]+)){0,2}|\d[\d\s\u00a0\u202f.,]*\s*(?:€|\$|£|¥|EUR|USD|GBP|JPY)(?:\s*(?:\/\s*[a-zÀ-ÿ0-9]+|\b(?:per|par)\s+[a-zÀ-ÿ0-9]+)){0,2}/i;

/** Extracts a single offer/card price (including `/mo`, `/yr`, `/seat` suffixes) for 1×2 `AxisCompare`. */
export function extractSingleOfferPrice(lines: readonly string[], lang: Lang): OfferPrice | null {
  const hits: OfferPrice[] = [];
  for (const line of lines) {
    const m = MONEY_RE.exec(line);
    if (!m) continue;
    const amount = parseNum(m[2] ?? m[3] ?? ""), curRaw = m[1] ?? m[4] ?? "";
    if (amount === null || amount <= 0 || !curRaw) continue;
    const { symbol, unit } = normCurrency(curRaw);
    const afterColon = line.includes(":") ? line.slice(line.indexOf(":") + 1).trim() : line;
    const display = OFFER_PRICE_DISPLAY_RE.exec(afterColon)?.[0]?.trim() ?? fmtMoney(amount, symbol, unit, lang);
    const label = line.replace(m[0], "").replace(/^[\s\-•*:|]+|[\s\-•*:|]+$/g, "").replace(/\s+/g, " ").trim();
    hits.push({ label: label || "Price", amount: round2(amount), symbol, unit, display });
  }
  return hits.length === 1 ? hits[0]! : null;
}

export function extractMoneyItems(lines: readonly string[]): MoneyItem[] {
  const raw = lines.flatMap((line): MoneyItem[] => {
    const m = MONEY_RE.exec(line);
    if (!m) return [];
    const tail = line.slice(m.index + m[0].length);
    if (UNIT_RATE_AFTER_RE.test(tail)) return [];
    const amount = parseNum(m[2] ?? m[3] ?? ""), curRaw = m[1] ?? m[4] ?? "";
    if (amount === null || amount <= 0 || !curRaw) return [];
    const { symbol, unit } = normCurrency(curRaw);
    const label = line.replace(m[0], "").replace(/^[\s\-•*:|]+|[\s\-•*:|]+$/g, "").replace(/\s+/g, " ").trim();
    return [{ label: label || "Item", amount: round2(amount), symbol, unit }];
  });
  if (!raw.length) return [];
  const counts = new Map<string, number>();
  for (const it of raw) counts.set(`${it.symbol}|${it.unit}`, (counts.get(`${it.symbol}|${it.unit}`) ?? 0) + 1);
  const dom = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const same = raw.filter((it) => `${it.symbol}|${it.unit}` === dom), nonSum = same.filter((it) => !SUMMARY_RE.test(it.label));
  return (nonSum.length >= 2 ? nonSum : same).slice(0, 8);
}

export function extractTableMoneyItems(table: ParsedTable): MoneyItem[] {
  if (table.columns.length === 2 && UNIT_RATE_HEADER_RE.test(table.columns[1]!)) return [];
  const hCur = table.columns.length === 2 ? headerCurrency(table.columns[1]!) : null;
  const src = table.columns.length === 2 ? table.rows.filter((r) => !SUMMARY_RE.test(r[0] ?? "")) : [];
  if (src.length < 2) return [];
  const items: MoneyItem[] = [];
  for (const row of src) {
    const cell = row[1] ?? "";
    if (UNIT_RATE_HEADER_RE.test(cell)) return [];
    const parsed = parseCellNumber(cell), cur = parsed?.cur ?? hCur;
    if (!parsed || parsed.value <= 0 || !cur || (!cur.symbol && !cur.unit)) return [];
    items.push({ label: (row[0] ?? "").trim() || "Item", amount: round2(parsed.value), symbol: cur.symbol, unit: cur.unit });
  }
  return items.slice(0, 8);
}

function computeTableKpis(columns: readonly string[], rows: readonly (readonly string[])[], lang: Lang): [string, string][] {
  const nonSum = rows.filter((r) => !SUMMARY_RE.test(r[0] ?? "")), data = nonSum.length >= 1 ? nonSum : rows;
  const cols = columns.map((col, idx) => {
    const cells = idx === 0 ? [] : data.map((r) => (r[idx] ?? "").trim()).filter(Boolean), parsed = cells.map(parseCellNumber);
    if (!cells.length || parsed.some((p) => p === null)) return null;
    const cur = headerCurrency(col) ?? parsed.find((p) => p!.cur)?.cur ?? null;
    const label = col.replace(/\s*\((?:€|\$|£|¥|EUR|USD|GBP|JPY)\)\s*/gi, " ").replace(/\s+/g, " ").trim() || col.trim();
    if (!cur && NON_SUM_COL_RE.test(label)) return null;
    const nums = parsed.map((p) => p!.value), signed = DELTA_COL_RE.test(col) || nums.some((v) => v < 0) || cells.some((c) => /^\s*[+-]\d/.test(c));
    return { label, sum: round2(nums.reduce((a, b) => a + b, 0)), cur, signed };
  });
  const tableCur = cols.find((m) => m?.cur)?.cur ?? null;
  const kpis: [string, string][] = cols.flatMap((m): [string, string][] => {
    if (!m) return [];
    const cur = m.cur ?? (m.signed ? tableCur : null);
    return [[m.label, fmtMoney(m.sum, cur?.symbol ?? "", cur?.unit ?? "", lang, m.signed)]];
  });
  if (kpis.length === 1) kpis.push([lang === "fr" ? "Lignes" : "Rows", `${data.length}`]);
  return kpis.slice(0, 3);
}

export function buildBudget(title: string, items: readonly MoneyItem[], lang: Lang, kpisExtra?: readonly [string, string][]): string {
  const fr = lang === "fr", sym = items[0]!.symbol, unit = items[0]!.unit, tones = ["signal", "positive", "warning", "neutral"] as const;
  const slices = items.slice(0, 8), total = round2(slices.reduce((s, it) => s + it.amount, 0));
  const kpis: readonly [string, string][] = kpisExtra ?? [
    ["Total", fmtMoney(total, sym, unit, lang)],
    [fr ? "Postes" : "Lines", `${slices.length}`],
    [fr ? "Principal" : "Largest", fmtMoney(Math.max(...slices.map((it) => it.amount)), sym, unit, lang)],
  ];
  return [
    "root = Surface([head, kpis, split])",
    ...slices.map((it, i) => `$s${i} = ${total > 0 ? round2((it.amount / total) * 100) : round2(100 / slices.length)}`),
    `head = SurfaceHeader(${q(title, 48)}, ${q(`${slices.length} ${fr ? "postes" : "items"}`)})`,
    ...kpiLines(kpis),
    `split = BudgetSplit(${q(fr ? "Répartition" : "Breakdown")}, ${total}, ${q(unit)}, [${slices.map((_, i) => `b${i}`).join(", ")}], ${q(sym)})`,
    ...slices.map((it, i) => `b${i} = BudgetSlice(${q(`s${i}`)}, ${q(it.label, 42)}, $s${i}, null, ${q(tones[i % tones.length]!)}, ${it.amount})`),
  ].join("\n");
}

export function buildTable(headTitle: string, tblTitle: string, columns: readonly string[], rows: readonly (readonly string[])[], lang: Lang): string {
  const kpis = computeTableKpis(columns, rows, lang);
  return [
    `root = Surface([${kpis.length ? "head, kpis, tbl" : "head, tbl"}])`,
    '$sel = ""',
    `head = SurfaceHeader(${q(headTitle, 52)}, ${q(`${rows.length} ${lang === "fr" ? "lignes" : "rows"}`)})`,
    ...(kpis.length ? kpiLines(kpis) : []),
    `tbl = DataTable(${q(tblTitle, 42)}, [${columns.map((c) => q(c, 28)).join(", ")}], [${rows.map((_, i) => `row${i}`).join(", ")}], $sel)`,
    ...rows.map((cells, i) => `row${i} = TableRow(${q(`row${i}`)}, [${cells.map((c) => q(c, 56)).join(", ")}])`),
  ].join("\n");
}

function splitTableLine(line: string, sep: string): string[] {
  if (sep === ",") return line.replace(/(\d),(\d{1,2})(?!\d)/g, "$1\u0001$2").split(",").map((c) => c.replace(/\u0001/g, ",").trim());
  const cells = line.split(sep).map((c) => c.trim());
  if (sep === "|") { if (cells[0] === "") cells.shift(); if (cells.at(-1) === "") cells.pop(); }
  else if (sep === ";") while (cells.at(-1) === "") cells.pop();
  return cells;
}

function isCommaProse(aligned: readonly (readonly string[])[]): boolean {
  const cells = aligned.flat().filter(Boolean), n = Math.max(1, cells.length);
  const avgLen = cells.reduce((s, c) => s + c.length, 0) / n, avgWords = cells.reduce((s, c) => s + c.split(/\s+/).length, 0) / n;
  const isSent = (r: readonly string[]): boolean => /[.!?]$/.test(r[r.length - 1] ?? "");
  return avgLen > 48 || avgWords >= 3.5 || cells.some((c) => /[.!?]\s+\p{Lu}/u.test(c))
    || (aligned.filter(isSent).length >= Math.ceil(aligned.length / 2) && (isSent(aligned[0]!) || avgWords >= 3));
}

const isMdSepRow = (cells: readonly string[]): boolean =>
  cells.length >= 2 && cells.every((c) => c === "" || /^:?-{2,}:?$/.test(c)) && cells.some((c) => /-{2,}/.test(c));

export function parseDelimitedTable(lines: readonly string[], seps: readonly string[] = ["\t", "|", ";", ","]): ParsedTable | null {
  const nonEmpty = lines.filter((l) => l.trim().length > 0).length;
  for (const sep of seps) {
    if (sep === "," && lines.some((l) => BULLET_LINE_RE.test(l))) continue;
    const parsed = lines.map((l) => splitTableLine(l, sep)).filter((c) => c.length >= 2 && c.length <= 5 && c.some(Boolean) && (sep !== "|" || !isMdSepRow(c)));
    if (parsed.length < 2) continue;
    const widths = new Map<number, number>();
    for (const r of parsed) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const width = [...widths.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
    const aligned = parsed.flatMap((r): string[][] => {
      if (r.length === width) return [r];
      if (width >= 3 && r.length === width - 1 && (sep !== "," || SUMMARY_RE.test(r[0] ?? ""))) return [[...r, ""]];
      if (sep !== "," && width >= 3 && r.length >= 2 && r.length < width && SUMMARY_RE.test(r[0] ?? "")) {
        return [[...r, ...Array<string>(width - r.length).fill("")]];
      }
      return [];
    });
    if (aligned.length < 2 || (sep === "," && (aligned.length * 100 < nonEmpty * 65 || isCommaProse(aligned)))) continue;
    const isHeadCell = (cell: string, i: number): boolean => {
      const t = cell.trim();
      if (!t) return true;
      if (i > 0 && YEAR_CELL_RE.test(t) && aligned.slice(1).some((r) => !YEAR_CELL_RE.test((r[i] ?? "").trim()))) return true;
      return !PURE_NUM_CELL_RE.test(t) && parseCellNumber(t) === null && !LEADING_NUM_RE.test(t);
    };
    const hasHead = aligned[0]!.some(Boolean) && aligned[0]!.every((cell, i) => isHeadCell(cell, i));
    const columns = hasHead ? aligned[0]!.map((c, i) => c || `Col ${i + 1}`) : Array.from({ length: width }, (_, i) => `Col ${i + 1}`);
    const rows = (hasHead ? aligned.slice(1) : aligned).slice(0, 14);
    const nonEmptyCols = Array.from({ length: width }, (_, col) => rows.some((r) => (r[col] ?? "") !== "")).filter(Boolean).length;
    if (rows.length >= 1 && nonEmptyCols >= 2) return { columns, rows };
  }
  return null;
}

export const extractTable = (lines: readonly string[], blocks?: readonly LassoExtractedBlock[], seps?: readonly string[]): ParsedTable | null =>
  parseDelimitedTable(lines, seps) ?? (() => { const bl = reconstructBandLines(blocks); return bl ? parseDelimitedTable(bl, seps) : null; })();

export const hasNumericNonYearCol = (table: ParsedTable): boolean =>
  table.columns.slice(1).some((col, idx) => {
    const cells = table.rows.map((r) => (r[idx + 1] ?? "").trim()).filter(Boolean);
    return cells.length >= 1 && cells.every((c) => parseCellNumber(c) !== null)
      && (headerCurrency(col) !== null || cells.some((c) => !YEAR_CELL_RE.test(c)));
  });
