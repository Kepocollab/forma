/**
 * Anti-hallucination natural-language intent classifier for Trait d’atelier accessories.
 * Understands specific items, typos, moods, self-choice styling, swaps & removals in FR/EN,
 * while strictly refusing to hijack notebook, planning, budget, web, file, or general chat prompts.
 */
import { ACCESSORIES_BY_CAT, ACCESSORY_BY_ID, CURATED_LOOKS } from "./catalog";
import { extractCustomStyleSubject, matchRoleBundle } from "./costumeRoles";
import type { AccessoryAction, AccessoryCategory, AccessoryId, AccessoryOutfit } from "./types";

const normalize = (raw: string): string =>
  raw.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9'\s+-]/g, " ").replace(/\s+/g, " ").trim();

const SELF_REFLEXIVE_RE = /\b(?:dessine[- ]?toi|redessine[- ]?toi|mets[- ]?toi|met[- ]?toi|fais[- ]?toi|donne[- ]?toi|trouve[- ]?toi|cree[- ]?toi|invente[- ]?toi|choisis[- ]?toi|compose[- ]?toi|offre[- ]?toi|stylise[- ]?(?:toi|doit|toit)|relook(?:e|er)?[- ]?(?:toi|doit)?|habille[- ]?toi|deguise[- ]?toi|transforme[- ]?toi|change[- ]?toi|accessoirise[- ]?toi|personnalise[- ]?toi|customise[- ]?toi|pimp(?:e)?[- ]?toi|ajoute[- ]?toi|coiffe[- ]?toi|enfile[- ]?toi|te donner|se donner|sur toi|sur ta tete|sur tes yeux|dans ta main|dans tes mains|pour toi|ton avatar|ton design|ton apparence|ta tete|draw yourself|draw on yourself|style yourself|dress yourself|turn yourself|pimp yourself|put on yourself|on your head|on your eyes|in your hand|give yourself|your design|your appearance|your avatar)\b/i;

const EXTERNAL_TOOL_RE = /\b(?:carnet|notebook|bloc[- ]?notes?|planning|agenda|calendrier|calendar|budget|depenses?|devis|factures?|tableau|tableur|excel|powerpoint|spreadsheet|liste|list|shopping|grocer(?:y|ies)|envelopes?|subscriptions?|bill|split|habits?|recipes?|fridge|chores?|pills?|hydration|sleep cycles?|routine|meal|menu|checklist|to-?do|taches?|recettes?|itineraire|cv|lettre|rapport|resume|synthese|pdf|csv|fichiers?|files?|dossiers?|folders?|explorateur|explorer|chrome|google|youtube|wikipedia|internet|navigateur|browser|site|url|e-?mail|mail|courriel|sms|texto|whatsapp|message|musique|spotify|playlist|minuteur|minutuer|minuter|timer|pomodoro|countdown|rebours|cuisson|kitchen|comparatif|comparaison|comparer?|comparison|vs|versus|matrices?|matrix|meilleur(?:e|s|es)?|best|top(?!\s+hat\b)|avis|reviews?|prix|prices?|tendances?|trends?|trending)\b/i;

const TIMER_DURATION_RE = /\b\d+\s*(?:min(?:utes?)?|mn|m|sec(?:ondes?|onds?)?|s|h(?:eures?|ours?)?)\b|\b\d+[- ]minute\b/i;
const STOPWATCH_HOLD_RE = /\b(?:tiens|tenir|prends|prendre|equipe|equiper|porte|porter|enfile|enfiler|hold|grab|equip|wear)\b/i;
const STOPWATCH_ACTION_RE = /\b(?:ouvre|open|lance|launch|demarre|start|set|regle|mets un|met un|fais[- ]?moi|donne[- ]?moi|create|make|show|pour|for)\b/i;

