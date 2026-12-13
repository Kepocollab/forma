type Lang = "en" | "fr";
export interface PlaceProgram { id: "place-board"; code: string; title: string }

const exclude = /\b(?:roadmaps?|sitemaps?|mind[- ]?maps?|map out|heatmaps?|treemaps?|cartes? (?:de (?:v[œo]eux|crédit|visite|paiement|r[ée]vision|m[ée]moire)|bancaires?|mentales?|heuristiques?)|cartographier (?:mon|ma|mes) (?:projet|budget|idées)|map (?:my |the )?(?:week|project|spending|budget|workflow|tasks|data))\b/iu;
const geoVerb = /^(?:(?:please|can you|could you|peux-tu|pouvez-vous|je (?:voudrais|veux)|aide-moi à)\s+)?(?:map|situe[rz]?|cartographie[rz]?|géolocalise[rz]?)(?:-moi)?\s+/iu;
const prefixFR = /^(?:(?:peux-tu|pouvez-vous|je (?:voudrais|veux)|aide-moi à)\s+)?(?:où (?:se trouve(?:nt)?|sont|est)|localise[rz]?|situe[rz]?|cartographie[rz]?|géolocalise[rz]?)(?:-moi)?\s+/iu;
const prefixEN = /^(?:(?:please|can you|could you)\s+)?(?:map|locate|where (?:is|are))\s+/iu;
const mapFR = /\b(?:sur\s+)?(?:(?:une|la)\s+)?(?:petite\s+)?carte(?:\s+(?:géographique|interactive))?(?:\s+(?:de|des|du|avec|pour)\s+|\s*:\s*|$)/iu;
const mapEN = /\b(?:on\s+)?(?:(?:an?|the)\s+)?(?:interactive\s+)?map(?:\s+(?:of|with|for)\s+|\s*:\s*|$)/iu;
const show = /^(?:(?:can you|could you|please|peux-tu|je veux|je voudrais|j['’]aimerais)\s+)?(?:show(?: me)?|create|make|build|give me|plot|pin|place[rz]?|affiche[rz]?|crée[rz]?|montre[rz]?|dessine[rz]?|fais)(?:-moi)?\s+/iu;
const address = /\d|\b(?:allée|chemin|quai|rue|route|avenue|place|road|lane|street|boulevard|square)\b/iu;

const uiQuestion = /(?:^|\s)(?:boutons?|buttons?|menus?|onglets?|tabs?|paramètres?|settings?|réglages?|préférences?|preferences?|commandes?|command|options?|raccourcis?|shortcuts?|curseurs?|sliders?|barre|toolbar|sidebar|interface|icônes?|icons?|panneaux?|panels?)(?=\s|$|[.,?!])/iu;


const quotedName = /"(?:[^"\\]|\\.)*"|«[^»]*»|“[^”]*”/gu;
const isQuoted = /^(?:"(?:[^"\\]|\\.)*"|«[^»]*»|“[^”]*”)$/u;

