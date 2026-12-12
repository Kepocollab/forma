type Lang = "en" | "fr";
export interface PlaceProgram { id: "place-board"; code: string; title: string }

const exclude = /\b(?:roadmaps?|sitemaps?|mind[- ]?maps?|map out|heatmaps?|treemaps?|cartes? (?:de (?:v[œo]eux|crédit|visite|paiement)|bancaires?|mentales?|heuristiques?)|cartographier (?:mon|ma|mes) (?:projet|budget|idées)|map (?:my |the )?(?:week|project|spending|budget|workflow|tasks|data))\b/iu;
const prefixFR = /^(?:(?:peux-tu|pouvez-vous|je (?:voudrais|veux)|aide-moi à)\s+)?(?:où (?:se trouve(?:nt)?|sont|est)|localise[rz]?|situe[rz]?|cartographie[rz]?|géolocalise[rz]?)(?:-moi)?\s+/iu;
const prefixEN = /^(?:(?:please|can you|could you)\s+)?(?:map|locate|where (?:is|are))\s+/iu;
const mapFR = /\b(?:sur\s+)?(?:(?:une|la)\s+)?(?:petite\s+)?carte(?:\s+(?:géographique|interactive))?(?:\s+(?:de|des|du|avec|pour)\s+|\s*:\s*|$)/iu;
const mapEN = /\b(?:on\s+)?(?:(?:an?|the)\s+)?(?:interactive\s+)?map(?:\s+(?:of|with|for)\s+|\s*:\s*|$)/iu;
const show = /^(?:(?:can you|could you|please|peux-tu|je veux|je voudrais|j['’]aimerais)\s+)?(?:show(?: me)?|create|make|build|give me|plot|pin|place[rz]?|affiche[rz]?|crée[rz]?|montre[rz]?|dessine[rz]?|fais)(?:-moi)?\s+/iu;
const address = /\d|\b(?:allée|chemin|quai|rue|route|avenue|place|road|lane|street|boulevard|square)\b/iu;

const uiQuestion = /(?:^|\s)(?:boutons?|buttons?|menus?|onglets?|tabs?|paramètres?|settings?|réglages?|préférences?|preferences?|commandes?|command|options?|raccourcis?|shortcuts?|curseurs?|sliders?|barre|toolbar|sidebar|interface|icônes?|icons?|panneaux?|panels?)(?=\s|$|[.,?!])/iu;

/** Extract search text only. Nothing from the prompt is treated as a verified location. */
export function placeProgramFromPrompt(prompt: string, preferred?: Lang): PlaceProgram | null {
  const clean = prompt.trim().replace(/[.?!\s]+$/u, "");
  if (!clean || exclude.test(clean)) return null;
  if (/(?:^|\s)(?:where|où)\s/iu.test(clean) && uiQuestion.test(clean) && !mapFR.test(clean) && !mapEN.test(clean)) return null;
  const fr = prefixFR.test(clean) || mapFR.test(clean);
  if (!fr && !prefixEN.test(clean) && !mapEN.test(clean)) return null;
  const lang = preferred ?? (fr ? "fr" : "en");
  const raw = clean.replace(show, "").replace(prefixFR, "").replace(prefixEN, "")
    .replace(mapFR, " ").replace(mapEN, " ").replace(/^(je veux|je voudrais|i want|i need|of|de)\s+/iu, "")
    .replace(/^[\s:]+|[\s:]+$/gu, "").trim();
  const names = raw.split(address.test(raw) ? /[;\r\n]+/u : /[,;\r\n]+|\s+(?:and|et|&|vs\.?|versus)\s+/iu)
    .map(label => label.replace(/^(?:and|et)\s+/iu, "").trim()).filter(Boolean);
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
