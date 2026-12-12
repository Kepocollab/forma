import type { ContextLang, ImpactProposal, LocalSource, ProvenanceEntry, QuoteImpactOffer, SourceExcerpt, VerifiedFact } from "@/context/types";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { formatCentsValue } from "@/openui/contextFunctions";
import { readStateDecls } from "@/plan/planCode";
import { foldKey } from "@/plan/planTokens";
import { splitProseSentences } from "./briefDates";
import { computeQuotesRanking, parseCentsStrict, type ParsedQuoteOffer, type ParsedQuotesTable } from "./quotesMath";

export { computeQuotesRanking, parseCentsStrict, parseQuotesTable, type ParsedQuoteCell, type ParsedQuoteOffer, type ParsedQuotesTable, type QuotesRanking } from "./quotesMath";

export interface QuotesSurfaceResult {
  code: string;
  initialState: Record<string, unknown>;
  title: string;
  lang: ContextLang;
  table: ParsedQuotesTable;
  facts: VerifiedFact[];
  provenance: ProvenanceEntry[];
}

export interface QuoteUpdateParsed {
  offerIndex: number;
  offer: ParsedQuoteOffer;
  costColIndex: number;
  costHeader: string;
  mode: "delta" | "set";
  amountCents: number;
  highlightQuote: string;
}

export type QuotesImpactProposal = ImpactProposal & { alreadyApplied?: boolean };

const UNCHANGED_RE = /\b(inchange|inchangee|inchanges|inchangees|reste(?:nt)?\s+inchange|unchanged|stay(?:s)?\s+(?:the\s+)?same|no\s+change|identique)\b/i;
const SUB_RE = /\b(retire|reduit|reduire|baisse|remise|reduction|en\s+moins|de\s+moins|remove|reduces?|discount|cut|minus|less)\b/i;
const ADD_RE = /\b(ajoute|ajouter|rajoute|augmente|hausse|en\s+plus|de\s+plus|supplement|supp|add|adds|extra|increase|plus|\+)\b/i;
const SET_RE = /\b(passe\s+[àa]|devient|fixe\s+[àa]|est\s+de|sets?\s+.+\s+to|changes?\s+.+\s+to|now\s+costs?)\b/i;

function q(v: string): string { return JSON.stringify(v); }

function extractPromptMaxDays(prompt?: string): number | null {
  if (!prompt) return null;
  const m = /(?:sous|moins\s+de|max(?:imum)?|<=|au\s+plus|under|within|at\s+most)\s*(\d+)\s*(?:jours?|j\b|days?|d\b)/i.exec(prompt);
  return m?.[1] ? Number(m[1]) : null;
}

