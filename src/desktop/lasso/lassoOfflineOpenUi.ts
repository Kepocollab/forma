/** 100% generic structural OpenUI Lang 1.0 extractor for offline / zero-API-key "Tracé" captures. */
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import {
  buildBudget, buildTable, BULLET_LINE_RE, DMY_DATE_RE, extractCardHeading,
  extractMoneyItems, extractSingleOfferPrice, extractTable, extractTableMoneyItems, fmtMoney, hasNumericNonYearCol,
  ISO_DATE_RE, kpiLines, MONEY_RE, parseCellNumber, parseDelimitedTable, parseNum, q, RATE_RE, regionHeading,
  regionLines, round2, UNIT_RATE_HEADER_RE, type Lang, type MoneyItem, type ParsedTable,
} from "./lassoOfflineTable";
import {
  buildBenchmarkScatterCanvas, buildClauseExcerptCanvas, buildDimensionsCanvas, buildErrorFlowCanvas,
  buildForeignTranslateCanvas, buildPriceCardAxisCompare, buildSharedOfferAxisCompare, buildTripAxisCompareCanvas,
  buildUnitTranslateCanvas, buildWordGlossCanvas,
} from "./lassoOfflineCanvas";
import { stripInvisibleChars } from "./lassoPrivacy";
import type { LassoRegionCapture, LassoRegionTuple } from "./lassoTypes";

interface AttrPair { readonly key: string; readonly raw: string; readonly num: number | null }
const LOWER_BETTER_RE = /\b(?:price|cost|fee|rent|latency|delay|time|weight|prix|co[ûu]t|loyer|frais|latence|d[ée]lai|temps|poids)\b/i;
const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, janv: 1, janvier: 1, january: 1, feb: 2, fev: 2, fevr: 2, fevrier: 2, february: 2, mar: 3, mars: 3, march: 3, apr: 4, avr: 4, avril: 4, april: 4, may: 5, mai: 5, jun: 6, juin: 6, june: 6,
  jul: 7, juil: 7, juillet: 7, july: 7, aug: 8, aout: 8, august: 8, sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10, nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12,
};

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

const MONTH_DATE_RE = /\b(?:[0-3]?\d(?:er|st|nd|rd|th)?\s+[A-Za-zÀ-ÿ]{3,10}\.?\s+20\d{2}|[A-Za-zÀ-ÿ]{3,10}\.?\s+[0-3]?\d(?:st|nd|rd|th)?,?\s+20\d{2})\b/i;

