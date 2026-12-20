/** 100% generic structural OpenUI Lang 1.0 extractor for offline / zero-API-key "Tracé" captures. */
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { stripInvisibleChars } from "./lassoPrivacy";
import type { LassoExtractedBlock, LassoRect, LassoRegionCapture, LassoRegionTuple } from "./lassoTypes";

type Lang = "fr" | "en";
interface Cur { readonly symbol: string; readonly unit: string }
interface MoneyItem extends Cur { readonly label: string; readonly amount: number }
interface AttrPair { readonly key: string; readonly raw: string; readonly num: number | null }
interface ParsedTable { readonly columns: string[]; readonly rows: string[][] }
const SUMMARY_RE = /^(?:total|grand\s*total|sous[- ]?total|subtotal|somme|sum|solde|balance|ttc|ht)\b/i;
const LOWER_BETTER_RE = /\b(?:price|cost|fee|rent|latency|delay|time|weight|prix|co[ûu]t|loyer|frais|latence|d[ée]lai|temps|poids)\b/i;
const MONEY_RE = /(?:(€|EUR|\$|USD|£|GBP|¥|JPY)\s*(\d[\d\s\u00a0\u202f.,]*\d|\d))|(?:(\d[\d\s\u00a0\u202f.,]*\d|\d)\s*(€|EUR|euros?|\$|USD|dollars?|£|GBP|¥|JPY))/i;
const HEADER_CUR_RE = /(€|\$|£|¥)|\b(EUR|USD|GBP|JPY)\b/i;
const DELTA_COL_RE = /(?:^|[^\p{L}])(?:[ée]cart|delta|diff(?:[ée]rence)?|var(?:iance)?|change|solde|balance)(?:$|[^\p{L}])/iu;
const NON_SUM_COL_RE = /^(?:year|ann[ée]e|id|#|rank|rang|code|index)$/i, PURE_NUM_RE = /^[+-]?\d[\d\s\u00a0\u202f.,]*$/;
const PURE_NUM_CELL_RE = /^[\s+\-−€$£¥0-9.,%]+$/, YEAR_CELL_RE = /^(?:19|20)\d{2}$/;
const BULLET_LINE_RE = /^(?:[-•*☐☑✓✗]\s|\[\s?[xX]?\]\s|\d+[.)]\s)/;
const CELL_CUR_STRIP_RE = /(?:€|\$|£|¥|\b(?:EUR|USD|GBP|JPY|euros?|dollars?)\b)/gi, RATE_RE = /(\d+(?:[.,]\d+)?)\s*%/;
const ISO_DATE_RE = /\b(20\d{2}-\d{2}-\d{2})\b/, DMY_DATE_RE = /\b([0-3]?\d)\/([01]?\d)\/(20\d{2})\b/;
const CLOCK_RE = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/, DURATION_RE = /\b(\d{1,2})\s*(?:min(?:utes?)?|mn)\b/i;
const TRAVEL_RE = /\b(?:walk|bike|bus|car|train|flight|depart|departure|meeting|rdv|trajet|gare|a[ée]roport|pied|v[ée]lo|voiture|d[ée]part)\b/i;
const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, janv: 1, janvier: 1, january: 1, feb: 2, fev: 2, fevr: 2, fevrier: 2, february: 2, mar: 3, mars: 3, march: 3, apr: 4, avr: 4, avril: 4, april: 4, may: 5, mai: 5, jun: 6, juin: 6, june: 6,
  jul: 7, juil: 7, juillet: 7, july: 7, aug: 8, aout: 8, august: 8, sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10, nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12,
};