/** Emits a genuine, reactive OpenUI Lang 1.0 quotes comparison surface + cell-anchored provenance. */
export function buildQuotesSurface(params: { table: ParsedQuotesTable; prompt?: string; lang: ContextLang }): QuotesSurfaceResult {
  const { table, prompt, lang } = params;
  const promptLimit = extractPromptMaxDays(prompt);
  const maxVendorDelay = Math.max(1, ...table.offers.map((o) => o.deliveryDays ?? 0));
  const initialFilterDelay = promptLimit !== null && table.delayColumn !== undefined;
  const initialMaxDays = promptLimit !== null ? Math.min(Math.max(1, promptLimit), Math.max(maxVendorDelay, promptLimit)) : maxVendorDelay;
  const sliderMax = Math.max(maxVendorDelay, initialMaxDays, 5);
  const ranking = computeQuotesRanking(table.offers, initialFilterDelay, initialMaxDays);
  const selectedId = ranking.winner?.id ?? table.offers[0]?.id ?? "";

  const lines: string[] = [
    `$maxDays = ${initialMaxDays}`,
    `$filterDelay = ${initialFilterDelay ? "true" : "false"}`,
    `$selectedVendor = ${q(selectedId)}`,
  ];
  const initialState: Record<string, unknown> = { $maxDays: initialMaxDays, $filterDelay: initialFilterDelay, $selectedVendor: selectedId };

  table.offers.forEach((offer, i) => {
    offer.cells.forEach((cell, c) => {
      const val = cell.cents ?? -1;
      lines.push(`$q${i}_${c} = ${val}`);
      initialState[`$q${i}_${c}`] = val;
    });
  });

  const namesExpr = `[${table.offers.map((o) => q(o.name)).join(", ")}]`;
  const totalsExpr = `[${table.offers.map((o, i) => (o.cells.length > 0 ? `@SumCents([${o.cells.map((_, c) => `$q${i}_${c}`).join(", ")}])` : "-1")).join(", ")}]`;
  const delaysExpr = `[${table.offers.map((o) => (o.deliveryDays !== null ? String(o.deliveryDays) : "-1")).join(", ")}]`;
  const noneLabel = lang === "fr" ? "Aucun" : "None";
  const title = lang === "fr" ? "Comparatif devis" : "Quote comparison";
  const badge = lang === "fr" ? `${table.offers.length} offres` : `${table.offers.length} offers`;

  const hasDelay = table.delayColumn !== undefined;
  const columns = [table.vendorHeader, ...table.costColumns.map((c) => c.header), ...(hasDelay ? [table.delayColumn!.header] : []), "Total"];
  if (hasDelay) {
    lines.push("root = Surface([head, metrics, controls, table, actions])");
  } else {
    lines.push("root = Surface([head, metrics, table, actions])");
  }
  lines.push(`head = SurfaceHeader(${q(title)}, ${q(badge)})`);
  lines.push("metrics = MetricStrip([mWinner, mBest, mGap])");
  lines.push(`mWinner = MetricTile(${q(lang === "fr" ? "Meilleure offre" : "Best offer")}, @QuoteWinner(${namesExpr}, ${totalsExpr}, ${delaysExpr}, $maxDays, $filterDelay, ${q(noneLabel)}), null, "positive", "quotes:winner")`);
  lines.push(`mBest = MetricTile(${q(lang === "fr" ? "Meilleur total" : "Best total")}, @QuoteBestTotal(${totalsExpr}, ${delaysExpr}, $maxDays, $filterDelay, ${q(table.currency)}), null, "neutral", "quotes:best")`);
  lines.push(`mGap = MetricTile(${q(lang === "fr" ? "Écart au 2e" : "Gap to 2nd")}, @QuoteGap(${totalsExpr}, ${delaysExpr}, $maxDays, $filterDelay, ${q(table.currency)}), null, "signal", "quotes:gap")`);

  if (hasDelay) {
    lines.push(`controls = SectionGrid("2", [swDelay, slDays])`);
    lines.push(`swDelay = ToggleSwitch("filter-delay", ${q(lang === "fr" ? "Filtrer par délai" : "Filter by lead time")}, $filterDelay)`);
    lines.push(`slDays = SliderControl("max-days", ${q(lang === "fr" ? "Délai maximum" : "Max lead time")}, $maxDays, 1, ${sliderMax}, 1, null, ${q(lang === "fr" ? "j" : "d")})`);
  }

  const rowRefs = table.offers.map((_, i) => `r${i}`);
  lines.push(`table = DataTable(${q(lang === "fr" ? "Détail des offres" : "Offer breakdown")}, [${columns.map(q).join(", ")}], [${rowRefs.join(", ")}], $selectedVendor)`);
  table.offers.forEach((offer, i) => {
    const cellExprs: string[] = [q(offer.name)];
    offer.cells.forEach((cell, c) => {
      cellExprs.push(cell.cents === null ? '"—"' : `@FormatCents($q${i}_${c}, ${q(table.currency)})`);
    });
    if (hasDelay) {
      cellExprs.push(offer.deliveryDays === null ? '"—"' : q(`${offer.deliveryDays} ${lang === "fr" ? "j" : "d"}`));
    }
    const sumExpr = offer.totalCents === null ? '"—"' : `@FormatCents(@SumCents([${offer.cells.map((_, c) => `$q${i}_${c}`).join(", ")}]), ${q(table.currency)})`;
    cellExprs.push(sumExpr);
    lines.push(`r${i} = TableRow(${q(offer.id)}, [${cellExprs.join(", ")}], null, @Set($selectedVendor, ${q(offer.id)}), ${q(`quotes:row:${offer.id}`)})`);
  });

  lines.push("actions = ActionStrip([aCopy])");
  lines.push(`aCopy = ActionButton(${q(lang === "fr" ? "Copier le comparatif" : "Copy comparison")}, "secondary", @CopySummary(${q(title)}, @QuoteWinner(${namesExpr}, ${totalsExpr}, ${delaysExpr}, $maxDays, $filterDelay, ${q(noneLabel)}) + " · " + @QuoteBestTotal(${totalsExpr}, ${delaysExpr}, $maxDays, $filterDelay, ${q(table.currency)})))`);

  const code = lines.join("\n");
  const check = validateOpenUiProgram(code);
  if (!check.ok) throw new Error(`Generated quotes program invalid: ${check.errors.join("; ")}`);

  const facts: VerifiedFact[] = [];
  const provenance: ProvenanceEntry[] = [];
  for (const offer of table.offers) {
    const inputFactIds: string[] = [];
    const inputs: Array<{ label: string; value: string; refId?: string }> = [];
    for (const cell of offer.cells) {
      const fId = `fact:quote:${offer.id}:${cell.col}`;
      const refId = `quotes:cell:${offer.id}:${cell.col}`;
      facts.push({ id: fId, key: `quote:${offer.id}:${cell.header}`, label: `${offer.name} · ${cell.header}`, rawValue: cell.rawValue, normalizedValue: cell.cents, unit: "cents", origin: "observed", excerptIds: [table.sourceId] });
      provenance.push({
        refId, label: `${offer.name} · ${cell.header}`, valueDisplay: cell.cents === null ? "—" : formatCentsValue(cell.cents, table.currency),
        origin: "observed", sourceId: table.sourceId, sourceTitle: table.sourceTitle, sourceKind: "csv", sourceVersion: table.sourceVersion, anchor: cell.anchor, quote: `${offer.name}: ${cell.header} = ${cell.rawValue || "—"}`,
      });
      inputFactIds.push(fId);
      inputs.push({ label: cell.header, value: cell.cents === null ? "—" : formatCentsValue(cell.cents, table.currency), refId });
    }
    const totalDisplay = offer.totalCents === null ? "—" : formatCentsValue(offer.totalCents, table.currency);
    facts.push({ id: `fact:quote:${offer.id}:total`, key: `quote:${offer.id}:total`, label: `${offer.name} · Total`, rawValue: totalDisplay, normalizedValue: offer.totalCents, unit: "cents", origin: "calculated", excerptIds: [], formula: offer.cells.map((c) => c.header).join(" + "), inputFactIds });
    provenance.push({
      refId: `quotes:row:${offer.id}`, label: offer.name, valueDisplay: totalDisplay, origin: "calculated",
      sourceId: table.sourceId, sourceTitle: table.sourceTitle, sourceKind: "csv", sourceVersion: table.sourceVersion,
      anchor: offer.nameAnchor, formula: offer.cells.map((c) => c.header).join(" + "), inputs,
    });
  }
  const winnerInputs = table.offers.map((o) => ({ label: o.name, value: o.totalCents === null ? "—" : formatCentsValue(o.totalCents, table.currency), refId: `quotes:row:${o.id}` }));
  provenance.push(
    { refId: "quotes:winner", label: lang === "fr" ? "Meilleure offre" : "Best offer", valueDisplay: ranking.winner?.name ?? noneLabel, origin: "calculated", formula: "min(total)", inputs: winnerInputs },
    { refId: "quotes:best", label: lang === "fr" ? "Meilleur total" : "Best total", valueDisplay: ranking.winner?.totalCents != null ? formatCentsValue(ranking.winner.totalCents, table.currency) : "—", origin: "calculated", formula: "min(total)", inputs: winnerInputs },
    { refId: "quotes:gap", label: lang === "fr" ? "Écart au 2e" : "Gap to 2nd", valueDisplay: ranking.gapCents !== null ? formatCentsValue(ranking.gapCents, table.currency) : "—", origin: "calculated", formula: "total(2e) − total(1er)", inputs: winnerInputs },
  );

  return { code, initialState, title, lang, table, facts, provenance };
}