function buildTime(title: string, lines: readonly string[], lang: Lang): string | null {
  const fr = lang === "fr";
  const dated = lines.flatMap((line) => { const date = extractIsoDate(line); return date ? [{ label: line.replace(ISO_DATE_RE, "").replace(DMY_DATE_RE, "").replace(MONTH_DATE_RE, "").replace(/^[\s\-•*:|,]+|[\s\-•*:|,]+$/g, "").trim() || (fr ? "Jalon" : "Milestone"), date, phase: date.slice(0, 7) }] : []; });
  if (dated.length >= 2) {
    const items = dated.slice(0, 8);
    return ["root = Surface([head, board])", '$filter = "All"', ...items.map((_, i) => `$d${i} = false`), `head = SurfaceHeader(${q(title, 48)}, ${q(`${items.length} ${fr ? "jalons" : "milestones"}`)})`, `board = TimelineBoard(${q(fr ? "Calendrier" : "Timeline")}, $filter, [${items.map((_, i) => `t${i}`).join(", ")}])`, ...items.map((it, i) => `t${i} = TimelineItem(${q(`t${i}`)}, ${q(it.phase)}, ${q(it.label, 56)}, ${q(it.date)}, $d${i})`)].join("\n");
  }
  if (dated.length === 1) {
    return ["root = Surface([head, kpis])", `head = SurfaceHeader(${q(title, 48)}, ${q(fr ? "Date" : "Date")})`, ...kpiLines([[dated[0]!.label.slice(0, 28) || (fr ? "Échéance" : "Deadline"), dated[0]!.date]])].join("\n");
  }
  return null;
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
    const isRateOffer = shared.some((s) => UNIT_RATE_HEADER_RE.test(s.raw) || UNIT_RATE_HEADER_RE.test(findAttr(a2, s.key)?.raw ?? ""));
    if (isRateOffer) {
      return buildSharedOfferAxisCompare(
        name1, name2,
        shared.map((s) => {
          const p1 = findAttr(a1, s.key)!, p2 = findAttr(a2, s.key)!;
          return { key: s.key, lRaw: p1.raw, rRaw: p2.raw, lNum: p1.num, rNum: p2.num };
        }),
        lang,
      );
    }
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
  const offer1 = extractSingleOfferPrice(l1, lang), offer2 = extractSingleOfferPrice(l2, lang);
  if (offer1 && offer2 && offer1.symbol === offer2.symbol && offer1.unit === offer2.unit) {
    const tripAxis = buildTripAxisCompareCanvas(name1, name2, l1, l2, offer1, offer2, lang);
    if (tripAxis) return tripAxis;
    if (l1.length >= 2 || l2.length >= 2) return buildPriceCardAxisCompare(name1, name2, l1, l2, offer1, offer2, lang);
  }
  const regionMoney = (l: readonly string[], r: LassoRegionCapture): MoneyItem[] => {
    const m = extractMoneyItems(l);
    if (m.length) return m;
    const t = extractTable(l, r.textBlocks);
    return t ? extractTableMoneyItems(t) : [];
  };
  const m1 = regionMoney(l1, r1), m2 = regionMoney(l2, r2);
  if (m1.length > 0 && m2.length > 0 && m1[0]!.symbol === m2[0]!.symbol && m1[0]!.unit === m2[0]!.unit) {
    const s1 = round2(m1.reduce((a, b) => a + b.amount, 0)), s2 = round2(m2.reduce((a, b) => a + b.amount, 0)), sym = m1[0]!.symbol, unit = m1[0]!.unit;
    return buildBudget(`${name1} + ${name2}`, [...m1.slice(0, 4), ...m2.slice(0, 4)], lang, [[name1.slice(0, 20), fmtMoney(s1, sym, unit, lang)], [name2.slice(0, 20), fmtMoney(s2, sym, unit, lang)], [fr ? "Combiné" : "Combined", fmtMoney(round2(s1 + s2), sym, unit, lang)]]);
  }
  const t1 = extractTable(l1, r1.textBlocks, ["\t", "|", ";"]), t2 = extractTable(l2, r2.textBlocks, ["\t", "|", ";"]);
  if (t1 && t2 && t1.columns.length === t2.columns.length) {
    return buildTable(`${name1} × ${name2}`, fr ? "Synthèse croisée" : "Cross summary", t1.columns, [...t1.rows, ...t2.rows].slice(0, 14), lang);
  }
  const rows = [...l1.slice(0, 6).map((l) => [name1.slice(0, 22), l.slice(0, 56)]), ...l2.slice(0, 6).map((l) => [name2.slice(0, 22), l.slice(0, 56)])];
  return buildTable(`${name1} × ${name2}`, fr ? "Synthèse croisée" : "Cross summary", fr ? ["Zone", "Élément"] : ["Region", "Item"], rows, lang);
}

