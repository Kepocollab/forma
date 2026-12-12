import type { ContextLang, ImpactProposal, LocalSource, ProvenanceEntry, SourceExcerpt } from "@/context/types";
import { computeFingerprint } from "@/context/sources/limits";
import { formatCentsValue } from "@/openui/contextFunctions";
import { readStateDecls } from "@/plan/planCode";
import { foldKey } from "@/plan/planTokens";
import { initialLimits } from "./quoteLimits";
import { makeBook, rankQuotes, readQuotes, type QuoteModel } from "./quoteModel";
import { rankingEntries, totalEntry } from "./quoteProvenance";
import { buildQuotesSurface } from "./quoteProgram";
import { moneySymbols, parseCentsStrict, sumQuoteCells, type ParsedQuoteOffer, type ParsedQuotesTable } from "./quotesMath";
import { moneyPattern, parseLeadTime } from "./quoteText";

export * from "./quotesMath";
export * from "./quoteProgram";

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
const UNCHANGED_RE = /\b(inchange\w*|unchanged|stay(?:s)?\s+(?:the\s+)?same|no\s+change|identique|n.a pas change)\b/;
const SUB_RE = /\b(retire|reduit|reduire|baisse|remise|reduction|en moins|de moins|remove|reduces?|discount|cut|minus|less|fewer)\b|-\s*\d/;
const ADD_RE = /\b(ajoute|ajouter|rajoute|augmente|hausse|en plus|de plus|supplement\w*|supp|add|adds|extra|increase|more|additional|plus)\b|\+\s*\d/;
const SET_RE = /\b(passe a|devient|fixe a|est de|au lieu de|confirme\w*|sets? .+ to|changes? .+ to|now costs?|now takes?|instead of|confirms?)\b/;
const parts = (s: string) => s.split(/(?<=[.!?;])\s+|\n+/g).map((p) => p.trim()).filter((p) => p && !UNCHANGED_RE.test(foldKey(p)));
const normalize = (s: string) => ` ${foldKey(s).replace(/[^\p{L}\d]+/gu, " ").trim()} `;

function vendorIn(text: string, table: ParsedQuotesTable) {
  const clean = normalize(text);
  const hits = table.offers.filter((o) => clean.includes(normalize(o.name)));
  return hits.length === 1 ? table.offers.indexOf(hits[0]!) : -1;
}

function direction(text: string) {
  if (SET_RE.test(text)) return 0;
  if (SUB_RE.test(text)) return -1;
  return ADD_RE.test(text) ? 1 : 0;
}

export function parseQuoteUpdateMessage(text: string, table: ParsedQuotesTable): QuoteUpdateParsed | null {
  for (const sentence of parts(text)) {
    const folded = foldKey(sentence);
    const offerIndex = vendorIn(sentence, table);
    if (offerIndex < 0 || sentence.includes("?")) continue;
    const matches = [...sentence.matchAll(moneyPattern())];
    const raw = matches[0]?.[0];
    if (!raw || matches.length > 1 && !/(?:instead of|au lieu de)/.test(folded) || !moneySymbols(raw).includes(table.currency)) continue;
    const amountCents = parseCentsStrict(raw);
    if (amountCents === null) continue;
    const words = folded.split(/[^a-z0-9]+/);
    const indices = table.costColumns.flatMap((col, i) => {
      const field = foldKey(col.header).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^(?:eur|usd|gbp|ttc|tva|fee|frais)$/.test(w));
      return field.some((w) => words.includes(w) || (w.length >= 6 && words.some((sw) => sw.startsWith(w.slice(0, 6))))) ? [i] : [];
    });
    const costColIndex = table.costColumns.length === 1 ? 0 : indices.length === 1 ? indices[0]! : -1;
    if (costColIndex < 0) continue;
    const sign = direction(folded);
    return {
      offerIndex, offer: table.offers[offerIndex]!, costColIndex, costHeader: table.costColumns[costColIndex]!.header,
      mode: sign ? "delta" : "set", amountCents: amountCents * (sign || 1), highlightQuote: sentence,
    };
  }
  return null;
}

function leadUpdate(text: string, table: ParsedQuotesTable) {
  for (const sentence of parts(text)) {
    const offerIndex = vendorIn(sentence, table);
    if (offerIndex < 0 || sentence.includes("?")) continue;
    const { days } = parseLeadTime(sentence);
    if (days === null) continue;
    const sign = direction(foldKey(sentence));
    const previous = table.offers[offerIndex]!.deliveryDays;
    if (sign && previous === null) continue;
    const next = sign ? (previous ?? 0) + sign * days : days;
    if (next < 0) continue;
    return { offerIndex, previous, next, sentence, delta: sign * days };
  }
  return null;
}

interface ImpactArgs {
  workspaceId: string; requestId: string; baseRevision: number; currentCode: string; currentState: Record<string, unknown>;
  table: ParsedQuotesTable; source: LocalSource; excerpt: SourceExcerpt; lang: ContextLang; appliedFingerprints: readonly string[];
}

function readLegacy(params: ImpactArgs): QuoteModel {
  const state = { ...Object.fromEntries(readStateDecls(params.currentCode)), ...params.currentState };
  const offers = params.table.offers.map((o, i) => {
    const cells = o.cells.map((c, j) => {
      const x = state[`$q${i}_${j}`];
      return { ...c, cents: typeof x === "number" ? x < 0 ? null : x : c.cents };
    });
    return { ...o, cells, totalCents: sumQuoteCells(cells) };
  });
  const limits = initialLimits(offers, "", params.table.currency);
  limits.filterDelay = state.$filterDelay === true;
  if (typeof state.$maxDays === "number") limits.maxDays = state.$maxDays;
  return { table: { ...params.table, offers }, limits, book: makeBook(params.table, params.lang, ""), reply: "" };
}

