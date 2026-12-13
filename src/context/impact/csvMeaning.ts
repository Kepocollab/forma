import type { LocalSource, SourceExcerpt } from "@/context/types";
import { columns as ledgerColumns } from "@/ledger/columns";
import { foldKey } from "@/plan/planTokens";
import { parseDurationMinutes } from "./activityEngine";
import { moneySymbols, parseCentsStrict } from "./quotesMath";

interface Field { col: number; header: string; key: string; values: string[] }
const words = (value: string) => foldKey(value.normalize("NFC")).replace(/[^a-z0-9]+/gu, " ").trim();
const hasMoney = (value: string) => moneySymbols(value).length > 0;
const countOrMeasure = /\b(?:quantite|quantity|qty|count|stock|nombre|volume|poids|weight|longueur|length|distance|surface|ml|cl|litres?|liters?|mm|cm|km|kg|mg|grammes?|grams?|mph|celsius|fahrenheit|pourcentage|percentage)\b/u;
const isMeasured = (field: Pick<Field, "header" | "key">) => countOrMeasure.test(field.key) ||
  /%|[°µ]|\b(?:par|per)\s+(?:unite|unit|piece|kg|litre)\b/u.test(field.header.toLowerCase());

export function includedColsFor(source: LocalSource, excerpts: readonly SourceExcerpt[]): number[] {
  const size = source.csvHeaders?.length ?? 0;
  const chosen = excerpts.filter(e => e.sourceId === source.id && e.selected).flatMap(e => e.includedColumns ?? []);
  return [...new Set(chosen)].filter(col => Number.isInteger(col) && col >= 0 && col < size).sort((a, b) => a - b);
}

function visibleFields(source: LocalSource, cols: readonly number[]): Field[] {
  if (source.kind !== "csv" || !source.csvHeaders || !source.csvRows) return [];
  const { csvHeaders, csvRows } = source;
  return cols.map(col => {
    const header = csvHeaders[col] ?? "";
    return { col, header, key: words(header), values: csvRows.map(row => (row[col] ?? "").trim()) };
  });
}

const offerIdentity = /^(?:(?:nom du|name of the) )?(?:devis|quotation|quote|offre|offer|prestataire|fournisseur|vendeur|supplier|provider|vendor|seller)(?: name| nom)?$/u;
const plainIdentity = /^(?:nom|name|entreprise|company)$/u;
const priceRole = /\b(?:prix|price|cout|cost|montant|amount|tarif|frais|fees?|taxes?|total|charges?)\b/u;
const pricedService = /\b(?:base|setup|installation|shipping|delivery|materiel|hardware|licence|license|support|maintenance|livraison|impression|printing|location|transport|assurance)\b/u;
const quoteConstraint = /\b(?:le moins cher|la moins chere|cheapest|best quote|meilleure offre|meilleur devis)\b|\b(?:recevoir|receive|arrive|livrer|livre|delivered)\b.{0,50}\b(?:sous|dans|maximum|max|within|under|at most|\d+ jours?|\d+ days?)\b/u;
const quoteTask = /\b(?:compar(?:e[rzs]?|ing)|compare|rank|class(?:e[rzs]?|er)|choose|pick|chois(?:is|ir|issez)|selectionn(?:e|er|ez))\b.{0,40}\b(?:devis|quotations?|quotes?|offres?|offers?|prestataires?|fournisseurs?|suppliers?|vendors?)\b/u;
// An imperative in a refusal is not positive intent (e.g. “ne compare pas les devis”).
const negated = (verb: string) => new RegExp(String.raw`\b(?:(?:do not|don t|dont|never|sans|without|pas besoin de) (?:\w+ )?(?:${verb})|(?:ne|n) (?:\w+ ){0,2}(?:${verb}) (?:\w+ ){0,2}(?:pas|plus|jamais))\b`, "u");
const refusesQuote = negated("compar\\w*|rank|class\\w*|chois\\w*|choose|pick|selectionn\\w*");
const refusesActivity = negated("track\\w*|log|sui\\w*|enregistr\\w*|coch\\w*|calcul\\w*|totalis\\w*");
const atATime = /\b(?:secondes?|seconds?|sec|heures?|hours?|hrs?|semaines?|weeks?|ms|s|h|minutes?|mins?|min)\b/u;
const dayUnit = /\b(?:jours?|days?|j)\b/u;
const leadRole = /\b(?:delais?|lead time|arrival|arrivee|reception|livraison|delivery|expedition|dispatch|ships?|shipping)\b/u;
const availabilityRole = /^(?:disponibilite|disponible|available|availability|statut|status)$/u;
const knownCents = (value: string) => (parseCentsStrict(value) ?? -1) >= 0;