function buildMicroCard(region: LassoRegionCapture, lines: readonly string[], lang: Lang): string {
  const fr = lang === "fr", rawVal = lines.join(" ").replace(/\s+/g, " ").trim();
  const isNum = parseCellNumber(rawVal) !== null || RATE_RE.test(rawVal) || MONEY_RE.test(rawVal);
  const metaTitle = stripInvisibleChars(region.windowMeta?.title || region.windowMeta?.app || "").replace(/\s+/g, " ").trim();
  const title = metaTitle && metaTitle !== rawVal
    ? metaTitle
    : (isNum ? (fr ? "Valeur capturée" : "Captured value") : (fr ? "Extrait capturé" : "Captured snippet"));
  const badge = region.textBlocks[0]?.role === "cell" ? (fr ? "Cellule" : "Cell") : (fr ? "1 bloc" : "1 block");
  const baseLabel = isNum ? (fr ? "Valeur" : "Value") : (fr ? "Extrait" : "Snippet");
  const label = baseLabel === title ? (isNum ? (fr ? "Montant" : "Figure") : (fr ? "Texte" : "Text")) : baseLabel;
  return ["root = Surface([head, kpis])", `head = SurfaceHeader(${q(title, 48)}, ${q(badge, 24)})`, ...kpiLines([[label, rawVal]])].join("\n");
}

const emitTableOrBudget = (title: string, t: ParsedTable, lang: Lang): string => {
  const tm = extractTableMoneyItems(t);
  return tm.length >= 2 ? buildBudget(title, tm, lang) : buildTable(title, lang === "fr" ? "Tableau" : "Table", t.columns, t.rows, lang);
};