const impactRows = (offers: ParsedQuoteOffer[]) => offers.map((o) =>
  ({ id: o.id, name: o.name, totalCents: o.totalCents ?? -1, deliveryDays: o.deliveryDays }));

/** A single, unambiguous change. Re-reading a message is idempotent even without the raw source. */
export function buildQuotesImpactProposal(params: ImpactArgs): QuotesImpactProposal | null {
  const live = readQuotes(params.currentCode, params.currentState);
  const model = live ?? readLegacy(params);
  const { table, book, limits } = model;
  const { source, excerpt, lang } = params;
  if (book.mixed || vendorIn(excerpt.text, table) < 0) return null;
  const lead = leadUpdate(excerpt.text, table);
  const cost = parseQuoteUpdateMessage(excerpt.text, table);
  if (lead && cost || !lead && !cost) return null;
  const fr = lang === "fr";
  const index = lead?.offerIndex ?? cost!.offerIndex;
  const original = table.offers[index]!;
  const cell = cost ? original.cells[cost.costColIndex] : null;
  const old = lead ? lead.previous : cell?.cents ?? null;
  if (cost?.mode === "delta" && old === null) return null;
  const value = lead ? lead.next : cost!.amountCents + (cost!.mode === "delta" ? old ?? 0 : 0);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  const key = lead ? `$lead${index}` : `$q${index}_${cost!.costColIndex}`;
  const header = lead ? fr ? "Réception" : "Arrival" : cost!.costHeader;
  const highlightQuote = lead?.sentence ?? cost!.highlightQuote;
  const money = (n: number) => formatCentsValue(n, book.currency);
  const display = (n: number | null) => n === null ? "—" : lead ? `${n} ${fr ? "j" : "d"}` : money(n);
  const relative = lead?.delta || (cost?.mode === "delta" ? cost.amountCents : 0);
  const signature = relative ? computeFingerprint([book.sourceId, original.id, header, relative].join("|")) : source.fingerprint;
  const same = value === old || params.appliedFingerprints.includes(signature) || params.appliedFingerprints.includes(source.fingerprint);
  const cells = original.cells.map((c) => c === cell ? { ...c, cents: value } : c);
  const newOffer = { ...original, cells, totalCents: sumQuoteCells(cells), deliveryDays: lead ? value : original.deliveryDays };
  const next = table.offers.map((o, i) => index === i && !same ? newOffer : o);
  const before = rankQuotes(table.offers, limits);
  const after = rankQuotes(next, limits);
  const maxDays = limits.filterDelay ? limits.maxDays : null;
  const nextModel = { ...model, table: { ...table, offers: next } };
  const previous = before.winner?.totalCents;
  const updated = after.winner?.totalCents;
  const diff = previous != null && updated != null ? updated - previous : null;
  const summary = after.winner ? [after.winner.name, money(after.winner.totalCents!),
    diff ? `${diff > 0 ? "+" : ""}${money(diff)}` : ""].filter(Boolean).join(" · ")
    : after.tied.length ? fr ? "À égalité" : "Tied" : fr ? "Aucune offre éligible" : "No eligible offer";
  const detail = `${original.name} · ${header} ${display(old)} → ${display(value)}`;
  const refId = lead ? `quotes:delay:${original.id}` : `quotes:cell:${original.id}:${cell!.col}`;
  const start = (excerpt.anchor.kind === "text" ? excerpt.anchor.start : 0) + Math.max(0, excerpt.text.indexOf(highlightQuote));
  const entry: ProvenanceEntry = {
    refId, label: `${original.name} · ${header}`, valueDisplay: display(value), originalValue: display(old),
    origin: "observed", sourceId: source.id, sourceTitle: source.title, sourceKind: source.kind, sourceVersion: source.version,
    excerptId: excerpt.id, quote: highlightQuote, anchor: { kind: "text", start, end: start + highlightQuote.length, quote: highlightQuote },
  };
  const migrated = !live && !same ? buildQuotesSurface({ table: nextModel.table, lang, limits }) : null;
  return {
    id: `impact-${params.requestId}`, workspaceId: params.workspaceId, requestId: params.requestId, baseRevision: params.baseRevision,
    sourceVersions: { [source.id]: source.version }, sourceId: source.id, sourceFingerprint: source.fingerprint, quoteSignature: signature,
    excerptId: excerpt.id, kind: "quotes", lang, messageText: excerpt.text, highlightQuote, explanation: detail,
    status: same ? "applied" : "preview", alreadyApplied: same, title: same ? fr ? "Déjà pris en compte" : "Already included" : detail, summary,
    quotesBefore: { winner: before.winner?.name ?? null, offers: impactRows(table.offers), maxDays },
    quotesAfter: { winner: after.winner?.name ?? null, offers: impactRows(next), maxDays, gapCents: after.gapCents },
    quoteTargetVendor: original.name, quoteDeltaCents: cost && old !== null ? value - old : undefined, quoteField: header, quoteCurrency: book.currency,
    nextCode: migrated?.code, stateChanges: same ? {} : migrated?.initialState ?? { [key]: value },
    addedProvenance: same ? [] : [entry, ...rankingEntries(nextModel), ...(cost ? [totalEntry(newOffer, book.currency)] : [])],
  };
}
