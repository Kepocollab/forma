/**
 * Everyday-first offline TRAIT Canvas builders for Tracé (zero-API-key & instant reflexes):
 * unit conversions & foreign phrases -> TranslateCard, single words/concepts -> GlossCard (+ InkScene),
 * physical dimensions -> scaled InkScene + GlossCard, AI benchmarks -> ScatterPlot (zero BudgetSplit),
 * terminal errors -> StepFlow, legal clauses -> AnnotatedExcerpt, Double Tracé trips -> AxisCompare.
 */
import { fmtMoney, MONEY_RE, parseNum, q, round2, type Lang, type MoneyItem, type OfferPrice, type ParsedTable } from "./lassoOfflineTable";
import { buildForeignTranslateCanvas, buildUnitTranslateCanvas, fmtCanvasDec as fmtDec } from "./lassoOfflineUnits";

export { buildForeignTranslateCanvas, buildUnitTranslateCanvas };

const DIM_RE = /\b(\d{2,4})\s*[×xX*]\s*(\d{2,4})(?:\s*[×xX*]\s*(\d{2,4}))?\s*(cm|mm|m)\b/i;
const ERROR_LINE_RE =
  /\b(?:ECONNREFUSED|EADDRINUSE|ETIMEDOUT|ENOTFOUND|ENOMEM|MODULE_NOT_FOUND|Cannot find module|CORS|Access-Control-Allow-Origin|TypeError|ReferenceError|SyntaxError|RangeError|UnhandledPromise|SEGFAULT|ERR_CONNECTION|401 Unauthorized|403 Forbidden|404 Not Found|429 Too Many Requests|500 Internal Server Error|502 Bad Gateway|503 Service|(?:HTTP(?:\/[\d.]+)?|status(?:\s+of)?|code|error)\s*(?::|=)?\s*(?:401|403|429|500|502|503))\b|(?:^|\s)(?:Error:|ERR\b|FATAL\b|Exception:)/i;
