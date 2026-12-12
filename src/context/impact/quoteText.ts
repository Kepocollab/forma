import type { ContextLang, LocalSource, SourceAnchor, SourceExcerpt } from "@/context/types";
import { slugId } from "@/plan/planNames";
import { foldKey } from "@/plan/planTokens";
import { DAY_AMOUNT, readCount } from "./quoteLimits";
import { moneySymbols, parseCentsStrict, sumQuoteCells, type ParsedQuoteCell, type ParsedQuoteOffer, type ParsedQuotesTable } from "./quotesMath";

const AMOUNT = String.raw`(?:\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const CURRENCY = String.raw`(?:€|\$|£|\b(?:eur(?:os?)?|usd|gbp)\b)`;
export const moneyPattern = () => new RegExp(`(?:${CURRENCY}\\s*${AMOUNT}|${AMOUNT}\\s*${CURRENCY})`, "gi");
const OFFER = /(?:^|[\n;!?]|\.\s+|,\s+(?=[\p{Lu}]))[ \t]*[-–•*]?\s*(?:chez |from |devis (?:de |d’|d')?|offre (?:de |d’|d')?)?([\p{L}\d][\p{L}\d &'.’_-]{0,45}?)\s*(?:[:—–]|\s-\s|\s+(?:propose|demande|annonce|offre|facture|offers?|charges?|quotes?|asks?|à|at|pour|for)\s+|\s+(?=[$€£]?\d))/giu;
const SKIP_NAME = /^(?:delai|livraison|expedition|envoi|reception|temps|production|delivery|lead time|ships?|shipping|delivered|prix|tarif|total|cost|frais|budget|cap|ceiling|plafond|quota|quantity|quantite|sous|dans|under|within|il|je|i |lequel|quel|qui|the |need |compare|pour |for |cela |max|avant|moins de)\b/;
const INCLUDED = /(?:livraison|expedition|envoi|port|transport|shipping|delivery|freight)\s*(?:est\s+)?(?:inclus|offert|compris|gratu[it]+|include[ds]?|free)|(?:including|includes?|free)\s+(?:shipping|delivery|freight)|tout compris|all.in\b|livre(?:s|e|es)?\b.*\bttc\b/;
const SHIP = /(?:livraison|expedition|envoi|port|transport|shipping|delivery|freight)/;
const DISPATCH = /\b(?:expedi\w*|envoi|depart|production|fabrication|dispatch\w*|ships?|shipping|processing)\b/;
const ARRIVAL = /\b(?:reception|livre\w*|livraison|delivered|delivery|arriv\w*|received)\b/;

export function parseLeadTime(text: string): { days: number | null; dispatchOnly: boolean; raw: string } {
  const clean = foldKey(text);
  let dispatchOnly = false;
  let days: number | null = null;
  let raw = "";
  for (const match of clean.matchAll(new RegExp(DAY_AMOUNT, "g"))) {
    const prefix = clean.slice(0, match.index).split(/[,;.\n!?]/).pop() ?? "";
    const suffix = clean.slice(match.index + match[0].length).split(/[,;.\n!?]/)[0] ?? "";
    if (/\b(?:au lieu de|instead of|was|contre|from|auparavant|previously|je dois|i need|budget)\b/.test(prefix)) continue;
    if (/(?:\d+\s*(?:-|a|to|ou|or)\s*)$/.test(prefix) || /^\s*(?:ouvr[ée]s|business)\b/.test(suffix)) continue;
    const context = `${prefix} ${suffix.slice(0, 25)}`;
    if (DISPATCH.test(context) && !ARRIVAL.test(context)) {
      dispatchOnly = true;
      continue;
    }
    const value = readCount(match[1]!);
    if (days !== null && days !== value) return { days: null, dispatchOnly, raw: "" };
    days = value;
    raw = text.slice(match.index, match.index + match[0].length);
  }
  return { days, dispatchOnly: dispatchOnly && days === null, raw };
}

interface OfferBlock { excerpt: SourceExcerpt; source: LocalSource; name: string; text: string; start: number }

function blocks(source: LocalSource, excerpt: SourceExcerpt): OfferBlock[] {
  const text = excerpt.text;
  const starts = [...text.matchAll(OFFER)].filter((m) =>
    m[1] && !SKIP_NAME.test(foldKey(m[1].trim())) && !/^\d+$/.test(m[1].trim())
    && !/^(?:\d+\s*)?(?:jours?|days?|euros?|eur|usd|gbp)$/i.test(m[1].trim()));
  return starts.flatMap((m, i) => {
    const start = m.index + m[0].indexOf(m[1]!);
    const block = text.slice(start, starts[i + 1]?.index ?? text.length).trim();
    if (!moneyPattern().test(block) && !/\b(?:prix|tarif|quote|price|delai|delivery|lead time)\b/.test(foldKey(block))) return [];
    return [{ name: m[1]!.trim(), excerpt, source, text: block, start }];
  });
}

function anchorFor(block: OfferBlock, raw: string): SourceAnchor {
  const at = block.excerpt.anchor;
  const quote = raw || block.name;
  if (at.kind === "pdf") return { ...at, quote };
  if (at.kind === "image") return { ...at, extractedText: quote };
  const start = (at.kind === "text" ? at.start : 0) + block.start + Math.max(0, block.text.indexOf(quote));
  return { kind: "text", start, end: start + quote.length, quote };
}

function costs(block: OfferBlock, withShipping: boolean, columns: ParsedQuotesTable["costColumns"]): ParsedQuoteCell[] {
  const body = block.text.slice(block.name.length);
  const clean = foldKey(body);
  const matches = [...body.matchAll(moneyPattern())];
  const included = clean.match(INCLUDED)?.[0];
  const isShipping = (match: RegExpExecArray) => {
    const before = clean.slice(0, match.index).split(/[.,;+\n€$£]/).pop()?.trim() ?? "";
    const after = clean.slice(match.index + match[0].length).split(/[.,;+\n]/)[0]?.trim() ?? "";
    return (SHIP.test(before) && !/(?:inclu|compris|offert|free)/.test(before)) ||
      /^(?:de |pour |for )?(?:la )?(?:livraison|port|transport|shipping|delivery|freight)\b/.test(after) && !INCLUDED.test(after);
  };
  const shipping = matches.find(isShipping);
  const primary = matches.filter((m) => m !== shipping);
  const hasExtras = primary.length > 1 || (included && shipping);
  return columns.map(({ col, header }, i) => {
    const rawValue = i === 0 ? primary[0]?.[0] ?? "" : shipping?.[0] ?? included ?? "";
    const cents = hasExtras ? null : i === 1 && included && withShipping ? 0 : parseCentsStrict(rawValue);
    return { col, header, rawValue, cents, anchor: anchorFor(block, rawValue) };
  });
}

/** One source anchor per extracted amount. Excluded paragraphs never enter the parser. */
export function parseQuoteMessages(
  sources: LocalSource[], excerpts: SourceExcerpt[], prompt: string, lang: ContextLang,
): ParsedQuotesTable | null {
  const allowed = new Map(sources.filter((s) => s.kind !== "csv" && s.availability === "ready").map((s) => [s.id, s]));
  const parts = excerpts.flatMap((e) => {
    const source = allowed.get(e.sourceId);
    return source && e.selected ? blocks(source, e) : [];
  });
  const first = parts[0];
  if (!first || parts.length < 2 || parts.length > 100) return null;
  const symbols = moneySymbols(parts.map((p) => p.text).join(" "));
  if (!symbols.length) return null;
  const withShipping = SHIP.test(foldKey([prompt, ...parts.map((p) => p.text)].join(" ")));
  const fr = lang === "fr";
  const costColumns = [{ col: 1, header: fr ? "Prix" : "Price" }];
  if (withShipping) costColumns.push({ col: 2, header: fr ? "Livraison" : "Shipping" });
  const taken = new Set<string>();
  const offers: ParsedQuoteOffer[] = parts.map((part, rowIndex) => {
    const id = slugId(part.name, taken);
    taken.add(id);
    const cells = costs(part, withShipping, costColumns);
    const lead = parseLeadTime(part.text);
    return {
      id, name: part.name, rowIndex, nameAnchor: anchorFor(part, part.name), excerptId: part.excerpt.id, sourceId: part.source.id,
      cells, totalCents: symbols.length === 1 ? sumQuoteCells(cells) : null,
      deliveryDays: lead.days, dispatchOnly: lead.dispatchOnly, deliveryAnchor: anchorFor(part, lead.raw),
      unavailable: /\b(?:indisponible|out of stock|unavailable|rupture de stock)\b/.test(foldKey(part.text)),
    };
  });
  return {
    sourceKind: first.source.kind, sourceId: first.source.id, sourceTitle: first.source.title, sourceVersion: first.source.version,
    currency: symbols[0]!, mixedCurrency: symbols.length > 1, vendorHeader: fr ? "Offre" : "Offer", costColumns,
    delayColumn: { col: 3, header: fr ? "Réception" : "Arrival" }, offers,
  };
}