const q = (raw: string, max = 72): string => JSON.stringify(stripInvisibleChars(raw).replace(/\s+/g, " ").trim().slice(0, max));
const round2 = (n: number): number => Math.round(n * 100) / 100;
const cleanBlockText = (raw: string): string => stripInvisibleChars(raw).replace(/^\[b\d+\]\s*/i, "").trim();
const regionHeading = (r: LassoRegionCapture, lines: readonly string[], fb: string): string => stripInvisibleChars(r.windowMeta?.title || lines[0] || r.windowMeta?.app || fb).replace(/^[-•*#\s]+/, "").replace(/\s+/g, " ").trim().slice(0, 42) || fb;
const kpiLines = (kpis: readonly [string, string][]): string[] => [`kpis = MetricStrip([${kpis.map((_, i) => `m${i}`).join(", ")}])`, ...kpis.map(([k, v], i) => `m${i} = MetricTile(${q(k, 28)}, ${q(v, 36)})`)];
const headerCurrency = (header: string): Cur | null => { const m = HEADER_CUR_RE.exec(header); return m ? normCurrency((m[1] ?? m[2])!) : null; };

function parseNum(raw: string): number | null {
  let s = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (!s) return null;
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = /^[+-]?\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const normCurrency = (raw: string): Cur => {
  const c = raw.trim().toLowerCase();
  return c === "€" || c.startsWith("eur") ? { symbol: "€", unit: "" } : c === "$" || c.startsWith("usd") || c.startsWith("dol") ? { symbol: "$", unit: "" } : c === "£" || c === "gbp" ? { symbol: "£", unit: "" } : c === "¥" || c === "jpy" ? { symbol: "¥", unit: "" } : { symbol: "", unit: raw.trim().toUpperCase() };
};
const fmtMoney = (n: number, sym: string, unit: string, lang: Lang, signed = false): string => {
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "", abs = Math.abs(n);
  const str = abs.toFixed(Math.round(abs * 100) % 100 !== 0 ? 2 : 0).replace(".", lang === "fr" ? "," : ".");
  return sym === "$" ? `${sign}$${str}` : sym ? (lang === "fr" ? `${sign}${str} ${sym}` : `${sign}${sym}${str}`) : unit ? `${sign}${str} ${unit}` : `${sign}${str}`;
};

function reconstructBandLines(blocks?: readonly LassoExtractedBlock[]): string[] | null {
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
function regionLines(region: LassoRegionCapture): string[] {
  const base = region.textBlocks.flatMap((blk) => {
    if (blk.private) return [];
    const cleaned = cleanBlockText(blk.text);
    return !cleaned || /^\[champ priv/i.test(cleaned) ? [] : cleaned.split(/\r?\n/).map((p) => p.replace(/[^\S\t]+/g, " ").replace(/ *\t */g, "\t").trim()).filter(Boolean);
  });
  return base.some((l) => l.includes("\t")) ? base : (reconstructBandLines(region.textBlocks) ?? base);
}

function extractMoneyItems(lines: readonly string[]): MoneyItem[] {
  const raw = lines.flatMap((line): MoneyItem[] => {
    const m = MONEY_RE.exec(line);
    if (!m) return [];
    const amount = parseNum(m[2] ?? m[3] ?? ""), curRaw = m[1] ?? m[4] ?? "";
    if (amount === null || amount <= 0 || !curRaw) return [];
    const { symbol, unit } = normCurrency(curRaw), label = line.replace(m[0], "").replace(/^[\s\-•*:|]+|[\s\-•*:|]+$/g, "").replace(/\s+/g, " ").trim();
    return [{ label: label || "Item", amount: round2(amount), symbol, unit }];
  });
  if (!raw.length) return [];
  const counts = new Map<string, number>();
  for (const it of raw) counts.set(`${it.symbol}|${it.unit}`, (counts.get(`${it.symbol}|${it.unit}`) ?? 0) + 1);
  const dom = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0], same = raw.filter((it) => `${it.symbol}|${it.unit}` === dom), nonSum = same.filter((it) => !SUMMARY_RE.test(it.label));
  return (nonSum.length >= 2 ? nonSum : same).slice(0, 8);
}
function parseCellNumber(raw: string): { value: number; cur: Cur | null } | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%")) return null;
  const cm = MONEY_RE.exec(trimmed), bare = trimmed.replace(CELL_CUR_STRIP_RE, "").trim(), value = PURE_NUM_RE.test(bare) ? parseNum(bare) : null;
  return value === null ? null : { value, cur: cm ? normCurrency((cm[1] ?? cm[4])!) : null };
}
function extractTableMoneyItems(table: ParsedTable): MoneyItem[] {
  const hCur = table.columns.length === 2 ? headerCurrency(table.columns[1]!) : null, src = table.columns.length === 2 ? table.rows.filter((r) => !SUMMARY_RE.test(r[0] ?? "")) : [], items: MoneyItem[] = [];
  if (src.length < 2) return [];
  for (const row of src) {
    const parsed = parseCellNumber(row[1] ?? ""), cur = parsed?.cur ?? hCur;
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
  const kpis: [string, string][] = cols.flatMap((m): [string, string][] => { if (!m) return []; const cur = m.cur ?? (m.signed ? tableCur : null); return [[m.label, fmtMoney(m.sum, cur?.symbol ?? "", cur?.unit ?? "", lang, m.signed)]]; });
  if (kpis.length === 1) kpis.push([lang === "fr" ? "Lignes" : "Rows", `${data.length}`]);
  return kpis.slice(0, 3);
}

function buildBudget(title: string, items: readonly MoneyItem[], lang: Lang, kpisExtra?: readonly [string, string][]): string {
  const fr = lang === "fr", sym = items[0]!.symbol, unit = items[0]!.unit, tones = ["signal", "positive", "warning", "neutral"] as const;
  const slices = items.slice(0, 8), total = round2(slices.reduce((s, it) => s + it.amount, 0));
  const kpis: readonly [string, string][] = kpisExtra ?? [["Total", fmtMoney(total, sym, unit, lang)], [fr ? "Postes" : "Lines", `${slices.length}`], [fr ? "Principal" : "Largest", fmtMoney(Math.max(...slices.map((it) => it.amount)), sym, unit, lang)]];
  return ["root = Surface([head, kpis, split])", ...slices.map((it, i) => `$s${i} = ${total > 0 ? round2((it.amount / total) * 100) : round2(100 / slices.length)}`), `head = SurfaceHeader(${q(title, 48)}, ${q(`${slices.length} ${fr ? "postes" : "items"}`)})`, ...kpiLines(kpis), `split = BudgetSplit(${q(fr ? "Répartition" : "Breakdown")}, ${total}, ${q(unit)}, [${slices.map((_, i) => `b${i}`).join(", ")}], ${q(sym)})`, ...slices.map((it, i) => `b${i} = BudgetSlice(${q(`s${i}`)}, ${q(it.label, 42)}, $s${i}, null, ${q(tones[i % tones.length]!)}, ${it.amount})`)].join("\n");
}
function buildTable(headTitle: string, tblTitle: string, columns: readonly string[], rows: readonly (readonly string[])[], lang: Lang): string {
  const kpis = computeTableKpis(columns, rows, lang);
  return [`root = Surface([${kpis.length ? "head, kpis, tbl" : "head, tbl"}])`, '$sel = ""', `head = SurfaceHeader(${q(headTitle, 52)}, ${q(`${rows.length} ${lang === "fr" ? "lignes" : "rows"}`)})`, ...(kpis.length ? kpiLines(kpis) : []), `tbl = DataTable(${q(tblTitle, 42)}, [${columns.map((c) => q(c, 28)).join(", ")}], [${rows.map((_, i) => `row${i}`).join(", ")}], $sel)`, ...rows.map((cells, i) => `row${i} = TableRow(${q(`row${i}`)}, [${cells.map((c) => q(c, 56)).join(", ")}])`)].join("\n");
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
  return avgLen > 48 || avgWords >= 3.5 || cells.some((c) => /[.!?]\s+\p{Lu}/u.test(c)) || (aligned.filter(isSent).length >= Math.ceil(aligned.length / 2) && (isSent(aligned[0]!) || avgWords >= 3));
}
function parseDelimitedTable(lines: readonly string[], seps: readonly string[] = ["\t", "|", ";", ","]): ParsedTable | null {
  const nonEmpty = lines.filter((l) => l.trim().length > 0).length;
  for (const sep of seps) {
    if (sep === "," && lines.some((l) => BULLET_LINE_RE.test(l))) continue;
    const parsed = lines.map((l) => splitTableLine(l, sep)).filter((c) => c.length >= 2 && c.length <= 5 && c.some(Boolean));
    if (parsed.length < 2) continue;
    const widths = new Map<number, number>();
    for (const r of parsed) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const width = [...widths.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0], aligned = parsed.filter((r) => r.length === width);
    if (aligned.length < 2 || (sep === "," && (aligned.length * 100 < nonEmpty * 65 || isCommaProse(aligned)))) continue;
    const isHeadCell = (cell: string, i: number): boolean => (!PURE_NUM_CELL_RE.test(cell) && parseCellNumber(cell) === null) || (i > 0 && YEAR_CELL_RE.test(cell) && aligned.slice(1).some((r) => !YEAR_CELL_RE.test(r[i] ?? "")));
    const hasHead = aligned[0]!.some(Boolean) && aligned[0]!.every((cell, i) => isHeadCell(cell, i));
    const columns = hasHead ? aligned[0]!.map((c, i) => c || `Col ${i + 1}`) : Array.from({ length: width }, (_, i) => `Col ${i + 1}`);
    const rows = (hasHead ? aligned.slice(1) : aligned).slice(0, 14);
    const nonEmptyCols = Array.from({ length: width }, (_, col) => rows.some((r) => (r[col] ?? "") !== "")).filter(Boolean).length;
    if (rows.length >= 1 && nonEmptyCols >= 2) return { columns, rows };
  }
  return null;
}
const extractTable = (lines: readonly string[], blocks?: readonly LassoExtractedBlock[], seps?: readonly string[]): ParsedTable | null => parseDelimitedTable(lines, seps) ?? (() => { const bl = reconstructBandLines(blocks); return bl ? parseDelimitedTable(bl, seps) : null; })();
const hasNumericNonYearCol = (table: ParsedTable): boolean => table.columns.slice(1).some((col, idx) => { const cells = table.rows.map((r) => (r[idx + 1] ?? "").trim()).filter(Boolean); return cells.length >= 1 && cells.every((c) => parseCellNumber(c) !== null) && (headerCurrency(col) !== null || cells.some((c) => !YEAR_CELL_RE.test(c))); });
function extractIsoDate(line: string): string | null {
  const iso = ISO_DATE_RE.exec(line); if (iso) return iso[1]!;
  const dmy = DMY_DATE_RE.exec(line);
  if (dmy && Number(dmy[2]) >= 1 && Number(dmy[2]) <= 12 && Number(dmy[1]) >= 1 && Number(dmy[1]) <= 31) return `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
  const norm = line.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const d = /\b([0-3]?\d)(?:er|st|nd|rd|th)?\s+([a-z]{3,10})\.?\s+(20\d{2})\b/.exec(norm);
  if (d && MONTHS[d[2]!]) return `${d[3]}-${String(MONTHS[d[2]!]!).padStart(2, "0")}-${d[1]!.padStart(2, "0")}`;
  const m = /\b([a-z]{3,10})\.?\s+([0-3]?\d)(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(norm);
  return m && MONTHS[m[1]!] ? `${m[3]}-${String(MONTHS[m[1]!]!).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` : null;
}

function buildTime(title: string, lines: readonly string[], lang: Lang): string | null {
  const fr = lang === "fr";
  const dated = lines.flatMap((line) => { const date = extractIsoDate(line); return date ? [{ label: line.replace(ISO_DATE_RE, "").replace(DMY_DATE_RE, "").replace(/^[\s\-•*:|]+|[\s\-•*:|]+$/g, "").trim() || (fr ? "Jalon" : "Milestone"), date, phase: date.slice(0, 7) }] : []; });
  if (dated.length >= 2) {
    const items = dated.slice(0, 8);
    return ["root = Surface([head, board])", '$filter = "All"', ...items.map((_, i) => `$d${i} = false`), `head = SurfaceHeader(${q(title, 48)}, ${q(`${items.length} ${fr ? "jalons" : "milestones"}`)})`, `board = TimelineBoard(${q(fr ? "Calendrier" : "Timeline")}, $filter, [${items.map((_, i) => `t${i}`).join(", ")}])`, ...items.map((it, i) => `t${i} = TimelineItem(${q(`t${i}`)}, ${q(it.phase)}, ${q(it.label, 56)}, ${q(it.date)}, $d${i})`)].join("\n");
  }
  if (dated.length === 1) return `root = Surface([cd])\n$st = ""\ncd = CountdownBlock([${q(`${dated[0]!.label.replace(/:/g, " -").slice(0, 28) || (fr ? "Échéance" : "Deadline")}:${dated[0]!.date}`, 44)}], $st, ${q(lang)})`;
  const joined = lines.join(" "), clock = CLOCK_RE.exec(joined), dur = DURATION_RE.exec(joined);
  if (clock && TRAVEL_RE.test(joined)) {
    const mode = /\b(?:pied|walk)\b/i.test(joined) ? "walk" : /\b(?:v[ée]lo|bike)\b/i.test(joined) ? "bike" : /\b(?:voiture|car)\b/i.test(joined) ? "car" : "bus";
    return `root = Surface([lw])\n$st = ""\nlw = LeaveWhen(${q(title, 36)}, ${q(`${clock[1]!.padStart(2, "0")}:${clock[2]}`)}, ${q(mode)}, 10, $st, ${q(lang)})`;
  }
  return dur && lines.length <= 3 ? `root = Surface([kt])\n$st = ""\nkt = KitchenTimer(${q(title, 30)}, ${Math.min(60, Math.max(1, Number(dur[1])))}, $st, ${q(lang)})` : null;
}
const extractAttrs = (lines: readonly string[]): AttrPair[] => lines.flatMap((line) => {
  const m = /^([^:|\t]{2,32})\s*[:|\t]\s*(.+)$/.exec(line), raw = m?.[2]?.trim() ?? "", numMatch = raw ? /-?\d[\d\s\u00a0.,]*/.exec(raw) : null;
  return m ? [{ key: m[1]!.replace(/^[-•*\s]+/, "").trim(), raw, num: numMatch ? parseNum(numMatch[0]) : null }] : [];
});
function buildDouble(r1: LassoRegionCapture, r2: LassoRegionCapture, lang: Lang): string {
  const fr = lang === "fr", l1 = regionLines(r1), l2 = regionLines(r2);
  if (!l1.length || !l2.length) return !l1.length && !l2.length ? buildFallback(lang) : l1.length ? buildSingle(r1, l1, lang) : buildSingle(r2, l2, lang);
  const name1 = regionHeading(r1, l1, fr ? "Zone 1" : "Region 1"), raw2 = regionHeading(r2, l2, fr ? "Zone 2" : "Region 2");
  const name2 = raw2 === name1 ? `${raw2} (2)` : raw2, a1 = extractAttrs(l1), a2 = extractAttrs(l2), seen = new Set<string>();
  const shared = a1.filter((x) => { const lo = x.key.toLowerCase(); if (seen.has(lo) || !a2.some((y) => y.key.toLowerCase() === lo)) return false; seen.add(lo); return true; }).slice(0, 4);
  if (shared.length >= 2 && shared.some((s) => !MONEY_RE.test(s.raw))) {
    const findAttr = (list: readonly AttrPair[], key?: string) => (key ? list.find((x) => x.key.toLowerCase() === key.toLowerCase()) : undefined);
    const crits = shared.map((s) => s.key), wBase = Math.floor(100 / crits.length), weights = crits.map((_, i) => (i === 0 ? 100 - wBase * (crits.length - 1) : wBase));
    const sc1: number[] = [], sc2: number[] = [];
    for (const key of crits) {
      const p1 = findAttr(a1, key)!, p2 = findAttr(a2, key)!;
      if (p1.num !== null && p2.num !== null && (p1.num !== 0 || p2.num !== 0)) {
        const hi = Math.max(Math.abs(p1.num), Math.abs(p2.num), 1), inv = LOWER_BETTER_RE.test(key);
        sc1.push(Math.min(95, Math.max(20, inv ? 110 - Math.round((p1.num / hi) * 85) : Math.round((p1.num / hi) * 85))));
        sc2.push(Math.min(95, Math.max(20, inv ? 110 - Math.round((p2.num / hi) * 85) : Math.round((p2.num / hi) * 85))));
      } else { sc1.push(50); sc2.push(50); }
    }
    const p10 = findAttr(a1, crits[0])!, p11 = findAttr(a1, crits[1]), p20 = findAttr(a2, crits[0])!, p21 = findAttr(a2, crits[1]);
    return [
      "root = Surface([head, board])", '$pick = ""', ...weights.map((w, i) => `$w${i} = ${w}`),
      `head = SurfaceHeader(${q(`${name1} vs ${name2}`, 56)}, "2 options")`,
      `board = WeightedMatrix(${q(fr ? "Comparatif croisé" : "Cross comparison")}, $pick, [${crits.map((_, i) => `c${i}`).join(", ")}], [o0, o1])`,
      ...crits.map((c, i) => `c${i} = MatrixCriterion(${q(`c${i}`)}, ${q(c, 32)}, $w${i})`),
      `o0 = MatrixCandidate("opt0", ${q(name1, 36)}, ${q(p10.raw, 36)}, [${sc1.join(", ")}], ${q(`${crits[0]}: ${p10.raw}`, 48)}, ${q(p11 ? `${crits[1]}: ${p11.raw}` : "", 48)}, "", @Set($pick, "opt0"))`,
      `o1 = MatrixCandidate("opt1", ${q(name2, 36)}, ${q(p20.raw, 36)}, [${sc2.join(", ")}], ${q(`${crits[0]}: ${p20.raw}`, 48)}, ${q(p21 ? `${crits[1]}: ${p21.raw}` : "", 48)}, "", @Set($pick, "opt1"))`,
    ].join("\n");
  }
  const regionMoney = (l: readonly string[], r: LassoRegionCapture): MoneyItem[] => { const m = extractMoneyItems(l); if (m.length) return m; const t = extractTable(l, r.textBlocks); return t ? extractTableMoneyItems(t) : []; };
  const m1 = regionMoney(l1, r1), m2 = regionMoney(l2, r2);
  if (m1.length > 0 && m2.length > 0 && m1[0]!.symbol === m2[0]!.symbol && m1[0]!.unit === m2[0]!.unit) {
    const s1 = round2(m1.reduce((a, b) => a + b.amount, 0)), s2 = round2(m2.reduce((a, b) => a + b.amount, 0)), sym = m1[0]!.symbol, unit = m1[0]!.unit;
    return buildBudget(`${name1} + ${name2}`, [...m1.slice(0, 4), ...m2.slice(0, 4)], lang, [[name1.slice(0, 20), fmtMoney(s1, sym, unit, lang)], [name2.slice(0, 20), fmtMoney(s2, sym, unit, lang)], [fr ? "Combiné" : "Combined", fmtMoney(round2(s1 + s2), sym, unit, lang)]]);
  }
  const rows = [...l1.slice(0, 6).map((l) => [name1.slice(0, 22), l.slice(0, 56)]), ...l2.slice(0, 6).map((l) => [name2.slice(0, 22), l.slice(0, 56)])];
  return buildTable(`${name1} × ${name2}`, fr ? "Synthèse croisée" : "Cross summary", fr ? ["Zone", "Élément"] : ["Region", "Item"], rows, lang);
}

const emitTableOrBudget = (title: string, t: ParsedTable, lang: Lang): string => { const tm = extractTableMoneyItems(t); return tm.length >= 2 ? buildBudget(title, tm, lang) : buildTable(title, lang === "fr" ? "Tableau" : "Table", t.columns, t.rows, lang); };
function buildSingle(region: LassoRegionCapture, lines: readonly string[], lang: Lang): string {
  const fr = lang === "fr";
  if (!lines.length) return buildFallback(lang);
  const title = regionHeading(region, lines, fr ? "Zone capturée" : "Captured region"), strongTable = extractTable(lines, region.textBlocks, ["\t", "|", ";"]);
  if (strongTable && strongTable.columns.length >= 3) return buildTable(title, fr ? "Tableau" : "Table", strongTable.columns, strongTable.rows, lang);
  const csvTable = strongTable ? null : parseDelimitedTable(lines, [","]);
  if (csvTable && csvTable.columns.length >= 3 && hasNumericNonYearCol(csvTable)) return buildTable(title, fr ? "Tableau" : "Table", csvTable.columns, csvTable.rows, lang);
  const money = extractMoneyItems(lines);
  if (money.length >= 2) return buildBudget(title, money, lang);
  if (strongTable) return emitTableOrBudget(title, strongTable, lang);
  const timeProg = buildTime(title, lines, lang);
  if (timeProg) return timeProg;
  if (csvTable) return emitTableOrBudget(title, csvTable, lang);
  const rateMatch = RATE_RE.exec(lines.join(" "));
  if (money.length === 1 && rateMatch) {
    const rate = parseNum(rateMatch[1]!);
    if (rate !== null && rate > 0 && rate < 100) {
      const base = money[0]!, part = round2((base.amount * rate) / 100), rest = round2(base.amount - part);
      return buildBudget(title, [{ ...base, label: `${fr ? "Part" : "Share"} (${rate}%)`, amount: part }, { ...base, label: `${fr ? "Solde" : "Remainder"} (${round2(100 - rate)}%)`, amount: rest }], lang);
    }
  }
  const short = lines.filter((l) => l.length <= 120), hasBullet = short.some((l) => BULLET_LINE_RE.test(l));
  const isProse = !hasBullet && lines.filter((l) => (/[.!?]$/.test(l) && l.split(/\s+/).length >= 6) || (l.length > 72 && l.split(/\s+/).length >= 10)).length >= Math.ceil(lines.length / 2);
  if (!isProse && short.length >= 2 && (hasBullet || short.length >= 3)) {
    const items = short.slice(0, 10).map((l) => l.replace(/^(?:[-•*☐☑✓✗]\s*|\[\s?[xX]?\]\s*|\d+[.)]\s*)/, "").trim()).filter(Boolean);
    if (items.length >= 2 && items.filter((t) => /[A-Za-zÀ-ÿ]{2,}/.test(t)).length >= Math.ceil(items.length / 2)) {
      return ["root = Surface([head, list])", ...items.map((_, i) => `$c${i} = false`), `head = SurfaceHeader(${q(title, 48)}, ${q(`${items.length} ${fr ? "points" : "items"}`)})`, `list = ChecklistBoard(${q(fr ? "Actions" : "Checklist")}, [${items.map((_, i) => `i${i}`).join(", ")}])`, ...items.map((txt, i) => `i${i} = CheckItem(${q(`i${i}`)}, ${q(txt, 68)}, $c${i})`)].join("\n");
    }
  }
  if (lines.join(" ").trim().length >= 12) {
    const wrapped: string[] = [];
    for (const line of lines.slice(0, 10)) {
      let cur = "";
      for (const w of line.split(/\s+/)) { if (cur && cur.length + w.length + 1 > 38) { wrapped.push(cur); cur = w.slice(0, 38); } else cur = cur ? `${cur} ${w}` : w.slice(0, 38); }
      if (cur) wrapped.push(cur);
    }
    return `root = Surface([nb])\n$nb = ""\nnb = NotebookBoard(${q(title, 36)}, "lined", [${wrapped.slice(0, 12).map((l) => q(l, 40)).join(", ")}], $nb, ${q(lang)})`;
  }
  return buildFallback(lang);
}
const buildFallback = (lang: Lang): string =>
  `root = Surface([fb])\nfb = OutilFallback(${q(lang === "fr" ? "Aucun texte extractible" : "No extractable text")}, ${q(lang === "fr" ? "Zone purement visuelle hors ligne. Active une clé IA Vision dans Réglages pour l'analyser." : "Visual-only region offline. Add a Vision AI key in Settings to analyze it.", 110)}, ${q(lang)})`;
/** Generates a validated OpenUI Lang 1.0 program directly from 1 or 2 captured regions offline. */
export function extractLassoLocalOpenUi(regions: LassoRegionTuple, lang: Lang = "fr"): string {
  const raw = regions.length === 2 ? buildDouble(regions[0], regions[1], lang) : buildSingle(regions[0], regionLines(regions[0]), lang);
  const sanitized = sanitizeOpenUiLiterals(raw).code;
  return validateOpenUiProgram(sanitized).ok ? sanitized : buildFallback(lang);
}