const PORT_RE = /(?:127\.0\.0\.1|localhost|port)[:\s]+(\d{2,5})\b/i;
const MODULE_NAME_RE = /Cannot find module\s+['"`]([^'"`\s]+)['"`]/i;
const CLAUSE_RE = /\b(?:reconduit\w*|tacitement|pr[ée]avis|r[ée]siliation|rembours[ée]\w*|r[ée]vision tarifaire|plafonn[ée]|auto[- ]?renew\w*|cancellation|refund\w*|notice period|binding arbitration|termination fee)\b/i;
const BENCH_COL_RE = /\b(?:cost|price|tarif|co[ûu]t|\$\/1m|\/1m|tok(?:en)?s?\/s|speed|vitesse|latency|latence|score|accuracy|quality|qualit[ée]|mmlu|swe[- ]?bench|gpqa|elo)\b/i;
const LOWER_BETTER_COL_RE = /\b(?:cost|price|tarif|co[ûu]t|\$|€|latency|latence|delay|d[ée]lai|ms|time|temps|error|erreur)\b/i;
const HOURS_RE = /(\d+(?:[.,]\d+)?)\s*(?:h(?:eures?|rs?)?|hours?)(?:\s*(\d{1,2}))?/i;
const DOPPLER_CONCEPT_RE = /\bdoppler\b/i;

/** Builds a scaled architectural InkScene + GlossCard when physical dimensions (e.g. 240 × 95 × 78 cm) are circled. */
export function buildDimensionsCanvas(joined: string, title: string, lang: Lang): string | null {
  const m = DIM_RE.exec(joined);
  if (!m) return null;
  const fr = lang === "fr";
  const rawW = Number(m[1]), rawD = Number(m[2]), rawH = m[3] ? Number(m[3]) : null, unit = m[4]!.toLowerCase();
  const toCm = (n: number) => (unit === "m" ? n * 100 : unit === "mm" ? n / 10 : n);
  const wCm = toCm(rawW), dCm = toCm(rawD), hCm = rawH ? toCm(rawH) : Math.round(dCm * 0.8);
  const ratio = round2(wCm / 175);
  const objW = Math.max(84, Math.min(230, Math.round((wCm / 240) * 210)));
  const objH = Math.max(26, Math.min(78, Math.round((hCm / 175) * 92)));
  const x0 = 122, x1 = x0 + objW, yBot = 128, yTop = yBot - objH;
  const dimLabel = `${rawW} × ${rawD}${rawH ? ` × ${rawH}` : ""} ${unit}`;
  const heading = title && title.length <= 36 ? title : dimLabel;
  return [
    "root = Surface([scene, gloss])",
    '$focus = ""',
    `scene = InkScene(400, 154, "forest", $focus, [p0, p1, p2, p3, p4, p5], [c1, c2])`,
    `p0 = InkPath("ground", "M 16 128 L 384 128", "guide")`,
    `p1 = InkPath("human-head", "M 64 36 A 9 9 0 1 1 63.9 36 Z", "soft", "ink", "human")`,
    `p2 = InkPath("human-body", "M 64 46 L 64 90 M 48 60 L 80 60 M 64 90 L 54 128 M 64 90 L 74 128", "soft", "ink", "human")`,
    `p3 = InkPath("obj-fill", "M ${x0} ${yTop} L ${x1} ${yTop} L ${x1} ${yBot} L ${x0} ${yBot} Z", "hatch", "forest", "object")`,
    `p4 = InkPath("obj-outline", "M ${x0} ${yTop} L ${x1} ${yTop} L ${x1} ${yBot} L ${x0} ${yBot} Z", "stroke", "ink", "object")`,
    `p5 = InkPath("dim-w", "M ${x0} ${yTop - 16} L ${x1} ${yTop - 16} M ${x0} ${yTop - 21} L ${x0} ${yTop - 11} M ${x1} ${yTop - 21} L ${x1} ${yTop - 11}", "accent", "forest", "object")`,
    `c1 = InkCallout("object", ${q(`${fmtDec(wCm / 100, lang)} m`, 28)}, ${q(fr ? `${fmtDec(ratio, lang)}× une silhouette de 1,75 m (prof. ${Math.round(dCm)} cm).` : `${fmtDec(ratio, lang)}× a 1.75 m human silhouette (depth ${Math.round(dCm)} cm).`, 96)}, ${Math.round((x0 + x1) / 2)}, ${Math.max(18, yTop - 24)}, 1)`,
    `c2 = InkCallout("human", "1,75 m", ${q(fr ? "Repère humain pour juger l’encombrement réel." : "Human reference scale to judge real footprint.", 88)}, 64, 146, 2)`,
    `gloss = GlossCard(${q(heading, 48)}, ${q(dimLabel, 36)}, ${q(fr ? `Encombrement comparé à l’échelle humaine : prévois au moins ${Math.round(wCm + 60)} cm de mur libre.` : `Real-world footprint vs human scale: allow at least ${Math.round(wCm + 60)} cm of wall clearance.`, 160)}, ${q(fr ? "Passe dans un couloir standard en orientant le plus petit côté." : "Check doorway width against the smallest dimension.", 110)}, "forest")`,
  ].join("\n");
}

/** Builds a Niveau 1 GlossCard (+ Doppler InkScene strictly for Doppler) for a single circled term. */
export function buildWordGlossCanvas(term: string, lang: Lang): string | null {
  const clean = term.replace(/^[«"'(\s]+|[»"').,;:!?\s]+$/g, "").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (!clean || words.length > 4 || clean.length > 44 || !/[A-Za-zÀ-ÿ]{3,}/.test(clean)) return null;
  if (/\d/.test(clean) && !/[A-Za-zÀ-ÿ]{4,}/.test(clean)) return null;
  const fr = lang === "fr";
  if (DOPPLER_CONCEPT_RE.test(clean)) {
    return [
      "root = Surface([scene, gloss])",
      '$focus = ""',
      `scene = InkScene(320, 162, "amber", $focus, [p0, p1, p2, p3, p4], [c1, c2])`,
      `p0 = InkPath("axis", "M 16 92 L 304 92", "guide")`,
      `p1 = InkPath("waves-back", "M 134 62 A 30 30 0 0 0 134 122 M 102 46 A 48 48 0 0 0 102 138 M 70 36 A 62 62 0 0 0 70 148", "stroke", "ink", "back")`,
      `p2 = InkPath("wash-front", "M 182 92 m -28 0 a 28 28 0 1 0 56 0 a 28 28 0 1 0 -56 0", "wash", "amber", "front")`,
      `p3 = InkPath("waves-front", "M 196 66 A 26 26 0 0 1 196 118 M 212 54 A 38 38 0 0 1 212 130 M 228 44 A 48 48 0 0 1 228 140", "accent", "amber", "front")`,
      `p4 = InkPath("motion", "M 154 92 L 182 92 M 174 85 L 182 92 L 174 99", "accent", "amber", "front")`,
      `c1 = InkCallout("front", ${q(fr ? "Zone comprimée" : "Compressed front", 32)}, ${q(fr ? "Fréquence plus élevée en approche." : "Higher perceived frequency approaching.", 96)}, 206, 20, 1)`,
      `c2 = InkCallout("back", ${q(fr ? "Zone étirée" : "Stretched trail", 32)}, ${q(fr ? "Fréquence plus basse en éloignement." : "Lower perceived frequency receding.", 96)}, 16, 20, 2)`,
      `gloss = GlossCard(${q(clean, 48)}, ${q(fr ? "concept · croquis en direct" : "concept · live sketch", 36)}, ${q(fr ? "Décalage de la fréquence perçue d’une onde lorsque la source se déplace par rapport à l’observateur." : "Shift in perceived wave frequency as the source moves relative to the observer.", 180)}, ${q(fr ? "Ex. La sirène d’ambulance semble plus aiguë en approchant, plus grave en passant." : "Ex. An ambulance siren sounds higher approaching and lower receding.", 120)}, "amber")`,
    ].join("\n");
  }
  return [
    "root = Surface([gloss])",
    `gloss = GlossCard(${q(clean, 48)}, ${q(fr ? "terme entouré" : "circled term", 32)}, ${q(fr ? `Terme capturé « ${clean} ». Active une clé IA dans Réglages pour obtenir sa définition instantanée et ses nuances.` : `Captured term “${clean}”. Add an AI key in Settings for an instant tailored definition and nuance.`, 190)}, ${q(fr ? "Utilise la barre ci-dessous pour poser une question précise sur ce mot." : "Use the refine bar below to ask about this term in context.", 110)}, "ink")`,
  ].join("\n");
}

/** Detects terminal/runtime errors and emits an animated StepFlow pinpointing the break & fix command. */
export function buildErrorFlowCanvas(lines: readonly string[], lang: Lang): string | null {
  const joined = lines.join(" ");
  if (!ERROR_LINE_RE.test(joined)) return null;
  const fr = lang === "fr";
  const port = PORT_RE.exec(joined)?.[1];
  const mod = MODULE_NAME_RE.exec(joined)?.[1];
  const isConnRefused = /ECONNREFUSED|ERR_CONNECTION/i.test(joined);
  const isCors = /CORS|Access-Control-Allow-Origin/i.test(joined);
  const isOom = /\bENOMEM\b/i.test(joined);
  const isMod = /MODULE_NOT_FOUND|Cannot find module/i.test(joined);
  const statusHit = /\b(401|403|429|500|502|503)\b/.exec(joined)?.[1];
  const title = isConnRefused && port
    ? (fr ? `Connexion refusée sur le port ${port}` : `Connection refused on port ${port}`)
    : isCors ? (fr ? "Requête bloquée par CORS" : "Request blocked by CORS")
      : isMod ? (fr ? "Module introuvable" : "Missing module")
        : isOom ? (fr ? "Mémoire insuffisante (ENOMEM)" : "Out of memory (ENOMEM)")
          : statusHit ? (fr ? `Erreur HTTP ${statusHit}` : `HTTP ${statusHit} error`)
            : (fr ? "Diagnostic du flux cassé" : "Broken execution flow");
  const fixCmd = port ? `lsof -i :${port}` : isMod && mod && !mod.startsWith(".") ? `npm install ${mod}` : isMod ? "npm ci" : "";
  const breakLbl = port ? `Port ${port}` : isCors ? "CORS" : isMod ? "Module" : isOom ? "ENOMEM" : statusHit ? `HTTP ${statusHit}` : (fr ? "Rupture" : "Failure");
  const errLine = lines.find((l) => ERROR_LINE_RE.test(l)) ?? lines[0] ?? "";
  return [
    "root = Surface([flow])",
    '$active = "break"',
    `flow = StepFlow(${q(title, 56)}, "horizontal", $active, [n0, n1, n2])`,
    `n0 = FlowNode("client", ${q(fr ? "Appel source" : "Caller", 24)}, "start", ${q(fr ? "La requête ou commande est bien partie." : "The request or command was initiated.", 100)})`,
    `n1 = FlowNode("break", ${q(breakLbl, 24)}, "error", ${q(errLine, 120)}, ${q(fixCmd, 40)})`,
    `n2 = FlowNode("fix", ${q(fr ? "Vérifier / relancer" : "Check / restart", 24)}, "fix", ${q(port ? (fr ? `Vérifie le service sur le port ${port} puis relance.` : `Verify the service listening on port ${port} and retry.`) : isCors ? (fr ? "Autorise l’origine côté serveur ou passe par le proxy /api." : "Allow the origin on the server or route through /api proxy.") : isMod ? (fr ? "Installe la dépendance manquante ou corrige le chemin d’import." : "Install the missing dependency or fix the import path.") : (fr ? "Corrige la ligne fautive puis relance l’étape." : "Fix the failing step and re-run."), 120)}, ${q(fixCmd, 40)})`,
  ].join("\n");
}

/** Routes 2-row benchmarks to `AxisCompare` and >= 3-row numeric benchmark tables to a Pareto `ScatterPlot`. */
export function buildBenchmarkScatterCanvas(title: string, table: ParsedTable, lang: Lang): string | null {
  if (table.rows.length < 2 || table.columns.length < 2) return null;
  if (!table.columns.some((c) => BENCH_COL_RE.test(c))) return null;
  const numCols: number[] = [];
  for (let c = 1; c < table.columns.length; c += 1) {
    const ok = table.rows.every((r) => /-?\d/.test(r[c] ?? ""));
    if (ok) numCols.push(c);
  }
  const numOf = (cell: string): number | null => {
    const m = /-?\d[\d\s\u00a0.,]*/.exec(cell);
    return m ? parseNum(m[0]) : null;
  };
  if (table.rows.length === 2) {
    if (numCols.length < 1) return null;
    const r0 = table.rows[0]!, r1 = table.rows[1]!;
    const name1 = (r0[0] ?? "A").trim().slice(0, 28) || "A";
    const name2 = (r1[0] ?? "B").trim().slice(0, 28) || "B";
    const axisRows = table.columns.slice(1, 6).map((col, i) => {
      const l = (r0[i + 1] ?? "—").trim() || "—", r = (r1[i + 1] ?? "—").trim() || "—";
      const lv = numOf(l), rv = numOf(r);
      const diff = lv !== null && rv !== null && lv !== rv;
      const w: "left" | "right" | "tie" = !diff ? "tie" : LOWER_BETTER_COL_RE.test(col) ? (lv! < rv! ? "left" : "right") : (lv! > rv! ? "left" : "right");
      return { id: `b${i}`, label: col, l, r, w };
    });
    const hasTradeoff = axisRows.some((r) => r.w === "left") && axisRows.some((r) => r.w === "right");
    const verdict = hasTradeoff ? (lang === "fr" ? "Déplace le curseur selon ta priorité principale." : "Slide to weigh your primary criterion.") : "";
    return emitAxisCompare(name1, name2, axisRows, verdict);
  }
  if (table.columns.length < 3 || numCols.length < 2) return null;
  const xCol = numCols[0]!, yCol = numCols[1]!, sCol = numCols[2];
  const xLabel = table.columns[xCol]!, yLabel = table.columns[yCol]!;
  const xBetter = LOWER_BETTER_COL_RE.test(xLabel) ? "low" : "high";
  const yBetter = LOWER_BETTER_COL_RE.test(yLabel) ? "low" : "high";
  const pts = table.rows.slice(0, 10).flatMap((r, i) => {
    const x = numOf(r[xCol] ?? ""), y = numOf(r[yCol] ?? "");
    if (x === null || y === null) return [];
    const s = sCol !== undefined ? numOf(r[sCol] ?? "") : null;
    const label = (r[0] ?? `P${i + 1}`).trim().slice(0, 28);
    return [{ id: `p${i}`, label, x, y, s }];
  });
  if (pts.length < 3) return null;
  const fr = lang === "fr";
  return [
    "root = Surface([sc])",
    '$sel = ""',
    `sc = ScatterPlot(${q(title || (fr ? "Compromis Pareto" : "Pareto Trade-off"), 52)}, ${q(xLabel, 36)}, ${q(yLabel, 36)}, ${q(xBetter)}, ${q(yBetter)}, $sel, [${pts.map((p) => p.id).join(", ")}])`,
    ...pts.map((p) =>
      p.s !== null && p.s > 0
        ? `${p.id} = ScatterPoint(${q(p.id)}, ${q(p.label, 28)}, ${p.x}, ${p.y}, ${p.s})`
        : `${p.id} = ScatterPoint(${q(p.id)}, ${q(p.label, 28)}, ${p.x}, ${p.y})`,
    ),
  ].join("\n");
}

/** Detects contract / policy clauses and emits an interactive AnnotatedExcerpt X-Ray. */
export function buildClauseExcerptCanvas(title: string, lines: readonly string[], lang: Lang): string | null {
  const joined = lines.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length < 40 || !CLAUSE_RE.test(joined)) return null;
  const fr = lang === "fr";
  const sentences = joined.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 6);
  const spans = sentences.map((s, i) => {
    const isGood = /\b(?:rembours[ée]|gratuit|sans justificatif|refund|free|cancel anytime)\b/i.test(s);
    const isWarn = /\b(?:reconduit|tacitement|60 jours|r[ée]vision|plafonn[ée]|auto[- ]?renew|fee|penalty|\+\d+\s*%)\b/i.test(s);
    const tone = isWarn ? "warn" : isGood ? "good" : /\d/.test(s) ? "key" : "plain";
    const tag = isWarn ? (fr ? "Piège" : "Watch") : isGood ? (fr ? "Acquis" : "Benefit") : tone === "key" ? (fr ? "Chiffre clé" : "Key figure") : "";
    const note = isWarn ? (fr ? "Clause engageante à vérifier avant échéance." : "Binding clause to check before deadline.")
      : isGood ? (fr ? "Protection favorable incluse dans le texte." : "Favorable protection included.")
        : tone === "key" ? (fr ? "Condition chiffrée extraite du passage." : "Numeric condition extracted from text.") : "";
    return { id: `sp${i}`, text: i > 0 ? ` ${s}` : s, tone, tag, note };
  });
  return [
    "root = Surface([ex])",
    '$focus = ""',
    `ex = AnnotatedExcerpt(${q(fr ? "Rayon X — Clauses clés" : "X-Ray — Key Clauses", 48)}, ${q(title, 48)}, $focus, [${spans.map((s) => s.id).join(", ")}])`,
    ...spans.map((s) => `${s.id} = TextSpan(${q(s.id)}, ${q(s.text, 220)}, ${q(s.tone)}, ${q(s.tag, 24)}, ${q(s.note, 110)})`),
  ].join("\n");
}

function emitAxisCompare(
  name1: string, name2: string,
  rows: ReadonlyArray<{ readonly id: string; readonly label: string; readonly l: string; readonly r: string; readonly w: "left" | "right" | "tie" }>,
  verdict: string, focus = "50",
): string {
  return [
    "root = Surface([cmp])",
    `$focus = ${q(focus, 8)}`,
    `cmp = AxisCompare(${q(`${name1} × ${name2}`, 52)}, ${q(name1, 28)}, ${q(name2, 28)}, $focus, [${rows.map((_, i) => `r${i}`).join(", ")}], ${q(verdict, 140)})`,
    ...rows.map((r, i) => `r${i} = AxisRow(${q(r.id)}, ${q(r.label, 28)}, ${q(r.l, 42)}, ${q(r.r, 42)}, ${q(r.w)})`),
  ].join("\n");
}

/** Builds an everyday 1×2 AxisCompare diptych when two circled regions compare price + duration (e.g. Train vs Bus). */
export function buildTripAxisCompareCanvas(
  name1: string, name2: string, l1: readonly string[], l2: readonly string[],
  p1: MoneyItem, p2: MoneyItem, lang: Lang,
): string | null {
  const h1m = HOURS_RE.exec(l1.join(" ")), h2m = HOURS_RE.exec(l2.join(" "));
  if (!h1m || !h2m) return null;
  const toH = (m: RegExpExecArray) => (parseNum(m[1]!) ?? 0) + (m[2] ? Number(m[2]) / 60 : 0);
  const t1 = toH(h1m), t2 = toH(h2m);
  if (t1 <= 0 || t2 <= 0) return null;
  const fr = lang === "fr";
  const pWinner = p1.amount < p2.amount ? "left" : p2.amount < p1.amount ? "right" : "tie";
  const tWinner = t1 < t2 ? "left" : t2 < t1 ? "right" : "tie";
  const dCost = round2(Math.abs(p1.amount - p2.amount)), dTime = round2(Math.abs(t1 - t2)), rate = dTime > 0 ? round2(dCost / dTime) : 0;
  const verdict = dTime > 0 && dCost > 0
    ? (fr ? `${fmtMoney(rate, p1.symbol, p1.unit, lang)} par heure gagnée (${fmtMoney(dCost, p1.symbol, p1.unit, lang)} pour ${fmtDec(dTime, lang)} h).` : `${fmtMoney(rate, p1.symbol, p1.unit, lang)} per hour saved (${fmtMoney(dCost, p1.symbol, p1.unit, lang)} for ${fmtDec(dTime, lang)} h).`)
    : "";
  return emitAxisCompare(name1, name2, [
    { id: "price", label: fr ? "Prix" : "Price", l: fmtMoney(p1.amount, p1.symbol, p1.unit, lang), r: fmtMoney(p2.amount, p2.symbol, p2.unit, lang), w: pWinner },
    { id: "time", label: fr ? "Durée" : "Duration", l: `${fmtDec(t1, lang)} h`, r: `${fmtDec(t2, lang)} h`, w: tWinner },
  ], verdict, "55");
}

function scaledMetric(raw: string): { readonly val: number; readonly dim: string } | null {
  const m = /(-?\d[\d\s\u00a0.,]*)\s*([a-zÀ-ÿ]+)?/i.exec(raw);
  const val = m ? parseNum(m[1]!) : null;
  if (val === null) return null;
  const u = (m?.[2] ?? "").toLowerCase();
  if (u === "tb" || u === "to") return { val: val * 1e6, dim: "storage" };
  if (u === "gb" || u === "go") return { val: val * 1e3, dim: "storage" };
  if (u === "mb" || u === "mo") return { val, dim: "storage" };
  if (u === "kb" || u === "ko") return { val: val * 1e-3, dim: "storage" };
  return { val, dim: u ? "unit" : "num" };
}

/** Builds a 1×2 `AxisCompare` diptych for two circled price/offer cards (never `WeightedMatrix`). */
export function buildPriceCardAxisCompare(
  name1: string, name2: string, l1: readonly string[], l2: readonly string[],
  p1: OfferPrice, p2: OfferPrice, lang: Lang,
): string {
  const fr = lang === "fr";
  const feats = (lines: readonly string[], name: string) => lines.filter((l) => l.trim() !== name && !MONEY_RE.test(l)).slice(0, 2);
  const f1 = feats(l1, name1), f2 = feats(l2, name2);
  const pWinner = p1.amount < p2.amount ? "left" : p2.amount < p1.amount ? "right" : "tie";
  const rows: Array<{ id: string; label: string; l: string; r: string; w: "left" | "right" | "tie" }> = [
    { id: "price", label: fr ? "Prix" : "Price", l: p1.display, r: p2.display, w: pWinner },
  ];
  for (let i = 0; i < Math.max(f1.length, f2.length); i += 1) {
    const a = f1[i] ?? "—", b = f2[i] ?? "—";
    const ma = scaledMetric(a), mb = scaledMetric(b);
    const w: "left" | "right" | "tie" = ma && mb && ma.dim === mb.dim && ma.val !== mb.val ? (ma.val > mb.val ? "left" : "right") : "tie";
    rows.push({ id: `f${i}`, label: i === 0 ? (fr ? "Inclus" : "Included") : (fr ? "Détail" : "Detail"), l: a, r: b, w });
  }
  const dCost = round2(Math.abs(p1.amount - p2.amount)), cheaper = p1.amount < p2.amount ? name1 : name2;
  const verdict = dCost > 0 ? (fr ? `${cheaper} coûte ${fmtMoney(dCost, p1.symbol, p1.unit, lang)} de moins.` : `${cheaper} costs ${fmtMoney(dCost, p1.symbol, p1.unit, lang)} less.`) : "";
  return emitAxisCompare(name1, name2, rows, verdict);
}

/** Builds a 1×2 `AxisCompare` from shared key:value offer rows (e.g. Starter $19/mo vs Team $99/mo). */
export function buildSharedOfferAxisCompare(
  name1: string, name2: string,
  pairs: ReadonlyArray<{ readonly key: string; readonly lRaw: string; readonly rRaw: string; readonly lNum: number | null; readonly rNum: number | null }>,
  lang: Lang,
): string {
  const rows = pairs.slice(0, 4).map((p, i) => {
    const ma = scaledMetric(p.lRaw), mb = scaledMetric(p.rRaw);
    const lv = ma && mb && ma.dim === mb.dim ? ma.val : p.lNum;
    const rv = ma && mb && ma.dim === mb.dim ? mb.val : p.rNum;
    const diff = lv !== null && rv !== null && lv !== rv;
    const w: "left" | "right" | "tie" = !diff ? "tie" : LOWER_BETTER_COL_RE.test(p.key) ? (lv! < rv! ? "left" : "right") : (lv! > rv! ? "left" : "right");
    return { id: `ax${i}`, label: p.key, l: p.lRaw, r: p.rRaw, w };
  });
  const hasTradeoff = rows.some((r) => r.w === "left") && rows.some((r) => r.w === "right");
  const verdict = hasTradeoff ? (lang === "fr" ? "Déplace le curseur selon ta priorité principale." : "Slide to weigh your primary criterion.") : "";
  return emitAxisCompare(name1, name2, rows, verdict);
}