function buildSingle(region: LassoRegionCapture, lines: readonly string[], lang: Lang): string {
  const fr = lang === "fr";
  if (!lines.length) return buildFallback(lang);
  const cardHeading = extractCardHeading(region, lines);
  const title = regionHeading(region, lines, fr ? "Zone capturée" : "Captured region");
  const joinedAll = lines.join(" ").replace(/\s+/g, " ").trim();
  const errFlow = buildErrorFlowCanvas(lines, lang);
  if (errFlow) return errFlow;
  const dimCanvas = buildDimensionsCanvas(joinedAll, title, lang);
  if (dimCanvas) return dimCanvas;
  const strongTable = extractTable(lines, region.textBlocks, ["\t", "|", ";"]);
  if (strongTable && strongTable.columns.length >= 3) {
    const scatter = buildBenchmarkScatterCanvas(title, strongTable, lang);
    if (scatter) return scatter;
    return buildTable(title, fr ? "Tableau" : "Table", strongTable.columns, strongTable.rows, lang);
  }
  const csvTable = strongTable ? null : parseDelimitedTable(lines, [","]);
  if (csvTable && csvTable.columns.length >= 3 && hasNumericNonYearCol(csvTable)) {
    const scatter = buildBenchmarkScatterCanvas(title, csvTable, lang);
    if (scatter) return scatter;
    return buildTable(title, fr ? "Tableau" : "Table", csvTable.columns, csvTable.rows, lang);
  }
  if (strongTable) {
    const bench2 = buildBenchmarkScatterCanvas(title, strongTable, lang);
    if (bench2) return bench2;
    return emitTableOrBudget(title, strongTable, lang);
  }
  const money = extractMoneyItems(lines);
  if (money.length >= 2) return buildBudget(title, money, lang);
  const timeProg = buildTime(title, lines, lang);
  if (timeProg) return timeProg;
  if (csvTable) return buildBenchmarkScatterCanvas(title, csvTable, lang) ?? emitTableOrBudget(title, csvTable, lang);
  const rateMatch = RATE_RE.exec(joinedAll);
  if (money.length === 1 && rateMatch) {
    const rate = parseNum(rateMatch[1]!);
    if (rate !== null && rate > 0 && rate < 100) {
      const base = money[0]!, part = round2((base.amount * rate) / 100), rest = round2(base.amount - part);
      return buildBudget(title, [{ ...base, label: `${fr ? "Part" : "Share"} (${rate}%)`, amount: part }, { ...base, label: `${fr ? "Solde" : "Remainder"} (${round2(100 - rate)}%)`, amount: rest }], lang);
    }
  }
  const unitTrans = buildUnitTranslateCanvas(joinedAll, lang);
  if (unitTrans) return unitTrans;
  const clauseCanvas = buildClauseExcerptCanvas(title, lines, lang);
  if (clauseCanvas) return clauseCanvas;
  const bodyLines = cardHeading ? lines.slice(1) : lines;
  const kvPairs = extractAttrs(bodyLines);
  if (kvPairs.length >= 2 && kvPairs.some((p) => MONEY_RE.test(p.raw) || UNIT_RATE_HEADER_RE.test(p.raw))) {
    return buildTable(title, fr ? "Tarifs" : "Rates", fr ? ["Élément", "Tarif"] : ["Item", "Rate"], kvPairs.slice(0, 12).map((p) => [p.key, p.raw]), lang);
  }
  const short = bodyLines.filter((l) => l.length <= 120), hasBullet = short.some((l) => BULLET_LINE_RE.test(l));
  const isProse = !hasBullet && bodyLines.filter((l) => (/[.!?]$/.test(l) && l.split(/\s+/).length >= 6) || (l.length > 72 && l.split(/\s+/).length >= 10)).length >= Math.ceil(bodyLines.length / 2);
  if (!isProse && short.length >= 2 && (hasBullet || short.length >= 3)) {
    const items = short.slice(0, 10).map((l) => l.replace(/^(?:[-•*☐☑✓✗]\s*|\[\s?[xX]?\]\s*|\d+[.)]\s*)/, "").trim()).filter(Boolean);
    if (items.length >= 2 && items.filter((t) => /[A-Za-zÀ-ÿ]{2,}/.test(t)).length >= Math.ceil(items.length / 2)) {
      return ["root = Surface([head, list])", ...items.map((_, i) => `$c${i} = false`), `head = SurfaceHeader(${q(title, 48)}, ${q(`${items.length} ${fr ? "points" : "items"}`)})`, `list = ChecklistBoard(${q(fr ? "Actions" : "Checklist")}, [${items.map((_, i) => `i${i}`).join(", ")}])`, ...items.map((txt, i) => `i${i} = CheckItem(${q(`i${i}`)}, ${q(txt, 68)}, $c${i})`)].join("\n");
    }
  }
  const joined = joinedAll;
  if (lines.length === 1 && joined.length <= 28 && (parseCellNumber(joined) !== null || RATE_RE.test(joined) || MONEY_RE.test(joined))) {
    return buildMicroCard(region, lines, lang);
  }
  const foreignTrans = buildForeignTranslateCanvas(joined, lang);
  if (foreignTrans) return foreignTrans;
  if (lines.length === 1 && joined.split(/\s+/).length <= 4) {
    const gloss = buildWordGlossCanvas(joined, lang);
    if (gloss) return gloss;
  }
  if (joined.length >= 12) {
    return `root = Surface([fb])\nfb = OutilFallback(${q(title, 48)}, ${q(fr ? "Mode hors ligne : active une clé IA dans Réglages pour transformer ce passage en planche TRAIT Canvas." : "Offline mode: add an AI key in Settings to turn this passage into a live TRAIT Canvas plate.", 140)}, ${q(lang)})`;
  }
  return buildMicroCard(region, lines, lang);
}

const buildFallback = (lang: Lang): string =>
  `root = Surface([fb])\nfb = OutilFallback(${q(lang === "fr" ? "Aucun texte extractible" : "No extractable text")}, ${q(lang === "fr" ? "Zone purement visuelle hors ligne. Active une clé IA Vision dans Réglages pour l'analyser." : "Visual-only region offline. Add a Vision AI key in Settings to analyze it.", 110)}, ${q(lang)})`;

/** Generates a validated OpenUI Lang 1.0 program directly from 1 or 2 captured regions offline. */
export function extractLassoLocalOpenUi(regions: LassoRegionTuple, lang: Lang = "fr"): string {
  const raw = regions.length === 2 ? buildDouble(regions[0], regions[1], lang) : buildSingle(regions[0], regionLines(regions[0]), lang);
  const sanitized = sanitizeOpenUiLiterals(raw).code;
  return validateOpenUiProgram(sanitized).ok ? sanitized : buildFallback(lang);
}
