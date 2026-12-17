/**
 * Role, profession, character, costume & arbitrary style matcher for Trait d'atelier.
 * Covers instant hand-crafted costumes (princesse, chef, pirate, sorcier, docteur,
 * astronaute, cowboy, ninja, chat, ange, DJ...) AND extracts any unlisted style/costume
 * subject so the live AI SVG sketcher can draw it directly onto Trait.
 */
import type { AccessoryId } from "./types";

export interface RoleBundle {
  readonly re: RegExp;
  readonly items: readonly AccessoryId[];
  readonly clearOthers?: boolean;
}

/** Ordered most-specific first. Every role clears incompatible previous slots cleanly. */
export const ROLE_BUNDLES: readonly RoleBundle[] = [
  { re: /\b(?:princesse|princess|fee|fairy|reine|queen|royal(?:e)?)\b/i, items: ["tiara-princess", "lashes-princess", "wand-magic"], clearOthers: true },
  { re: /\b(?:roi|king|prince|empereur|emperor)\b/i, items: ["crown-goal", "tool-flag"], clearOthers: true },
  { re: /\b(?:chef(?:fe)?(?: cuisinier| cuisiniere| patissier)?|cuisinier|cuisiniere|cuistot|patissier|patissiere|boulanger|boulangere|cook|baker)\b/i, items: ["hat-chef", "tool-whisk"], clearOthers: true },
  { re: /\b(?:pirate|corsaire|flibustier|boucanier|capitaine crochet|captain hook)\b/i, items: ["hat-pirate", "eyepatch-pirate", "tool-compass"], clearOthers: true },
  { re: /\b(?:sorcier|sorciere|magicien|magicienne|mage|wizard|witch|harry potter|enchanteur|merlin)\b/i, items: ["hat-wizard", "glasses-round", "wand-magic"], clearOthers: true },
  { re: /\b(?:docteur|medecin|infirmier|infirmiere|chirurgien|chirurgienne|soignant|veterinaire|doctor|nurse|surgeon|medic)\b/i, items: ["head-doctor", "tool-stethoscope"], clearOthers: true },
  { re: /\b(?:astronaute|cosmonaute|spationaute|astronaut|spaceman|espace|space)\b/i, items: ["helmet-astro"], clearOthers: true },
  { re: /\b(?:cow[- ]?boy|cowgirl|sherif|sheriff|western)\b/i, items: ["hat-cowboy"], clearOthers: true },
  { re: /\b(?:ninja|shinobi|samourai|samurai|karate|naruto)\b/i, items: ["headband-ninja"], clearOthers: true },
  { re: /\b(?:chat|chaton|chatte|neko|cat|kitty|kitten)\b/i, items: ["ears-cat"], clearOthers: true },
  { re: /\b(?:ange|angel|cherubin|saint(?:e)?)\b/i, items: ["halo-angel"], clearOthers: true },
  { re: /\b(?:dj|musicien|musicienne|chanteur|chanteuse|rappeur|rappeuse|rockstar|singer|musician|podcasteur|podcaster|star)\b/i, items: ["headphones-dj", "tool-mic"], clearOthers: true },
  { re: /\b(?:detective|sherlock|enqueteur|enquetrice|inspecteur|espion|espionne|spy|policier|police)\b/i, items: ["hat-fedora", "tool-magnifier"], clearOthers: true },
  { re: /\b(?:artiste|peintre|dessinateur|dessinatrice|illustrateur|illustratrice|artist|painter|parisien|parisienne|french)\b/i, items: ["beret-studio", "tool-pencil"], clearOthers: true },
  { re: /\b(?:architecte|designer|architect)\b/i, items: ["architect-visor", "tool-pencil"], clearOthers: true },
  { re: /\b(?:comptable|banquier|banquiere|auditeur|financier|accountant|banker)\b/i, items: ["visor-ledger", "loupe-watchmaker", "tool-calculator"], clearOthers: true },
  { re: /\b(?:ouvrier|ouvriere|batisseur|constructeur|ingenieur|bricoleur|pompier|firefighter|builder|worker|engineer|chantier)\b/i, items: ["hardhat-build", "tool-lamp"], clearOthers: true },
  { re: /\b(?:explorateur|exploratrice|aventurier|aventuriere|voyageur|touriste|explorer|adventurer|traveler)\b/i, items: ["hat-sun", "sunglasses-day", "tool-compass"], clearOthers: true },
  { re: /\b(?:dev|developpeur|developpeuse|programmeur|codeur|hacker|geek|gamer|streamer)\b/i, items: ["headphones-dj", "glasses-amber", "tool-coffee"], clearOthers: true },
  { re: /\b(?:sportif|sportive|coach|coureur|runner|athlete|boxeur)\b/i, items: ["cap-focus", "tool-stopwatch"], clearOthers: true },
  { re: /\b(?:prof|professeur|enseignant|enseignante|chercheur|scientifique|avocat|avocate|ecrivain|journaliste|intello|teacher|professor|scientist|lawyer|writer)\b/i, items: ["glasses-halfmoon", "tool-pencil"], clearOthers: true },
  { re: /\b(?:gentleman|chic|classe|bourgeois|aristocrate|dandy|lord|lady)\b/i, items: ["hat-fedora", "monocle-chain"], clearOthers: true },
  { re: /\b(?:patron|boss|pdg|ceo|champion|championne|legende|legend|cool|stylax|bg)\b/i, items: ["sunglasses-day", "crown-goal"], clearOthers: true },
];