function splitOutside(text: string, separator: RegExp): string[] {
  const visible = text.replace(quotedName, span => "·".repeat(span.length));
  const parts: string[] = [];
  let start = 0;
  for (const match of visible.matchAll(separator)) {
    const end = match.index ?? 0;
    parts.push(text.slice(start, end).trim());
    start = end + match[0].length;
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

function placeNames(raw: string): string[] {
  return splitOutside(raw, /[;\r\n]+/gu).flatMap(group => {
    const clauses = splitOutside(group, /\s+(?:and|et|&|vs\.?|versus)\s+/giu)
      .map(clause => clause.replace(/,\s*$/u, ""));
    // Unquoted addresses can legitimately include conjunctions: only an explicit
    // delimiter or fully quoted addresses can separate two such searches.
    if (address.test(group)) return clauses.every(clause => isQuoted.test(clause)) ? clauses : [group];
    const fields = clauses.map(clause => splitOutside(clause, /,/gu));
    // Keep an isolated "city, country" together, or a parallel group of qualified
    // cities. Otherwise a comma + conjunction is an ordinary series of names.
    return fields.length > 0 && fields.every(field => field.length === 2) ? clauses : fields.flat();
  }).map(value => value.replace(/^(?:and|et)\s+/iu, "").trim())
    .map(value => isQuoted.test(value) ? value.slice(1, -1).trim() : value).filter(Boolean);
}

const noMap = /\b(?:no|without|sans|pas de|aucune)\s+(?:(?:the|a|an|la|un|une|de)\s+)?(?:maps?|cartes?)\b/iu;

function explicitMap(clause: string) {
  return !exclude.test(clause) && !noMap.test(clause) && (geoVerb.test(clause) || mapFR.test(clause) || mapEN.test(clause));
}

function chartInstruction(clause: string) {
  const chart = /\b(?:charts?|graphs?|graphiques?|courbes?)\b/iu;
  const request = /\b(?:show|plot|draw|create|build|make|display|start with|affiche[rz]?|montre[rz]?|trace[rz]?|dessine[rz]?|crée[rz]?|fais|commence par)\b/iu;
  const negated = /\b(?:no|without|sans|pas de)\s+(?:(?:a|un|une|de)\s+)?(?:charts?|graphs?|graphiques?|courbes?)\b/iu;
  return chart.test(clause) && request.test(clause) && !negated.test(clause);
}

function namedLocation(text: string): boolean {
  // Generic "where is x?" requests also occur in reports and in the UI.
  // Require a place-like name/address unless the user explicitly asks for a map.
  const name = text.replace(/^(?:the\s+|le\s+|la\s+|les\s+|l['’])/iu, "");
  const street = /\b(?:allée|chemin|quai|rue|avenue|street|lane|road|boulevard)\b/iu;
  return /^\p{Lu}/u.test(name) || /^\d+\s+\p{L}/u.test(name) || street.test(name);
}

type PlaceRequest = { lang: Lang; names: string[]; chartFirst: boolean; explicit: boolean };

/** Extract search text only. Nothing from the prompt is treated as a verified location. */
export function readPlaceRequest(prompt: string, preferred?: Lang): PlaceRequest | null {
  const clean = prompt.trim().replace(/[.?!\s]+$/u, "");
  if (!clean) return null;
  // An explicitly ordered chart and map are two actions, not one long address.
  const steps = splitOutside(clean, /(?:[,;]\s*|\s+)(?:and then|et puis|then|puis|ensuite)\s+|[.!?]\s+/giu);
  const mapAt = steps.findIndex(explicitMap);
  const chartFirst = mapAt > 0 && steps.slice(0, mapAt).some(chartInstruction);
  const otherChart = mapAt !== -1 && steps.some((step, i) => i !== mapAt && chartInstruction(step));
  const place = (otherChart ? steps[mapAt] : clean) ?? clean;
  if (exclude.test(place) || noMap.test(place)) return null;
  const explicit = explicitMap(place);
  if (!explicit && uiQuestion.test(place)) return null;
  const fr = prefixFR.test(place) || mapFR.test(place);
  if (!fr && !prefixEN.test(place) && !mapEN.test(place)) return null;
  const lang = preferred ?? (fr ? "fr" : "en");
  const raw = place.replace(show, "").replace(prefixFR, "").replace(prefixEN, "")
    .replace(mapFR, " ").replace(mapEN, " ").replace(/^(je veux|je voudrais|i want|i need|of|de)\s+/iu, "")
    .replace(/^[\s:]+|[\s:]+$/gu, "").trim();
  if (!explicit && !namedLocation(raw)) return null;
  return { lang, names: placeNames(raw), chartFirst, explicit };
}

export function placeProgramFromPrompt(prompt: string, preferred?: Lang): PlaceProgram | null {
  const request = readPlaceRequest(prompt, preferred);
  if (!request) return null;
  const { lang, names } = request;
  return {
    id: "place-board",
    title: lang === "fr" ? "Mes lieux" : "My places",
    code: [
      "root = Surface([places])",
      '$locations = ""',
      'places = PlaceBoard(' + JSON.stringify(names) + ', "' + lang + '", $locations)',
    ].join("\n"),
  };
}
