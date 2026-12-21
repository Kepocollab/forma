/* Routeur Monid (tendances, avis produit, veille web) — explicite, flou FR/EN, exclusions strictes. */
import type { MonidPlatform } from "@/openui/components/outils/monid/monidShared";
import { buildFallbackProgram, buildPluginProgram } from "./outilsCatalog";

export type MonidToolId = "monid-trend" | "monid-review" | "monid-signal";

export const ALL_MONID_IDS: readonly MonidToolId[] = ["monid-trend", "monid-review", "monid-signal"] as const;

export interface MonidToolMeta {
  readonly id: MonidToolId;
  readonly component: "MonidTrendPulse" | "MonidReviewGauge" | "MonidSignalSheet";
  readonly stmtId: string;
  readonly stateVar: string;
  readonly ink: "prussian" | "forest" | "amber";
  readonly titleFr: string;
  readonly titleEn: string;
}

export const MONID_META: Readonly<Record<MonidToolId, MonidToolMeta>> = {
  "monid-trend": { id: "monid-trend", component: "MonidTrendPulse", stmtId: "mTrend", stateVar: "$stMonidTrend", ink: "prussian", titleFr: "Monid · Tendances", titleEn: "Monid · Trends" },
  "monid-review": { id: "monid-review", component: "MonidReviewGauge", stmtId: "mReview", stateVar: "$stMonidReview", ink: "forest", titleFr: "Monid · Avis", titleEn: "Monid · Review" },
  "monid-signal": { id: "monid-signal", component: "MonidSignalSheet", stmtId: "mSignal", stateVar: "$stMonidSignal", ink: "amber", titleFr: "Monid · Veille", titleEn: "Monid · Signal" },
};

const J = JSON.stringify;
const ID_SET: ReadonlySet<string> = new Set(ALL_MONID_IDS);

export function isMonidToolId(id: string | undefined): id is MonidToolId {
  return typeof id === "string" && ID_SET.has(id);
}

export function openMonidToolsInCode(code: string): MonidToolId[] {
  return ALL_MONID_IDS.filter((id) => code.includes(`${MONID_META[id].component}(`));
}

/* ── Normalisation & exclusions ── */
const normalize = (s: string): string =>
  s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const plain = (s: string): string => normalize(s).replace(/\s+/g, " ").trim();