/** Explicit phrasing asking Trait to transform / dress up / adopt a role or look. */
export const ROLE_CONTEXT_RE =
  /\b(?:mets[- ]?toi en|met[- ]?toi en|habille[- ]?toi en|deguise[- ]?toi en|transforme[- ]?toi en|change[- ]?toi en|passe en(?: mode)?|deviens|sois|fais (?:le|la|l'|un|une)|joue (?:le|la)|costume d(?:e|')|tenue d(?:e|')|look d(?:e|')|style d(?:e|')|en mode|dress(?: yourself)? (?:up )?as|turn(?: yourself)? into|become(?: a| an)?|be a|be an|cosplay(?: as)?|put on a|wear a)\b/i;

const SHORT_EN_ROLE_RE = /^(?:en|mode|style|look|costume|tenue)\s+([a-z0-9' -]{2,36})$/i;

const CUSTOM_ROLE_EXTRACTORS: readonly RegExp[] = [
  /\b(?:mets[- ]?toi|met[- ]?toi|habille[- ]?toi|deguise[- ]?toi|transforme[- ]?toi|change[- ]?toi)\s+(?:en|comme(?:\s+(?:une|un))?)\s+([a-z0-9' -]{2,42})/i,
  /\b(?:deviens|sois)\s+(?:(?:une|un|la|le|ma|mon)\s+)?([a-z0-9' -]{2,42})/i,
  /\b(?:costume|tenue|deguisement|look|style|apparence)\s+(?:(?:des|du|de)\s+|d')([a-z0-9' -]{2,42})/i,
  /\b(?:dessine[- ]?toi|mets[- ]?toi|met[- ]?toi|ajoute[- ]?toi|porte|enfile|fais[- ]?toi)\s+(?:(?:une|un|des|les|la|le|tes|ta|ton)\s+)?([a-z0-9' -]{2,42})/i,
  /\b(?:dress(?: yourself)?(?: up)? as|turn(?: yourself)? into|become|cosplay(?: as)?|be)\s+(?:(?:an|a|the)\s+)?([a-z0-9' -]{2,42})/i,
  /\b(?:draw yourself|put on|wear|give yourself)\s+(?:(?:some|an|a|the)\s+)?([a-z0-9' -]{2,42})/i,
  SHORT_EN_ROLE_RE,
];

/** Phrases that look grammatically similar to "mets-toi en ..." or "mets-toi ..." but are NOT avatar costumes. */
const NON_COSTUME_SUBJECT_RE =
  /\b(?:veille|sombre|clair|dark|light|plein ecran|fullscreen|pause|silencieux|muet|mute|avion|travail|boulot|route|marche|place|ligne|francais|anglais|english|french|carnet|minuteur|timer|tableau|budget|planning|calendrier|agenda|mail|email|fichier|dossier|chrome|google|pdf|csv|rien|chose|truc|style|look|tenue|design|accessoire|autre)\b/i;

export function matchRoleBundle(clean: string): RoleBundle | null {
  const hasRoleCue = ROLE_CONTEXT_RE.test(clean) || SHORT_EN_ROLE_RE.test(clean);
  const words = clean.split(" ").filter(Boolean);
  // Allow short direct invocations like "princesse", "pirate", "mode chef", "en princesse"
  const shortDirect = words.length <= 3 && !/\?/.test(clean);
  if (!hasRoleCue && !shortDirect) return null;
  for (const bundle of ROLE_BUNDLES) {
    if (bundle.re.test(clean)) return bundle;
  }
  return null;
}

/**
 * Extracts an arbitrary unlisted costume/item subject ("viking", "moustache", "père noël",
 * "plongeur", "super-héros") when the user clearly asked Trait to change its visual appearance.
 */
export function extractCustomStyleSubject(clean: string): string | null {
  for (const rx of CUSTOM_ROLE_EXTRACTORS) {
    const m = rx.exec(clean);
    const raw = m?.[1]?.replace(/\b(?:stp|svp|s'il te plait|please|maintenant|vite|la|toi)\b/gi, "").trim();
    if (!raw || raw.length < 2 || raw.length > 40) continue;
    if (NON_COSTUME_SUBJECT_RE.test(raw)) continue;
    if (raw.split(" ").length > 5) continue;
    return raw;
  }
  return null;
}