const NON_AVATAR_QUERY_RE = /\b(?:combien coute|prix d|ou acheter|achete[- ]?moi|acheter|buy me|where to buy|how much|order me|commande[- ]?moi|recette d|recipe for|histoire d|history of|definition d|c'est quoi|what is a|what are|quelle heure|what time|quel temps|meteo|weather|couronne dentaire|couronne des rois|galette|lunettes de toilette|blague|joke|moins cher|cheapest|worth buying|should i buy|tiktok)\b/i;

const NEGATION_NO_EQUIP_RE = /\b(?:ne te dessine (?:rien|pas)|ne mets (?:rien|pas)|ne porte pas|ne te deguise pas|ne te stylise pas|pas de (?:chapeau|couronne|lunettes|casquette|beret|bonnet|casque|visiere|masque|loupe|monocle|cafe|crayon|chrono|boussole|calculette|drapeau|lampe|accessoire|style|look)|rien sur toi|don't draw|do not draw|don't wear|do not wear|don't put on|don't dress|no (?:hat|crown|glasses|shades|accessories|costume))\b/i;

const REMOVE_VERB_RE = /\b(?:enleve|enlever|retire|retirer|ote|oter|vire|virer|reviens au naturel|reviens normal|comme avant|sans accessoire|sans rien|tout nu|a poil|take off|remove|clear your|strip|reset (?:your )?(?:look|style|accessories)|back to normal|go naked|no more)\b/i;

const REMOVE_ALL_RE = /\b(?:tout|tous|toutes|all|everything|au naturel|normal|comme avant|sans rien|tout nu|a poil|reset|accessoires?|accessories)\b/i;

const SELF_STYLE_RE = /\b(?:stylise[- ]?(?:toi|doit|toit)|re[- ]?stylise[- ]?(?:toi|doit)?|relook(?:e|er)?[- ]?(?:toi|doit)?|personnalise[- ]?toi|customise[- ]?toi|redessine[- ]?toi|(?:donne|trouve|cree|invente|choisis|compose|offre)[- ]?toi (?:du |un |ton |le |un autre |un nouveau |un ptit |un petit )?(?:style|look|design|accessoire|truc|tenue)|(?:te |se )donner (?:du |un |un autre |un nouveau |un ptit |un petit )?(?:style|look|design|tenue)|fais[- ]?toi (?:beau|belle|style|classe|cool|joli|mignon|un (?:ptit |petit |autre |nouveau )?look|un (?:autre |nouveau )?(?:style|design))|refais[- ]?toi(?: un (?:look|style|design))?|habille[- ]?toi(?!\s+(?:en|comme)\b)|rehabille[- ]?toi|deguise[- ]?toi(?!\s+(?:en|comme)\b)|accessoirise[- ]?toi|pimp(?:e)?[- ]?toi|(?:change|changer|modifie|modifier|refais|refaire|ameliore|ameliorer|personnalise|personnaliser|redessine|redessiner) (?:de |ton |ta |tes |le )?(?:look|style|tenue|design|apparence|tete|skin|avatar|personnage|visuel|accessoires?|accoutrement)|change[- ]?toi|rechange(?:r)?(?: de (?:look|style|tenue|design))?|(?:un )?(?:autre|nouveau) (?:look|style|design)|(?:mets|dessine)[- ]?toi (?:un truc|quelque chose|ce que tu veux|un (?:autre )?accessoire|un (?:autre )?style|un (?:autre )?look|autre chose)|choisis (?:toi[- ]?meme|un (?:autre )?accessoire|ton (?:style|look|design)|autre chose)|surprends[- ]?moi(?: avec (?:un|ton) (?:look|style|design|accessoire))?|style yourself|restyle yourself|dress(?: yourself)? up|give yourself (?:a |another |a new )?(?:look|makeover|style|design)|(?:change|modify|update|redesign|customize) your (?:look|style|outfit|design|appearance|avatar)|new (?:look|style|outfit|design)|switch (?:it up|your look|your style|your design)|pimp yourself|pick (?:an accessory|another accessory|something (?:else )?to wear|your own look)|surprise me with a look|wear (?:whatever you (?:want|like)|something else))\b/i;

const FOLLOWUP_CHANGE_RE = /^(?:(?:change|rechange|encore|un autre|une autre|autre chose|essaye autre chose|essaie autre chose|pas ca un autre|fais[- ]?en un autre|recommence|change encore|change tout|change le|change ca|try another|another one|something else|again|switch it|change it)(?:\s+(?:stp|svp|s'il te plait|please|encore|un peu|maintenant))?)$/i;

const SWAP_RE = /\b(?:change(?:r)? (?:de |ton |ta |tes |le |la )?|rechange(?:r)? (?:de |ton |ta |tes )?|un(?:e)? autre|autre paire|autre |nouveau |nouvelle |switch|different |another )\b/i;

const WEAR_CUE_RE = /\b(?:mets|met|mettre|porter|dessine|dessiner|prends|prendre|tiens|tenir|enfile|enfiler|coiffe|coiffer|equipe|equiper|passe[- ]?toi|passe en|mode|look|style|wear|put on|draw|grab|hold|equip|rock (?:a|an|some|the)|give yourself|try on|essaye|essaie)\b/i;
const IMPERATIVE_PORTE_RE = /^(?:(?:trait|peux[- ]?tu|tu peux|pourrais[- ]?tu|stp|svp|s'il te plait)\s+)?porte\b(?!-)/i;
const INFO_QUESTION_RE = /^(?:quel(?:le|s|les)?|comment|pourquoi|ou|quand|combien|which|what|how|why|where|when)\b/i;
const PURE_ITEM_GLUE_RE = /\b(?:un|une|des|le|la|les|l'|de|du|d'|et|avec|and|with|a|an|the|stp|svp|please|trait)\b/gi;
const hasWearCue = (clean: string): boolean => WEAR_CUE_RE.test(clean) || IMPERATIVE_PORTE_RE.test(clean);

function isPureAccessoryCombo(clean: string, matchedRules: readonly RegExp[]): boolean {
  if (matchedRules.length < 2 || /\d/.test(clean)) return false;
  let rest = clean;
  for (const rx of matchedRules) rest = rest.replace(new RegExp(rx.source, "gi"), " ");
  return rest.replace(PURE_ITEM_GLUE_RE, " ").replace(/\s+/g, "").length === 0;
}

const SURFACE_EDIT_VERB_RE = /^(?:ajoute(?:r|z)?|rajoute(?:r|z)?|add|include|append|insert|remove|retire(?:r|z)?|enleve(?:r|z)?|delete|supprime(?:r|z)?|drop|set|passe(?:r)?|change(?:r)?)\b/i;
const TRAIT_REMOVE_TARGET_RE = /\b(?:ton|ta|tes|your|de toi|sur toi|accessoires?|accessories|look|style|tenue|au naturel|normal|comme avant|tout nu|a poil|naked)\b/i;
const SURFACE_REMOVE_SCOPE_RE = /\b(?:de la liste|from the list|du panier|from (?:the )?cart|de l'addition|from (?:the )?bill|de la note|du tableau|from (?:the )?table|du budget|from (?:the )?budget)\b/i;

const CAT_PATTERNS: readonly { cat: AccessoryCategory; re: RegExp }[] = [
  { cat: "eyes", re: /\b(?:yeux|oeil|lunettes?|lunetes?|solaires?|verres?|monocle|masque|viseur|cache[- ]?oeil|cils|eyes?|glasses|shades|eyewear|goggles|eyepatch|lashes)\b/i },
  { cat: "head", re: /\b(?:tete|couvre[- ]?chef|chapeau|chapeua|chapo|couronne|courone|diademe|tiare|casquette|casquete|beret|bonnet|bonet|casque|visiere|toque|tricorne|bandeau|oreilles|aureole|head|hat|crown|tiara|cap|beret|beanie|helmet|visor|fedora|halo|headphones)\b/i },
  { cat: "hand", re: /\b(?:mains?|outil|crayon|stylo|cafe|caffee|tasse|mug|chrono|chronometre|montre|boussole|loupe a main|calculette|calculatrice|drapeau|jalon|lampe|torche|lanterne|baguette|fouet|stethoscope|micro|hands?|tool|pencil|coffee|stopwatch|compass|magnifier|calculator|flag|lamp|flashlight|wand|whisk|mic)\b/i },
];

/** Ordered from most specific to most general so "lunettes de soleil" beats "lunettes". */
const ITEM_RULES: readonly { id: AccessoryId; re: RegExp }[] = [
  // Eyes
  { id: "sunglasses-day", re: /\b(?:lunettes? de soleil|lunetes? de soleil|solaires?|sunglasses|shades)\b/i },
  { id: "eyepatch-pirate", re: /\b(?:cache[- ]?oeil|eyepatch|eye patch)\b/i },
  { id: "lashes-princess", re: /\b(?:cils(?: etoiles)?|sparkles? lashes|princess lashes)\b/i },
  { id: "loupe-watchmaker", re: /\b(?:loupe d'horloger|loupe horloger|horloger|watchmaker(?:'s)? loupe|watchmaker)\b/i },
  { id: "glasses-halfmoon", re: /\b(?:demi[- ]?lunes?|lunettes? de (?:relecture|lecture)|half[- ]?moon|reading glasses)\b/i },
  { id: "glasses-amber", re: /\b(?:filtre ambre|lunettes? (?:ambre|de nuit|anti[- ]?lumiere|bleu|ecran)|verres? ambre|amber glasses|night glasses|blue light)\b/i },
  { id: "monocle-chain", re: /\b(?:monocle|chainette)\b/i },
  { id: "sleep-mask", re: /\b(?:masque de (?:nuit|repos|sommeil)|masque pour dormir|sleep mask|eye mask)\b/i },
  { id: "architect-visor", re: /\b(?:viseur(?: de precision| d'architecte)?|precision visor|architect visor|eyepiece)\b/i },
  { id: "glasses-round", re: /\b(?:lunettes?(?: rondes?)?|lunetes?|besicles|glasses|spectacles)\b/i },
  // Head
  { id: "tiara-princess", re: /\b(?:diademe|tiare|tiara|couronne de princesse|princess crown)\b/i },
  { id: "crown-goal", re: /\b(?:couronne|courone|crown)\b/i },
  { id: "hat-chef", re: /\b(?:toque(?: de chef)?|chapeau de chef|chef(?:'s)? hat|toque)\b/i },
  { id: "hat-pirate", re: /\b(?:tricorne|chapeau de pirate|pirate hat)\b/i },
  { id: "hat-wizard", re: /\b(?:chapeau de (?:sorcier|sorciere|magicien)|wizard hat|witch hat)\b/i },
  { id: "helmet-astro", re: /\b(?:casque (?:d'astronaute|spatial|de cosmonaute)|astronaut helmet|space helmet)\b/i },
  { id: "hat-cowboy", re: /\b(?:chapeau de cowboy|cowboy hat|stetson)\b/i },
  { id: "headband-ninja", re: /\b(?:bandeau(?: ninja)?|ninja headband)\b/i },
  { id: "head-doctor", re: /\b(?:miroir de medecin|doctor mirror|head mirror)\b/i },
  { id: "ears-cat", re: /\b(?:oreilles de chat|cat ears)\b/i },
  { id: "halo-angel", re: /\b(?:aureole|halo)\b/i },
  { id: "headphones-dj", re: /\b(?:casque audio|casque dj|ecouteurs|headphones)\b/i },
  { id: "hat-sun", re: /\b(?:chapeau de (?:paille|soleil|voyage|plage)|chapeua de (?:paille|soleil)|sun ?hat|straw hat)\b/i },
  { id: "hat-fedora", re: /\b(?:chapeau(?: feutre| melon| classique)?|chapeua|chapo|fedora|top hat|hat)\b/i },
  { id: "cap-focus", re: /\b(?:casquette|casquete|baseball cap|\bcap\b)\b/i },
  { id: "beret-studio", re: /\b(?:beret)\b/i },
  { id: "beanie-cozy", re: /\b(?:bonnet|bonet|pompon|beanie|knit hat)\b/i },
  { id: "hardhat-build", re: /\b(?:casque(?: de chantier)?|hard ?hat|safety helmet|helmet)\b/i },
  { id: "visor-ledger", re: /\b(?:visiere(?: de comptable)?|accountant visor|green visor|visor)\b/i },
  // Hand
  { id: "wand-magic", re: /\b(?:baguette(?: magique)?|magic wand|wand)\b/i },
  { id: "tool-whisk", re: /\b(?:fouet(?: de cuisine)?|whisk)\b/i },
  { id: "tool-stethoscope", re: /\b(?:stethoscope)\b/i },
  { id: "tool-mic", re: /\b(?:micro(?:phone)?|mic)\b/i },
  { id: "tool-pencil", re: /\b(?:crayon|stylo|plume|pencil|pen)\b/i },
  { id: "tool-coffee", re: /\b(?:tasse(?: de (?:cafe|the))?|cafe|caffee|mug|(?:un|du) the|coffee|tea)\b/i },
  { id: "tool-stopwatch", re: /\b(?:chronometre|chrono|sablier|montre de poche|stopwatch)\b/i },
  { id: "tool-compass", re: /\b(?:boussole|compass)\b/i },
  { id: "tool-magnifier", re: /\b(?:loupe(?: a main)?|magnifying glass|magnifier)\b/i },
  { id: "tool-calculator", re: /\b(?:calculette|calculatrice|boulier|calculator)\b/i },
  { id: "tool-flag", re: /\b(?:drapeau|fanion|jalon|flag|pennant)\b/i },
  { id: "tool-lamp", re: /\b(?:lampe(?: torche| d'atelier)?|torche|lanterne|flashlight|lantern|lamp)\b/i },
];

const MOOD_BUNDLES: readonly { re: RegExp; items: readonly AccessoryId[] }[] = [
  { re: /\b(?:mode (?:vacances|plage|ete)|vacation mode|summer vibes|holiday mode)\b/i, items: ["sunglasses-day", "hat-sun"] },
  { re: /\b(?:mode (?:detective|sherlock|enquete)|detective mode|sherlock)\b/i, items: ["hat-fedora", "tool-magnifier"] },
  { re: /\b(?:mode (?:artiste|peintre|atelier)|artist mode|painter)\b/i, items: ["beret-studio", "tool-pencil"] },
  { re: /\b(?:mode (?:patron|boss|roi|reine|champion|victoire)|j'ai fini ma journee|celebre ca|celebrate|boss mode|king mode|victory|done for the day)\b/i, items: ["crown-goal", "tool-flag"] },
  { re: /\b(?:mode (?:nuit|dodo|repos|sommeil)|va dormir|t'as l'air fatigue|sleepy|bedtime|night mode)\b/i, items: ["sleep-mask"] },
  { re: /\b(?:il fait froid|matin frais|matin calme|cold morning|cozy morning|chilly)\b/i, items: ["beanie-cozy", "tool-coffee"] },
  { re: /\b(?:mode (?:comptable|audit|finance)|audit mode|accountant mode)\b/i, items: ["loupe-watchmaker", "visor-ledger", "tool-calculator"] },
  { re: /\b(?:mode (?:focus|sprint|travail|chrono)|focus mode|sprint mode)\b/i, items: ["cap-focus", "tool-stopwatch"] },
  { re: /\b(?:mode (?:chantier|travaux|construction|reparation)|builder mode|construction mode)\b/i, items: ["hardhat-build", "tool-lamp"] },
  { re: /\b(?:mode (?:explorateur|voyage|aventure)|explorer mode|adventure mode)\b/i, items: ["hat-sun", "tool-compass"] },
  { re: /\b(?:mal aux yeux|ecran tard|late night work|eye strain)\b/i, items: ["glasses-amber", "tool-lamp"] },
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

let choiceTurn = 0;

function pickDifferentInCategory(cat: AccessoryCategory, outfit: AccessoryOutfit, seed: number): AccessoryId {
  choiceTurn += 1;
  const list = ACCESSORIES_BY_CAT[cat];
  const current = outfit[cat];
  const pool = list.filter((a) => a.id !== current);
  const chosen = pool[(seed + choiceTurn) % pool.length] ?? list[0];
  return chosen ? chosen.id : "crown-goal";
}

function pickSelfChoice(clean: string, outfit: AccessoryOutfit): AccessoryAction {
  choiceTurn += 1;
  const seed = hashString(clean + (outfit.eyes ?? "") + (outfit.head ?? "") + (outfit.hand ?? "")) + choiceTurn;
  // If user mentioned a specific category ("mets un truc sur ta tête"), pick from that category!
  const mentionedCats = CAT_PATTERNS.filter((c) => c.re.test(clean)).map((c) => c.cat);
  const soloCat = mentionedCats.length === 1 ? mentionedCats[0] : undefined;
  if (soloCat) {
    return { kind: "equip", items: [pickDifferentInCategory(soloCat, outfit, seed)], selfChosen: true };
  }
  // Otherwise pick a curated coherent look that differs from current outfit
  const start = seed % CURATED_LOOKS.length;
  for (let i = 0; i < CURATED_LOOKS.length; i++) {
    const look = CURATED_LOOKS[(start + i) % CURATED_LOOKS.length];
    if (!look) continue;
    const alreadyExact = look.every((id) => outfit.eyes === id || outfit.head === id || outfit.hand === id);
    if (!alreadyExact) return { kind: "equip", items: look, selfChosen: true };
  }
  return { kind: "equip", items: CURATED_LOOKS[0] ?? ["crown-goal"], selfChosen: true };
}

export interface AccessoryIntentOptions {
  readonly hasActiveSurface?: boolean;
}

/**
 * Classifies whether a user prompt is asking Trait to draw, swap, choose, or remove
 * accessories on himself. Returns `null` for all non-avatar prompts (zero hallucination).
 */
export function classifyAccessoryIntent(
  raw: string,
  outfit: AccessoryOutfit,
  opts?: AccessoryIntentOptions,
): AccessoryAction | null {
  const clean = normalize(raw);
  if (!clean) return null;

  const isSelfReflexive = SELF_REFLEXIVE_RE.test(clean);
  const hasActiveSurface = Boolean(opts?.hasActiveSurface);

  // 1. Explicit negation ("ne te dessine rien", "ne mets pas de chapeau", "don't wear a hat")
  if (NEGATION_NO_EQUIP_RE.test(clean) && !REMOVE_VERB_RE.test(clean)) return null;

  // 2. Anti-hallucination shield: never hijack notebook/planning/budget/web/file/timer/buying prompts
  if (!isSelfReflexive && (EXTERNAL_TOOL_RE.test(clean) || NON_AVATAR_QUERY_RE.test(clean))) return null;
  if (!isSelfReflexive && TIMER_DURATION_RE.test(clean) && /\b(?:chronometre|chrono|sablier|stopwatch)\b/i.test(clean)) return null;

  // 3. Explicit removal ("enlève ton chapeau", "retire tout", "reviens au naturel", "take off your glasses")
  if (REMOVE_VERB_RE.test(clean)) {
    const cats = CAT_PATTERNS.filter((c) => c.re.test(clean)).map((c) => c.cat);
    const addressesTrait = isSelfReflexive || TRAIT_REMOVE_TARGET_RE.test(clean);
    const equippedMatch = cats.length > 0 && cats.some((c) => Boolean(outfit[c]));
    if (hasActiveSurface && !addressesTrait && (!equippedMatch || SURFACE_REMOVE_SCOPE_RE.test(clean))) {
      return null;
    }
    if (cats.length > 0 && !REMOVE_ALL_RE.test(clean)) return { kind: "remove", categories: cats };
    if (REMOVE_ALL_RE.test(clean) || addressesTrait) {
      return { kind: "remove", categories: ["eyes", "head", "hand"] };
    }
  }

  // When an OpenUI surface is already open, non-reflexive follow-ups (e.g. "add coffee", "ajoute une baguette")
  // must edit the open surface rather than dressing Trait.
  if (hasActiveSurface && !isSelfReflexive) return null;

  // 4. Explicit accessory items mentioned
  const matchedItems: AccessoryId[] = [];
  const matchedRules: RegExp[] = [];
  const usedCats = new Set<AccessoryCategory>();
  for (const rule of ITEM_RULES) {
    if (!rule.re.test(clean)) continue;
    if (rule.id === "tool-stopwatch" && !isSelfReflexive && (!STOPWATCH_HOLD_RE.test(clean) || STOPWATCH_ACTION_RE.test(clean))) continue;
    const cat = ACCESSORY_BY_ID.get(rule.id)?.cat;
    if (cat && !usedCats.has(cat)) {
      usedCats.add(cat);
      matchedItems.push(rule.id);
      matchedRules.push(rule.re);
    }
  }

  // 5. Swap ("change de chapeau", "une autre paire de lunettes", "different hat")
  if (SWAP_RE.test(clean)) {
    const cats = CAT_PATTERNS.filter((c) => c.re.test(clean)).map((c) => c.cat);
    const swapCat = cats.length === 1 ? cats[0] : undefined;
    if (swapCat) {
      return { kind: "swap", category: swapCat, item: pickDifferentInCategory(swapCat, outfit, hashString(clean)) };
    }
    if (SELF_STYLE_RE.test(clean) || /\b(?:accessoire|style|look|tenue|accessory)\b/i.test(clean)) {
      return pickSelfChoice(clean, outfit);
    }
  }

  // 6. Specific items matched: require explicit wear/self cue OR pure multi-item accessory combo (never bare product queries)
  if (matchedItems.length > 0) {
    const looksLikeQuestion = /\?$/.test(raw.trim()) && !/^(?:peux[- ]?tu|tu peux|pourrais[- ]?tu|can you|could you|would you)\b/i.test(clean);
    const isInfoQuestion = INFO_QUESTION_RE.test(clean);
    const explicitWear = !looksLikeQuestion && !isInfoQuestion && hasWearCue(clean);
    const pureCombo = !looksLikeQuestion && !isInfoQuestion && !SURFACE_EDIT_VERB_RE.test(clean) && isPureAccessoryCombo(clean, matchedRules);
    if (isSelfReflexive || explicitWear || pureCombo) {
      return { kind: "equip", items: matchedItems, selfChosen: false };
    }
    return null;
  }

  // 7. Contextual mood bundles ("mode vacances", "il fait froid", "j'ai fini ma journée")
  for (const mood of MOOD_BUNDLES) {
    if (mood.re.test(clean)) return { kind: "equip", items: mood.items, selfChosen: true };
  }

  // 7b. Built-in roles, costumes & professions ("mets-toi en princesse", "en chef", "pirate", "astronaute", "docteur"...)
  const role = matchRoleBundle(clean);
  if (role) {
    return { kind: "equip", items: role.items, selfChosen: false, clearOthers: role.clearOthers };
  }

  // 7c. Arbitrary unlisted costume/style/item ("mets-toi en viking", "dessine-toi une moustache", "habille-toi en père noël")
  const customSubject = extractCustomStyleSubject(clean);
  if (customSubject && !SELF_STYLE_RE.test(clean)) {
    return { kind: "custom_style", subject: customSubject };
  }

  // 8. Autonomous self-choice ("stylise-toi", "change ton look", "un autre style", or follow-up "encore" when wearing a look)
  const hasOutfit = Boolean(outfit.eyes || outfit.head || outfit.hand);
  if (SELF_STYLE_RE.test(clean) || (isSelfReflexive && CAT_PATTERNS.some((c) => c.re.test(clean))) || (hasOutfit && FOLLOWUP_CHANGE_RE.test(clean))) {
    return pickSelfChoice(clean, outfit);
  }

  return null;
}