const LOCAL_TOOL_RE = /\b(?:minuteur|timer|chronometre|pomodoro|liste de courses|liste d'achats|courses|groceries|shopping list|recettes?|recipes?|menu|addition|bill split|enveloppes?|budget perso|abonnements?|subscriptions?|tirelire|savings jar|au kilo|per kg|unit price|pilulier|pill box|hydratation|water intake|habitudes?|habit grid|arrosage|watering|plantes?|plants?|frigo|fridge|sommeil|sleep cycles?|routine du matin|morning routine|depart|partir|compte a rebours|countdown|corvees?|chores?|prets?|loans?|eau)\b|€\s*\/\s*(?:kg|kilos?)|euros?\s*\/\s*(?:kg|kilos?)/;
const WORK_BLOCKED_RE = /\b(?:git|github|gitlab|commit|branch|branche|merge|rebase|pull request|pr|ci|issues?|tickets?|gmail|mails?|e-?mails?|courriels?|drive|google docs?|calendar|calendrier|agenda|reunions?)\b/;
const NOTES_BLOCKED_RE = /\bnote\b(?!\s*\d)|\b(?:notes|carnet|notebook|memo|journal|pour et contre)\b/;
const GREETING_PREFIX_RE = /^(?:bonjour|salut|hello|coucou|hey|hi|bonsoir)[\s,!:;.–—-]*/i;
const EXCLUDED_RE = /\b(?:a mon avis|(?:ton|votre|mon|son)\s+avis|un avis (?:honnete|objectif|rapide|juridique|medical)|avis d'(?:imposition|echeance|expiration|passage|recherche|confidentialite|expulsion|non[- ]imposition)|avis (?:de|du)\s+(?:confidentialite|recherche|passage|echeance|expiration|expulsion|imposition|loyer|medecin)|avis (?:sur|de)\s+(?:ma|la|cette|mon|ce|le)\s+(?:pr|pull request|doc|mail|email|texte|contrat|paragraphe|cv)|code review|pull request review|review comments?|reviews?\s+(?:on|of)\s+(?:my|the|this)\s+(?:pr|pull request|code|doc|resume|cv)|review my resume|deal with|en mode veille)\b|\bc'est bien(?:\s*,)?\s+merci\b|\bfais(?:-|\s+)(?:moi\s+)?un point sur (?:mes taches|ma journee)\b/;
const EXPLICIT_BYPASS_RE = /\b(?:meilleur prix|best price|tendances?|trends?|trending|news|actualites?|actu|avis|reviews?|comparatif|veille|monid)\b/;
const PLACE_BLOCKED_RE = /\b(?:compare|comparer|comparaison)\b[^.!?]{0,40}\b(?:appart|appartement|logement|studio|maison|ville|quartier|demenager|demenagement)\b|\b(?:acheter|achat|louer)\b[^.!?]{0,20}\b(?:maison|appartement|appart|logement|terrain)\b|\b(?:rent or buy|buy or rent)\b[^.!?]{0,24}\b(?:place|apartment|house|flat|condo|home|property)\b|\b(?:should i buy|buy)\b[^.!?]{0,20}\b(?:apartment|house|flat|condo|property)\b/;
const COMPARE_VS_BLOCKED_RE = /\b(?:vs\.?|versus)(?!\w)/;
const PRICE_COMPARE_RE = /\bcompare(?:r)?\s+(?:les\s+)?prix\b/;
const COMPARATIF_ALLOW_RE = /\b(?:prix|price|avis|reviews?|moins cher|cheapest|bon plan|promo|deal|monid)\b/;

/* ── Intentions ── */
const TREND_RE = /\b(?:ca buzz|ca cartonne|qui cartonne|truc qui buzz|ce qui marche sur|buzz|tendances?|trending|viral|top tiktok|top youtube|top x|tourne sur|fait parler|hype|reseaux sociaux|social media|les reseaux|tiktok|youtube|twitter|sur x)\b|\b(?:tendances?|buzz|hype|posts?|tweets?)\s+x\b|\bx\s+(?:trends?|trending)\b|\bon\s+x\b/;
const REVIEW_RE = /\b(?:les\s+avis\b|avis\s+(?:sur|de|du|des|d'|[a-z0-9]{2,})|monid\b[^.!?]{0,28}\b(?:avis|reviews?|prix|price|achat|acheter)|(?:avis|reviews?|prix|price)\b[^.!?]{0,28}\bmonid|compare(?:r)?\s+les\s+prix\s+(?:de|du|des|d'|sur|pour)|scrap\w*[^.!?]{0,24}(?:avis|prix|produit)|reviews?|comparatif|ca vaut le coup|ca vaut|vaut le coup|vaut son prix|worth buying|worth it|should i buy|t'en penses quoi|tu penses quoi|qu'est[- ]ce que tu penses|les gens pensent quoi|des retours sur|retours sur|j'hesite\s+(?:sur|entre|a acheter)|(?:je veux|j'aimerais|je compte|ou)\s+acheter|meilleur prix|moins cher|best price|cheapest|bon plan|promo|deal|c'est bien|combien coute|quel prix|(?:prix|price)\s+[a-z0-9]{2,}|recommande[- ]moi\s+(?:un |une |des |le |la |les )?(?:bon )?(?:casque|telephone|smartphone|pc|ordinateur|laptop|ecran|clavier|souris|aspirateur|produit|modele|appareil|ecouteurs?|montre|tablette|tv|tele)|quel (?:casque|telephone|portable|pc|ecran|clavier|aspirateur|produit))\b/;
const SIGNAL_RE = /\b(?:fais(?:-| )moi un point|fais un point|point sur le marche|point sur|quoi de neuf (?:sur|dans) \S+|des nouvelles de \S+|les gens disent quoi sur|actualites?|actu|news|dernieres? infos|infos recentes|veille|cherche des infos|que disent les medias|medias sur|sur le marche|marche des|scrap\w*|monid)\b/;
const EXPLICIT_RE = /\b(?:monid|avis|reviews?|meilleur prix|best price|moins cher|cheapest|bon plan|tendances?|trends?|trending|buzz|top (?:tiktok|youtube|x)|tiktok|youtube|veille|actualites?|actu|latest news|dernieres? (?:news|infos)|scrap\w*|comparatif)\b/;

export interface MonidRouteHit {
  readonly toolId: MonidToolId;
  readonly query: string;
  readonly platform?: MonidPlatform;
  readonly confidence: "explicit" | "fuzzy";
}

export function extractMonidPlatform(prompt: string): MonidPlatform {
  const clean = plain(prompt);
  if (/\b(?:youtube|yt)\b/.test(clean)) return "YouTube";
  if (/\b(?:twitter|tweets?)\b|\b(?:top|tendances?|buzz|hype|posts?|on|sur)\s+x\b|\bx\s+(?:trends?|trending)\b/.test(clean)) return "X";
  return "TikTok";
}

const PREFIX_FILLERS: readonly RegExp[] = [
  /^(?:dis|dit)[- ]moi\s+/,
  /^(?:s'?il te plait|stp|svp|please|merci)\s+/,
  /^(?:check|find|show(?:\s+me)?|get|search|look\s+up|verifie(?:r)?)\s+/,
  /^(?:est[- ]ce que\s+|est[- ]ce qu'\s*|est ce que\s+|est ce qu'\s*)/,
  /^(?:(?:c'est quoi|qu'est[- ]ce que|quels? sont|quelles? sont|quel est|quelle est)\s+|qu'est[- ]ce qu'\s*)/,
  /^(?:what'?s|what is|what are|what do|how are|are|any)\s+/,
  /^(?:t'en penses quoi|tu en penses quoi|tu penses quoi|qu'est[- ]ce que tu penses)\s+(?:de |du |des |d'|de la |de l')?/,
  /^(?:ca vaut le coup|ca vaut|tu me recommandes|tu recommandes)\s+(?:de |du |des |d'|les |le |la |l')?/,
  /^(?:c'est bien)\s+(?:le |la |les |l'|un |une )?/,
  /^(?:(?:and|et)\s+)?(?:le |la |les |l'|the )?(?:meilleur prix|meilleur plan|bon plan|promo|moins cher|best price|cheapest)(?:\s+(?:offers?|prices?|deals?|offres?))?(?:\s+(?:pour|de|du|des|d'|sur|for|of|on))?(?:\s+|$)/,
  /^(?:le |la |the )?(?:prix|price)\s+(?:de |du |des |d'|of |for )?/,
  /^(?:ou )?(?:acheter|trouver)\s+(?:moins cher\s+)?(?:pour |de |du |des |d'|le |la |les |l')?/,
  /^(?:fais(?:-| )moi un point|fais un point|point)\s+(?:sur |de |du |des |d')?/,
  /^(?:quoi de neuf|qu'est[- ]ce qui fait parler|ce qui fait parler|ce qui tourne|ca buzz quoi|ca buzz)\s*(?:sur |autour de |a propos de )?/,
  /^(?:les |la |le |l'|the )?(?:actualites?|actu|latest news|market news|news|dernieres news|dernieres infos|infos recentes|veille concurrentielle|veille marche|veille|cherche des infos recentes|cherche des infos|que disent les medias)\s*(?:sur |de |du |des |d'|on |about |of )?/,
  /^(?:les |la |le |l'|the )?(?:tendances?|trends?|trending|hype)\s*(?:du moment\s*)?(?:sur |de |du |des |d'|on |about |in )?/,
  /^(?:is it worth buying|worth buying|worth it|should i buy|is there a good deal on|good deal on|deal on|promo on)\s+(?:the |a |an )?/,
  /^(?:des retours|retours|les gens pensent quoi|combien coute|quel prix pour)\s+(?:sur |de |du |des |d'|le |la |les |l'|un |une )?/,
  /^(?:des nouvelles|les gens disent quoi)\s+(?:de |du |des |d'|sur )?/,
  /^(?:les |des |the )?(?:(?:customer|user|verified|product|buyer)\s+)?(?:avis(?:\s+(?:clients?|utilisateurs?|acheteurs?|verifies?|en ligne|produit))?|reviews?|scrap\w*|analyse)(?:\s+(?:les avis|les dernieres news))?(?:\s+(?:sur|de|du|des|d'|of|for|on|about))?(?:\s+|$)/,
  /^(?:je veux acheter|je veux|j'aimerais acheter|je compte acheter|acheter|j'hesite sur|j'hesite entre|j'hesite)\s+(?:un |une |le |la |les |l'|des |du |de |d')?/,
  /^(?:sur |on |top )?(?:tiktok|youtube|twitter)\s+/,
  /^(?:les |le |la |l')?(?:reseaux sociaux|reseaux|social media)\s*/,
  /^(?:le |la |les |l')?(?:marche des|marche du|marche)\s+(?:de |des |du |d')?/,
  /^monid(?:\s+|$)/,
  /^(?:le |la |les |l'|un |une |des |du |de |d'|the |a |an )\s*/,
];
const NOISE_RE = /\b(?:en ce moment|ces derniers jours|cette semaine|ce mois ci|maintenant|du moment|right now|this week|today|les reseaux sociaux|reseaux sociaux|social media|s'il te plait|stp|svp|merci|please|alors|donc)\b/gi;
const PLATFORM_ONLY_RE = /^(?:x|twitter|tiktok|youtube|yt|x\/twitter|les reseaux|reseaux)$/i;
const BARE_TRIGGER_RE = /^(?:(?:les |des |the )?(?:avis(?: (?:clients?|utilisateurs?|acheteurs?|verifies?|en ligne|produit))?|(?:customer |user |verified |product |buyer )?reviews?)|prix|price|meilleur prix|best price|moins cher|cheapest|bon plan|promo|deal|tendances?|trends?|trending|actualites?|actu|news|veille|comparatif|monid|top tiktok|top youtube|top x|sur tiktok|sur youtube|sur x|on tiktok|on youtube|on x|c'est quoi|qu'est[- ]ce que?|quels? sont|what are|what'?s|(?:sont(?:[- ]ils)? )?(?:bons?|positifs?|negatifs?|fiables?|bien)|disent(?: quoi)?|en pensent(?: quoi)?|good|bad|positive|negative|reliable|worth it|say)$/i;
const TRAILING_TRIGGER_RE = /(?:\s+(?:avis(?: clients?)?|(?:customer |user )?reviews?|prix|price|meilleur prix|best price|sont(?:[- ]ils)? (?:bons?|positifs?|negatifs?|fiables?|bien)|are (?:good|bad|positive|negative|reliable)|sur tiktok|sur youtube|sur x|on youtube|on tiktok|on x))+\s*$/i;
const DEFAULT_QUERY: Readonly<Record<MonidToolId, string>> = {
  "monid-trend": "IA & Design",
  "monid-review": "",
  "monid-signal": "IA",
};
const ACRONYMS: Readonly<Record<string, string>> = { ia: "IA", ai: "AI", gpu: "GPU", cpu: "CPU", nft: "NFT" };
const SMALL_WORDS = new Set(["de", "du", "des", "le", "la", "les", "un", "une", "et", "a", "au", "en", "sur", "pour", "of", "the"]);

const titleCase = (query: string): string =>
  query.split(" ").map((word, index) => {
    const lower = word.toLowerCase();
    const acronym = ACRONYMS[lower];
    if (acronym) return acronym;
    if (index > 0 && SMALL_WORDS.has(lower)) return lower;
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(" ");

export function extractMonidSubject(prompt: string, _toolId?: MonidToolId): string {
  const raw = prompt.trim().normalize("NFC").replace(GREETING_PREFIX_RE, "").replace(/[?!.,;:]+$/g, "").trim();
  const flat = normalize(raw);
  let cut = 0;
  for (let pass = 0; pass < 3; pass++) {
    for (const rx of PREFIX_FILLERS) {
      const match = rx.exec(flat.slice(cut));
      if (match && match[0].length > 0) cut += match[0].length;
    }
  }
  let query = raw.slice(Math.min(cut, raw.length)).replace(NOISE_RE, " ").replace(/\s+/g, " ").trim();
  query = query.replace(/[?!.,;:]+$/g, "").trim();
  query = query.replace(/\s*[,;]?\s*(?:bon plan|vaut le coup|vaut son prix|svp|stp|merci|please)$/i, "");
  query = query.replace(TRAILING_TRIGGER_RE, "").trim();
  query = query.replace(/^[\s"'«»()\-–—]+|[\s"'«»()\-–—?!.,;:]+$/g, "").replace(/\s+/g, " ").trim();
  if (PLATFORM_ONLY_RE.test(query) || BARE_TRIGGER_RE.test(plain(query))) query = "";
  const words = query.split(" ").filter((word) => word.length > 0).slice(0, 6);
  query = words.join(" ");
  if (!query) return "";
  return /[A-Z]/.test(query) ? query : titleCase(query);
}

export function extractMonidQuery(prompt: string, toolId: MonidToolId): string {
  return extractMonidSubject(prompt, toolId) || DEFAULT_QUERY[toolId];
}

export function routeMonidPrompt(prompt: string): MonidRouteHit | null {
  const clean = plain(prompt).replace(GREETING_PREFIX_RE, "").trim();
  if (clean.length < 3 || /^\/(?:boost|sys|system|ram|cpu|gpu|perf|process|top|taskmanager|disk|disque|storage|stockage|cache|caches|ssd|space)\b/i.test(prompt.trim())) return null;
  if (EXCLUDED_RE.test(clean) || PLACE_BLOCKED_RE.test(clean)) return null;
  const explicitBypass = EXPLICIT_BYPASS_RE.test(clean);
  if (!explicitBypass && /(?:plus|manque|pas assez|a court|libere(?:r)?|gagne(?:r)?)\s+d(?:'|e\s+)(?:place|espace|stockage)\b/.test(clean)) return null;
  if (!explicitBypass && (LOCAL_TOOL_RE.test(clean) || WORK_BLOCKED_RE.test(clean) || NOTES_BLOCKED_RE.test(clean))) return null;
  const explicit = /\bmonid\b/.test(clean);
  if (
    !explicit &&
    !PRICE_COMPARE_RE.test(clean) &&
    (COMPARE_VS_BLOCKED_RE.test(clean) || (/\bcomparatif\b/.test(clean) && !COMPARATIF_ALLOW_RE.test(clean)))
  ) return null;
  const hasTrend = TREND_RE.test(clean);
  const hasReview = REVIEW_RE.test(clean);
  const strongTrend = /\b(?:ca buzz|ca cartonne|qui cartonne|buzz|tendances?|trends?|trending|viral|top tiktok|top youtube|top x|hype|fait parler|tourne sur)\b/.test(clean);
  const explicitReview = /\b(?:avis|reviews?|meilleur prix|best price|moins cher|cheapest|bon plan|promo|deal|compare(?:r)?\s+les\s+prix|worth (?:buying|it)|vaut (?:le coup|son prix))\b/.test(clean);
  const toolId: MonidToolId | null = hasReview && explicitReview && !strongTrend
    ? "monid-review"
    : hasTrend
      ? "monid-trend"
      : hasReview
        ? "monid-review"
        : SIGNAL_RE.test(clean) || explicit
          ? "monid-signal"
          : null;
  if (!toolId) return null;
  const platform = toolId === "monid-trend" ? extractMonidPlatform(prompt) : undefined;
  return {
    toolId,
    query: extractMonidQuery(prompt, toolId),
    ...(platform ? { platform } : {}),
    confidence: explicit || EXPLICIT_RE.test(clean) ? "explicit" : "fuzzy",
  };
}

/* ── Programmes OpenUI Lang ── */
export interface MonidTrendProgramData {
  readonly topic: string;
  readonly platform: MonidPlatform;
  readonly series: readonly string[];
  readonly topics?: readonly string[];
  readonly sourceNote?: string;
}
export interface MonidReviewProgramData {
  readonly product: string;
  readonly score: number;
  readonly reviews: number;
  readonly pros: readonly string[];
  readonly cons: readonly string[];
  readonly imageUrl?: string;
  readonly offers: readonly string[];
  readonly sourceNote?: string;
}
export interface MonidSignalProgramData {
  readonly title: string;
  readonly domain: string;
  readonly metrics: readonly string[];
  readonly findings: readonly string[];
  readonly sourceNote?: string;
}

const oneLine = (raw: string): string => raw.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
const oneLineWide = (raw: string): string => raw.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 2400);
const plainCell = (raw: string): string => oneLine(raw).replace(/\|/g, " ").replace(/\s+/g, " ").trim();
const program = (toolId: MonidToolId, call: string): string => {
  const meta = MONID_META[toolId];
  return [`root = Surface([${meta.stmtId}])`, `${meta.stateVar} = ""`, `${meta.stmtId} = ${call}`].join("\n");
};

export function buildMonidTrendProgram(data: MonidTrendProgramData, lang: "fr" | "en"): string {
  const topics = (data.topics && data.topics.length > 0 ? data.topics : [data.topic]).slice(0, 15);
  const curve = data.series.slice(0, 12).map((value) => {
    const cell = value.includes("|") ? (value.split("|")[1] ?? "") : value;
    return cell.replace(/[^\d.,-]/g, "");
  }).filter(Boolean).join(",");
  const entries = topics.map((t) => (t.split("|").length >= 6 ? oneLineWide(t) : `${data.platform}|${plainCell(t)}|||${curve}`));
  return program("monid-trend", `MonidTrendPulse(${J(plainCell(data.topic))}, ${J(data.platform)}, ${J(entries)}, ${J(oneLine(data.sourceNote ?? ""))}, ${MONID_META["monid-trend"].stateVar}, ${J(lang)})`);
}

export function buildMonidReviewProgram(data: MonidReviewProgramData, lang: "fr" | "en"): string {
  const score = Number.isFinite(data.score) ? Math.max(0, Math.min(100, Math.round(data.score))) : 0;
  const reviews = Number.isFinite(data.reviews) ? Math.max(0, Math.round(data.reviews)) : 0;
  const pros = data.pros.slice(0, 6).map(oneLineWide);
  const cons = data.cons.slice(0, 6).map(oneLineWide);
  const offers = data.offers.slice(0, 12).map(oneLineWide);
  const call = `MonidReviewGauge(${J(plainCell(data.product))}, ${score}, ${reviews}, ${J(pros)}, ${J(cons)}, ${J(oneLine(data.sourceNote ?? ""))}, ${MONID_META["monid-review"].stateVar}, ${J(lang)}, ${J((data.imageUrl ?? "").trim())}, ${J(offers)})`;
  return program("monid-review", call);
}

export function buildMonidSignalProgram(data: MonidSignalProgramData, lang: "fr" | "en"): string {
  const metrics = data.metrics.slice(0, 3).map(oneLine);
  const findings = data.findings.slice(0, 12).map(oneLineWide);
  const domain = plainCell(data.domain) || "web";
  const call = `MonidSignalSheet(${J(plainCell(data.title))}, ${J(domain)}, ${J(metrics)}, ${J(findings)}, ${J(oneLine(data.sourceNote ?? ""))}, ${MONID_META["monid-signal"].stateVar}, ${J(lang)})`;
  return program("monid-signal", call);
}

export function buildMonidActivationProgram(lang: "fr" | "en", toolId?: MonidToolId, prompt?: string): string {
  const fr = lang === "fr";
  const subject = prompt ? extractMonidSubject(prompt, toolId) : "";
  const tail = subject ? (fr ? ` (${subject})` : ` for ${subject}`) : "";
  const reason = toolId === "monid-review"
    ? (fr ? `Active Monid pour comparer les avis et les meilleurs prix en direct${tail}.` : `Activate Monid to compare live reviews and best prices${tail}.`)
    : toolId === "monid-signal"
      ? (fr ? `Active Monid pour suivre la veille web et les dernières news${tail}.` : `Activate Monid for live web watch and the latest news${tail}.`)
      : (fr ? `Active Monid pour voir les tendances TikTok, YouTube et X en direct${tail}.` : `Activate Monid to see live TikTok, YouTube and X trends${tail}.`);
  return buildPluginProgram("Monid", reason, lang);
}

export function buildMonidFallbackProgram(toolId: MonidToolId, lang: "fr" | "en", prompt?: string): string {
  const fr = lang === "fr";
  const meta = MONID_META[toolId];
  const topic = prompt ? extractMonidQuery(prompt, toolId) : "";
  const note = fr
    ? `Monid n'a pas répondu${topic ? ` pour « ${topic} »` : ""}. Réessaie ou active la connexion Monid.`
    : `Monid did not respond${topic ? ` for "${topic}"` : ""}. Retry or activate the Monid connection.`;
  return buildFallbackProgram(fr ? meta.titleFr : meta.titleEn, note, lang);
}