/** Dynamically parses a FR/EN quote update message against arbitrary vendor & cost column names. */
export function parseQuoteUpdateMessage(text: string, currentTable: ParsedQuotesTable): QuoteUpdateParsed | null {
  const activeSentences = splitProseSentences(text).filter((s) => !UNCHANGED_RE.test(foldKey(s)));
  for (const sentence of activeSentences) {
    const folded = foldKey(sentence);
    const offerIndex = currentTable.offers.findIndex((o) => {
      const fName = foldKey(o.name);
      return fName.length >= 2 && (folded.includes(fName) || fName.split(/\s+/).some((w) => w.length >= 3 && folded.includes(w)));
    });
    if (offerIndex < 0) continue;
    const offer = currentTable.offers[offerIndex]!;
    const moneyMatch = /(?:[€$£]\s*\d[\d\s\u00a0.,]*|\d[\d\s\u00a0.,]*\s*(?:€|EUR|\$|USD|£|GBP))/i.exec(sentence);
    const amountCents = moneyMatch ? parseCentsStrict(moneyMatch[0]) : null;
    if (amountCents === null || amountCents === 0) continue;

    const UNIT_STOP = new Set(["eur", "usd", "gbp", "chf", "ht", "ttc", "tva", "prix", "cost", "fee", "fees", "frais", "tarif"]);
    const sentenceWords = folded.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    let costColIndex = currentTable.costColumns.findIndex((col) => {
      const words = foldKey(col.header).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !UNIT_STOP.has(w));
      return words.some((w) => sentenceWords.some((sw) => sw === w || (w.length >= 5 && sw.startsWith(w.slice(0, 5)))));
    });
    if (costColIndex < 0 && currentTable.costColumns.length === 1) costColIndex = 0;
    if (costColIndex < 0) continue;

    const isSub = SUB_RE.test(folded);
    const isAdd = ADD_RE.test(folded);
    const mode: "delta" | "set" = isAdd || isSub ? "delta" : SET_RE.test(folded) ? "set" : "delta";
    const signedCents = mode === "delta" ? (isSub ? -Math.abs(amountCents) : Math.abs(amountCents)) : Math.abs(amountCents);
    return { offerIndex, offer, costColIndex, costHeader: currentTable.costColumns[costColIndex]!.header, mode, amountCents: signedCents, highlightQuote: sentence };
  }
  return null;
}