function isArrival(field: Field) {
  if (isMeasured(field) || atATime.test(field.key) || priceRole.test(field.key) || hasMoney(field.header)) return false;
  return (dayUnit.test(field.key) && (leadRole.test(field.key) || /^(?:jours?|days?)$/u.test(field.key))) ||
    (leadRole.test(field.key) && field.values.some(value => /^\d+\s*(?:days?|jours?|j|d)$/iu.test(value)));
}

/** Require both a supplier role and actually denominated costs. Never use the parser's locale currency fallback. */
export function quoteCsvColumns(source: LocalSource, cols: readonly number[], prompt = ""): number[] {
  const task = words(prompt);
  const requested = quoteTask.test(task) || quoteConstraint.test(task);
  if (task && (!requested || refusesQuote.test(task))) return [];
  const fields = visibleFields(source, cols);
  const identities = fields.filter(f => offerIdentity.test(f.key));
  const named = identities.length === 0 && requested ? fields.filter(f => plainIdentity.test(f.key)) : identities;
  const identity = named.length === 1 ? named[0] : undefined;
  if (!identity || !identity.values.some(Boolean)) return [];
  const rest = fields.filter(f => f !== identity);
  const money = rest.filter(f => !isMeasured(f) && (hasMoney(f.header) ||
    (priceRole.test(f.key) || pricedService.test(f.key)) && f.values.some(v => hasMoney(v) && knownCents(v))));
  if (!money.some(f => f.values.some(knownCents))) return [];
  // A clearly named but undenominated cost cannot be silently added or dropped.
  if (rest.some(f => !money.includes(f) && !isMeasured(f) && priceRole.test(f.key) && f.values.some(knownCents))) return [];
  return [identity, ...money, ...rest.filter(f => !money.includes(f) && (isArrival(f) || availabilityRole.test(f.key)))]
    .map(f => f.col).sort((a, b) => a - b);
}

const activityIdentity = /^(?:nom de l |nom de la |name of the )?(?:activites?|activit(?:y|ies)|seances?|sessions?|entrainements?|workouts?)$/u;
const activityTask = /\b(?:suiv(?:re|i|ez)|suis|track(?:ing)?|log|enregistr(?:e|er|ez)|coch(?:e|er|ez)|calcul(?:e|er|ez)|total(?:ise|iser)?)\b.{0,45}\b(?:activites?|activit(?:y|ies)|seances?|sessions?|entrainements?|workouts?)\b/u;
const minuteHeader = /\b(?:min|mins|minutes?)\b/u;
const otherTimeUnit = /\b(?:secondes?|seconds?|sec|heures?|hours?|hrs?|semaines?|weeks?|ms|s|h|jours?|days?)\b/u;
const directDuration = /^(?:duree|duration|temps|time)(?: (?:totale?|elapsed|spent))?$/u;
const minuteValue = /^\d+\s*(?:h(?:\s*\d{1,2})?\s*(?:min|m)?|min(?:utes?)?|m)$/iu;
const activityStatus = /^(?:statut|status|etat|state|fait|done|avancement)$/u;

/** Numbers in a count, timestamp, or comment are never minutes. */
export function activityCsvColumns(source: LocalSource, cols: readonly number[], prompt = ""): number[] {
  const task = words(prompt);
  const requested = activityTask.test(task);
  if (task && (!requested || refusesActivity.test(task))) return [];
  const fields = visibleFields(source, cols);
  const titles = fields.filter(f => activityIdentity.test(f.key) || requested && plainIdentity.test(f.key));
  const durations = fields.filter(f => !isMeasured(f) && !otherTimeUnit.test(f.key) &&
    (minuteHeader.test(f.key) || directDuration.test(f.key) && f.values.some(v => minuteValue.test(v)) &&
      f.values.every(v => /^(?:|[-–—?]|n\/a)$/iu.test(v) || minuteValue.test(v))));
  const statuses = fields.filter(f => activityStatus.test(f.key));
  if (titles.length !== 1 || durations.length !== 1 || statuses.length > 1 || titles[0] === durations[0] ||
    !durations[0]?.values.some(v => parseDurationMinutes(v) !== null)) return [];
  return [...titles, ...durations, ...statuses].map(f => f.col).sort((a, b) => a - b);
}

/** Only veto when all selected amount fields are explicitly physical. A missing amount is still a ledger issue. */
export function hasMeasuredAmounts(source: LocalSource, excerpts: readonly SourceExcerpt[]): boolean {
  if (source.availability !== "ready" || source.kind !== "csv") return false;
  const { amount, debit, credit } = ledgerColumns(source, excerpts);
  const amountFields = [amount, debit, credit].filter(col => col !== -1)
    .map(col => source.csvHeaders?.[col] ?? "");
  return amountFields.length > 0 && amountFields.every(header => isMeasured({ header, key: words(header) }));
}

