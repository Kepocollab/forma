/**
 * Contextual subject resolution for Monid tools: strips conversational/draw wrappers,
 * detects deictic references ("ce produit", "cette page", "ça"), and extracts the clean
 * product or topic name from a linked desktop window when available.
 */
import { extractMonidSubject, type MonidToolId } from "./monidIntent";

const plain = (s: string): string =>
  s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const WRAPPER_PREFIX_RE =
  /^(?:(?:s'?il te plait|stp|svp|please|bonjour|salut)\s+)?(?:(?:fais|fait|trace|dessine|cree|genere|donne|montre|sors|ouvre|mets|lance|prepare)[- ]?(?:moi\s+)?|(?:show|give|find)(?:\s+me)?\s+|(?:regarde|verifie?|check|cherche|analyse|compare|utilise)\s+)(?:(?:avec|via|sur|par)\s+monid\s+)?(?:(?:un|une|le|la|les|l'|des|the|a|an)\s+)?(?:(?:outil|fiche|carte|widget|trace|comparatif)\s+(?:monid\s+)?)?(?:(?:de|du|des|d'|sur|pour|of|for|on)\s+)?/i;

const INLINE_MONID_NOISE_RE =
  /\b(?:avec|via|sur|par|grace a|with|using)\s+monid\b|\bmonid\b(?=\s+(?:sur|de|du|des|d'|pour|avis|prix|tendances?|veille|news|actu))/gi;

const TRAILING_CONTEXT_RE =
  /\s+et\s+(?:fais|fait|mets|ouvre|pose|note|cree|trace|ajoute|take|make|open|add|jot)\b.*$|\s+(?:avec|via|par)\s+monid\s*[?!.,;]*$|\s+(?:sur|de|du|pour|dans|a propos de|on|for|about|of)\s+(?:cette page|cette fenetre|cet onglet|ce site|cet ecran|ce produit|cet article|ce sujet|ce modele|ce casque|[cç]a|cela|this page|this window|this tab|this site|this product|this item|this model|this|that|it)\s*[?!.,;]*$|\s+(?:la[- ]dessus|ici|here)\s*[?!.,;]*$/gi;

const DEICTIC_SINGLE = new Set([
  "ca", "cela", "ceci", "celui", "celui-ci", "celui la", "celle", "celle-ci", "celle la",
  "ceux", "ceux-ci", "ici", "la", "la-dessus", "dessus", "dedans", "it", "this", "that",
  "these", "those", "here", "same", "produit", "article", "page", "fenetre", "onglet",
  "sujet", "modele", "item", "product", "window", "topic", "subject",
]);

const DEICTIC_PHRASE_RE =
  /^(?:(?:sur|pour|de|du|des|d'|a propos de|about|on|for)\s+)?(?:ce|cet|cette|ces|le|la|l'|les|this|that|the|current)\s+(?:produit|article|modele|objet|item|appareil|truc|chose|page|fenetre|onglet|site|ecran|sujet|theme|domaine|marche|marque|entreprise|boite|societe|video|film|jeu|livre|casque|micro|microphone|telephone|smartphone|pc|ordinateur|laptop|tablette|clavier|souris|aspirateur|montre|tv|tele|product|page|window|tab|site|topic|subject|brand|company|model|item|device|screen)$/;

const DEICTIC_INTERROGATIVE_RE =
  /^(?:(?:c ?est quoi|qu ?est[- ]ce qu(?:e| )?|quels? sont|quelles? sont|quel est|quelle est|est[- ]ce qu(?:e| )?|what ?s|what is|what are|what do|how are|are|any)\s+)?(?:(?:le|la|les|l|des|the)\s+)?(?:(?:meilleur|bon)\s+prix|best\s+price|moins\s+cher|cheapest|prix|price|avis(?:\s+(?:clients?|utilisateurs?|acheteurs?|verifies?|en\s+ligne|produit))?|(?:customer|user|verified|product|buyer)\s+reviews?|reviews?)(?:\s+(?:sont(?:[- ]ils)?\s+(?:bons?|positifs?|negatifs?|fiables?|bien)|disent(?:\s+quoi)?|en\s+pensent(?:\s+quoi)?|are\s+(?:good|bad|positive|negative|reliable)|good|bad|say))?$/;

const DEICTIC_FRAGMENT_RE =
  /^(?:c ?est quoi|qu ?est[- ]ce que?|quels? sont|quelles? sont|quel est|quelle est|what ?s|what is|what are|sont(?:[- ]ils)? (?:bons?|positifs?|negatifs?|fiables?|bien)|are (?:good|bad|positive|negative|reliable)|bons?|good|disent(?: quoi)?|say)$/;

const APP_ONLY_RE =
  /^(?:google chrome|chrome|safari|arc|brave|firefox|microsoft edge|edge|opera|finder|textedit|notes|preview|apercu|terminal|iterm2?|code|visual studio code|cursor|slack|discord|notion|mail|messages|outlook|linked-window)$/i;

const SITE_SUFFIX_RE =
  /(?:\s+[-–—|·:]\s+(?:amazon(?:\.[a-z]{2,3})?|fnac(?:\.[a-z]{2,3})?|darty(?:\.[a-z]{2,3})?|boulanger(?:\.[a-z]{2,3})?|cdiscount(?:\.[a-z]{2,3})?|ldlc(?:\.[a-z]{2,3})?|rakuten|aliexpress|ebay|back\s*market|google(?:\s+chrome|\s+shopping)?|safari|arc|brave|firefox|edge|youtube|tiktok|twitter|x|reddit|wikipedia|wikipédia|github|instagram|linkedin|medium|techcrunch|the verge|les echos|le monde|accueil|home|boutique|store|shop|official|officiel|fr|en|us|apple\s*\([a-z]{2}\)|[a-z0-9-]+\.(?:fr|com|org|net|io|co|eu)))+\s*$/i;

const SITE_PREFIX_RE =
  /^(?:fen[êe]tre r[ée]elle\s*:\s*[^—–|-]+[-–—|]\s*|(?:amazon|fnac|darty|boulanger|cdiscount|ldlc|youtube|tiktok|wikipedia|wikipédia|reddit)(?:\.[a-z]{2,3})?\s*[:\-–—|]\s*)/i;

const PRICE_OR_RATING_RE =
  /^(?:[\d\s.,]+[€$£%]|[\d.,]+\s*(?:sur|\/)\s*5\b|livraison\s+gratuite|en\s+stock|ajouter\s+au\s+panier|https?:\/\/)/i;

const TRAILING_SPEC_RE =
  /\s+(?:casque\s+bluetooth|sans\s+fil|a\s+reduction\s+de\s+bruit|noise\s+cancelling|bluetooth|wireless|livraison\s+gratuite|en\s+stock|pas\s+cher|meilleur\s+prix|achat|vente)\b.*$/i;

/** True when a subject is empty, interrogative filler, or only points at the linked window. */
export function isDeicticMonidSubject(subject: string): boolean {
  const clean = plain(subject).replace(/[?!.,:;|~"'«»()]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length < 2) return true;
  return (
    DEICTIC_SINGLE.has(clean) ||
    DEICTIC_PHRASE_RE.test(clean) ||
    DEICTIC_INTERROGATIVE_RE.test(clean) ||
    DEICTIC_FRAGMENT_RE.test(clean)
  );
}

function cleanContextCandidate(line: string): string {
  let s = line
    .replace(/<\/?external_data[^>]*>/gi, " ")
    .replace(/^\[(?:OUTIL BUREAU|SOURCE JOINTE|Visuel)\s*[^\]]*\]\s*/i, "")
    .replace(SITE_PREFIX_RE, "")
    .replace(SITE_SUFFIX_RE, "")
    .replace(/\([^)]{1,32}\)/g, " ")
    .replace(/[\d\s.,]+[€$£]/g, " ")
    .replace(/[|;~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (s.split(" ").length >= 4) {
    const trimmed = s.replace(TRAILING_SPEC_RE, "").trim();
    if (trimmed.length >= 3) s = trimmed;
  }
  s = s.replace(/^[\s"'«»()\-–—:·.,]+|[\s"'«»()\-–—:·.,?!]+$/g, "").trim();
  const words = s.split(" ").filter((w) => w.length > 0).slice(0, 5);
  return words.join(" ").slice(0, 64).trim();
}

/** Pulls the cleanest product or topic phrase from a linked window's extracted context. */
export function extractSubjectFromLinkedContext(extraContext: string | undefined): string {
  if (!extraContext?.trim()) return "";
  const lines = extraContext.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const rawLine of lines) {
    if (/^<\/?external_data\b/i.test(rawLine) || /^\[(?:OUTIL BUREAU|SOURCE JOINTE)\b/i.test(rawLine)) continue;
    if (APP_ONLY_RE.test(rawLine) || PRICE_OR_RATING_RE.test(rawLine)) continue;
    const candidate = cleanContextCandidate(rawLine);
    if (candidate.length >= 2 && !APP_ONLY_RE.test(candidate) && !isDeicticMonidSubject(candidate)) {
      return candidate;
    }
  }
  return "";
}

/**
 * Resolves the concrete search subject for a Monid request:
 * 1) strips draw/Monid conversational wrappers and extracts the prompt's own subject;
 * 2) falls back to the linked window's subject whenever the prompt is empty or deictic.
 */
export function resolveMonidSubject(prompt: string, toolId: MonidToolId, extraContext?: string): string {
  let cleaned = prompt.trim().replace(INLINE_MONID_NOISE_RE, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 2; i += 1) {
    const next = cleaned.replace(WRAPPER_PREFIX_RE, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  cleaned = cleaned.replace(TRAILING_CONTEXT_RE, "").replace(/\s+/g, " ").trim();
  const direct = extractMonidSubject(cleaned, toolId).replace(TRAILING_CONTEXT_RE, "").trim();
  if (direct && !isDeicticMonidSubject(direct)) return direct;
  return extractSubjectFromLinkedContext(extraContext);
}

/** Returns a shorter 3-word retry query when a verbose 4+ word subject yields zero hits. */
export function shortenMonidQuery(query: string): string | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 3) return null;
  const shorter = words.slice(0, 3).join(" ").trim();
  return shorter.length >= 3 && shorter !== query.trim() ? shorter : null;
}