/** Computes an isolated quote impact proposal preserving active filter state and exact cent arithmetic. */
export function buildQuotesImpactProposal(params: {
  workspaceId: string; requestId: string; baseRevision: number; currentCode: string; currentState: Record<string, unknown>;
  table: ParsedQuotesTable; source: LocalSource; excerpt: SourceExcerpt; lang: ContextLang; appliedFingerprints: readonly string[];
}): QuotesImpactProposal | null {
  const decls = readStateDecls(params.currentCode);
  const readVar = (name: string) => (name in params.currentState ? params.currentState[name] : decls.get(name));
  const filterDelay = readVar("$filterDelay") === true;
  const rawMax = Number(readVar("$maxDays"));
  const maxDays = Number.isFinite(rawMax) ? rawMax : null;

  const currentOffers: ParsedQuoteOffer[] = params.table.offers.map((offer, i) => {
    const cells = offer.cells.map((cell, c) => {
      const liveVal = readVar(`$q${i}_${c}`);
      const cents = typeof liveVal === "number" && Number.isFinite(liveVal) ? (liveVal < 0 ? null : Math.round(liveVal)) : cell.cents;
      return { ...cell, cents };
    });
    const totalCents = cells.some((c) => c.cents === null) ? null : cells.reduce((s, c) => s + (c.cents ?? 0), 0);
    return { ...offer, cells, totalCents };
  });

  const beforeRank = computeQuotesRanking(currentOffers, filterDelay, maxDays);
  const toImpactOffers = (offers: readonly ParsedQuoteOffer[]): QuoteImpactOffer[] =>
    offers.map((o) => ({ id: o.id, name: o.name, totalCents: o.totalCents ?? -1, deliveryDays: o.deliveryDays }));

  const alreadyApplied = params.appliedFingerprints.includes(params.source.fingerprint);
  const base = {
    id: `impact-${params.requestId}`, workspaceId: params.workspaceId, requestId: params.requestId, baseRevision: params.baseRevision,
    sourceVersions: { [params.source.id]: params.source.version }, sourceId: params.source.id, sourceFingerprint: params.source.fingerprint,
    excerptId: params.excerpt.id, kind: "quotes" as const, lang: params.lang, messageText: params.excerpt.text,
    quotesBefore: { winner: beforeRank.winner?.name ?? null, offers: toImpactOffers(currentOffers), maxDays: filterDelay ? maxDays : null },
  };
  if (alreadyApplied) {
    return {
      ...base, status: "applied", alreadyApplied: true, title: params.lang === "fr" ? "Déjà appliqué" : "Already applied",
      summary: params.lang === "fr" ? "Cette mise à jour de devis est déjà appliquée." : "This quote update is already applied.",
      highlightQuote: params.excerpt.text.trim(), explanation: "",
      quotesAfter: { winner: beforeRank.winner?.name ?? null, offers: toImpactOffers(currentOffers), maxDays: filterDelay ? maxDays : null, gapCents: beforeRank.gapCents },
      stateChanges: {}, addedProvenance: [],
    };
  }

  const parsed = parseQuoteUpdateMessage(params.excerpt.text, { ...params.table, offers: currentOffers });
  if (!parsed) return null;
  const targetOffer = currentOffers[parsed.offerIndex]!;
  const targetCell = targetOffer.cells[parsed.costColIndex]!;
  const prevCents = targetCell.cents ?? 0;
  const nextCents = parsed.mode === "delta" ? Math.max(0, prevCents + parsed.amountCents) : parsed.amountCents;
  const deltaCents = nextCents - prevCents;

  const nextOffers: ParsedQuoteOffer[] = currentOffers.map((offer, i) => {
    if (i !== parsed.offerIndex) return offer;
    const cells = offer.cells.map((cell, c) => (c === parsed.costColIndex ? { ...cell, cents: nextCents } : cell));
    const totalCents = cells.some((c) => c.cents === null) ? null : cells.reduce((s, c) => s + (c.cents ?? 0), 0);
    return { ...offer, cells, totalCents };
  });
  const afterRank = computeQuotesRanking(nextOffers, filterDelay, maxDays);
  const sym = params.table.currency;
  const afterImpactOffers: QuoteImpactOffer[] = nextOffers.map((o, i) => ({
    id: o.id, name: o.name, totalCents: o.totalCents ?? -1, deliveryDays: o.deliveryDays,
    ...(i === parsed.offerIndex ? { changedField: parsed.costHeader, previousFieldCents: prevCents, nextFieldCents: nextCents } : {}),
  }));

  const stateChanges: Record<string, unknown> = { [`$q${parsed.offerIndex}_${parsed.costColIndex}`]: nextCents };
  const cellRef = `quotes:cell:${targetOffer.id}:${targetCell.col}`;
  const addedProvenance: ProvenanceEntry[] = [
    {
      refId: cellRef, label: `${targetOffer.name} · ${parsed.costHeader}`, valueDisplay: formatCentsValue(nextCents, sym),
      origin: "observed", sourceId: params.source.id, sourceTitle: params.source.title, sourceKind: params.source.kind,
      sourceVersion: params.source.version, excerptId: params.excerpt.id, quote: parsed.highlightQuote,
      originalValue: formatCentsValue(prevCents, sym), anchor: { kind: "text", start: 0, end: parsed.highlightQuote.length, quote: parsed.highlightQuote },
    },
    {
      refId: `quotes:row:${targetOffer.id}`, label: targetOffer.name,
      valueDisplay: nextOffers[parsed.offerIndex]!.totalCents != null ? formatCentsValue(nextOffers[parsed.offerIndex]!.totalCents!, sym) : "—",
      origin: "calculated", formula: targetOffer.cells.map((c) => c.header).join(" + "),
      inputs: nextOffers[parsed.offerIndex]!.cells.map((c) => ({ label: c.header, value: c.cents === null ? "—" : formatCentsValue(c.cents, sym), refId: `quotes:cell:${targetOffer.id}:${c.col}` })),
      originalValue: targetOffer.totalCents != null ? formatCentsValue(targetOffer.totalCents, sym) : "—",
    },
  ];
  const winnerChanged = beforeRank.winner?.id !== afterRank.winner?.id;
  const summary = afterRank.winner
    ? winnerChanged
      ? `${afterRank.winner.name} passe devant${afterRank.gapCents !== null ? ` (${formatCentsValue(afterRank.gapCents, sym)})` : ""}`
      : `${afterRank.winner.name} reste en tête (${formatCentsValue(afterRank.winner.totalCents ?? 0, sym)})`
    : params.lang === "fr" ? "Aucune offre éligible" : "No eligible offer";

  return {
    ...base, status: "preview",
    title: `${targetOffer.name} · ${parsed.costHeader} ${deltaCents >= 0 ? "+" : ""}${formatCentsValue(deltaCents, sym)}`,
    summary, highlightQuote: parsed.highlightQuote,
    explanation: `${targetOffer.name} : ${formatCentsValue(targetOffer.totalCents ?? 0, sym)} → ${formatCentsValue(nextOffers[parsed.offerIndex]!.totalCents ?? 0, sym)}`,
    quotesAfter: { winner: afterRank.winner?.name ?? null, offers: afterImpactOffers, maxDays: filterDelay ? maxDays : null, gapCents: afterRank.gapCents },
    quoteTargetVendor: targetOffer.name, quoteDeltaCents: deltaCents, quoteField: parsed.costHeader,
    stateChanges, addedProvenance,
  };
}
