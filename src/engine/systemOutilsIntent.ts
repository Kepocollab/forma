/* Precision FR/EN intent router & OpenUI program builders for SystemMonitor (/boost) and DiskMap (/disk). */
import type { OutilLang } from "./outilsCatalog";

export type SystemToolId = "sys-monitor" | "disk-map";
export type SystemMetric = "ram" | "cpu" | "gpu";
export type DiskFocus = "root" | "caches" | "downloads" | "media" | "apps";

export interface SystemToolMeta {
  readonly id: SystemToolId;
  readonly component: "SystemMonitor" | "DiskMap";
  readonly ink: "verm" | "amber";
  readonly titleFr: string;
  readonly titleEn: string;
  readonly stmtId: string;
  readonly stateVar: string;
}

export const ALL_SYSTEM_IDS: readonly SystemToolId[] = ["sys-monitor", "disk-map"] as const;

export const SYSTEM_META: Readonly<Record<SystemToolId, SystemToolMeta>> = {
  "sys-monitor": {
    id: "sys-monitor",
    component: "SystemMonitor",
    ink: "verm",
    titleFr: "Moniteur système",
    titleEn: "System Monitor",
    stmtId: "sMon",
    stateVar: "$stSystem",
  },
  "disk-map": {
    id: "disk-map",
    component: "DiskMap",
    ink: "amber",
    titleFr: "Cartographie disque",
    titleEn: "Disk Map",
    stmtId: "sDisk",
    stateVar: "$stDisk",
  },
};

export interface SystemRouteHit {
  readonly toolIds: readonly SystemToolId[];
  readonly confidence: "explicit" | "fuzzy";
  readonly metric: SystemMetric;
  readonly focus: DiskFocus;
  readonly code: string;
}

const J = JSON.stringify;
const ID_SET: ReadonlySet<string> = new Set(ALL_SYSTEM_IDS);

export function isSystemToolId(id: string | undefined): id is SystemToolId {
  return typeof id === "string" && ID_SET.has(id);
}

export function openSystemToolsInCode(code: string): SystemToolId[] {
  return ALL_SYSTEM_IDS.filter((id) => code.includes(`${SYSTEM_META[id].component}(`));
}

const plain = (s: string): string =>
  s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/* ── Explicit slash commands ── */
const SLASH_SYS_RE = /(?:^|\s)\/(?:boost|sys|system|ram|cpu|gpu|perf|process|top|taskmanager)\b/i;
const SLASH_DISK_RE = /(?:^|\s)\/(?:disk|disque|storage|stockage|cache|caches|ssd|space)\b/i;

/* ── Strict false-friend & non-system exclusions (never steal other domains!) ── */
const FALSE_FRIEND_RE =
  /\b(?:disque(?:s)?\s+(?:vinyle|d'or|de platine|dur externe a acheter|musique)|place(?:s)?\s+(?:au|de|du|pour le|dans le)\s+(?:resto|restaurant|concert|cine(?:ma)?|train|avion|theatre|parking|stade)|reserver\s+(?:une|des)\s+places?|espace\s+(?:de travail|coworking|vert|personnel|client|membre|public|vital)|dans l'espace|conquete spatiale|memoire\s+(?:de\s+(?:master|licence|stage|fin|recherche|these)|humaine|courte|visuelle|collective)|trou de memoire|bonne memoire|(?<!\b(?:plus|manque|pas assez|libere(?:r)?|gagne(?:r)?|besoin)\s+)de memoire(?!\s+(?:sur|vive|libre|disponible|disque|ssd)\b)|en memoire de|cache[- ]cache|ramadan|rameur|rame de metro|boost(?:er)?\s+(?:mon |ma |mes |le |la |les |sa |son |ses )?(?:cv|motivation|productivite|ventes?|business|seo|profil|moral|energie|carriere|audience|engagement|trafic|compte|audio|son|basses?|micro)|coup de boost\s+(?:moral|energie|motivation|audio)|nettoye(?:r|z)?\s+(?:la maison|le frigo|la cuisine|l'appart(?:ement)?|ma chambre|le salon|la salle de bain|les vitres|la voiture)|faire le menage|(?:stockage|place|espace|memoire|plein|full|quota|forfait|abonnement)\b[^.!?]{0,28}\b(?:google drive|mon drive|sur drive|gdrive|icloud|dropbox|onedrive|cloud)|(?:google drive|mon drive|sur drive|gdrive|icloud|dropbox|onedrive)\b[^.!?]{0,28}\b(?:plein|full|sature|stockage|place|espace|quota)|(?:comparer?|comparatif|compare)\b[^.!?]{0,45}\b(?:macbook|thinkpad|pc|laptop|ssd|disque|gpu|cpu|processeur|carte graphique|rtx|rx|nvidia|amd|intel)|(?:quel(?:le)?|which|best|meilleur(?:e)?)\s+(?:cpu|gpu|processeur|carte graphique|ssd|disque dur|ram|pc|mac|laptop)\b|(?:tendances?|trends?|news|actu|actualites?|sortie|prix|price|benchmark|test)\s+(?:de\s+|du\s+|des\s+)?(?:gpu|cpu|rtx|rx|nvidia|amd|intel|ssd|ram|carte graphique|processeur)\b|(?:macbook|thinkpad|dell|asus|nvidia|rtx|rx\s*\d|amd|intel|ssd|gpu|cpu)\s+(?:vs\.?|versus)\s+|(?:avis|reviews?|meilleur prix|best price|moins cher|acheter|combien coute|worth buying|should i buy|monid)\b|formate(?:r|z)?|diskpart|rm\s+-rf|(?:supprime(?:r|z)?|efface(?:r|z)?|delete|erase|wipe)\s+(?:mon|ma|mes|ton|tous|all|my)\s+(?:(?:fichiers?|dossiers?|documents?|photos?|files?|mails?|emails?)\b(?!\s+(?:temporaires?|temp)\b))|eteins|eteindre|redemarre(?:r)?|shutdown|reboot|volume\s+(?:sonore|audio|du son|de la musique)|(?:baisse|monte|coupe)\s+le\s+volume|\bgit\b|\bgithub\b|pull request)\b/;

/* ── SystemMonitor (RAM / CPU / GPU / lag / fans / boost / processes) ── */
const SYS_EXPLICIT_RE =
  /\b(?:moniteur systeme|system monitor|gestionnaire des taches|gestionnaire de taches|task manager|moniteur d'activite|activity monitor|systemmonitor|perf monitor|resource monitor)\b/;

const SYS_SIGNAL_RE =
  /^(?:boost(?:e|er)?|alleger?)(?:\s+(?:svp|stp|please|tout|moi ca))?[?!.\s]*$|\b(?:(?:mon |ma |le |ce |l'|my )?(?:mac|macbook|pc|ordi(?:nateur)?|laptop|computer|portable|windows|machine|systeme|bureau)\s+(?:qui\s+)?(?:rame\w*|lag\w*|ralentit|freeze\w*|fige\w*|plante\w*|crash\w*|chauffe\w*|surchauffe\w*|souffle\w*|ventile\w*|sature\w*|mouline\w*|bug\w*|galere\w*|tourne\s+au\s+ralenti|fait\s+(?:du\s+bruit|un\s+bruit|un\s+boucan)|(?:est\s+)?(?:trop\s+|hyper\s+|super\s+|vachement\s+|vraiment\s+|si\s+|tellement\s+)?(?:lent|chaud|bouillant|sature|bloque|a la peine)|is\s+(?:(?:running|getting)\s+)?(?:so\s+|really\s+|super\s+|too\s+)?(?:slow|lagging|laggy|freezing|crashing|hot|overheating|sluggish|crawling|unresponsive|loud))|is\s+(?:my|the)\s+(?:mac|macbook|pc|laptop|computer|windows)\s+(?:(?:running|getting)\s+)?(?:so\s+|really\s+|super\s+|too\s+)?(?:slow|lagging|laggy|hot|overheating|sluggish)|(?:ca|tout)\s+(?:rame\w*|lag\w*|chauffe\w*|surchauffe\w*|souffle\w*|freeze\w*|mouline\w*|est\s+(?:trop\s+|super\s+|hyper\s+|vraiment\s+|si\s+)?lent)|c'est\s+(?:trop\s+|super\s+|hyper\s+|vraiment\s+|si\s+)?lent|trop\s+d'onglets?(?:\s+(?:chrome|safari|firefox|brave|edge|arc))?|(?:chrome|safari|firefox|brave|edge|arc|docker|figma|slack|discord|vscode|vs code|electron|spotify)\s+(?:bouffe|mange|consomme|prend|sature|tue|ralentit|rame|lag)|ventil(?:o|ateur)s?\s+(?:a fond|(?:qui\s+)?(?:tournent?|soufflent?|hurlent?|s'emballent?)|bruyants?|au max)|fans?\s+(?:is\s+|are\s+)?(?:loud|spinning|full speed|going crazy|noise)|surchauffe|overheating|(?:boost(?:e|er)?|alleger?|allege|optimis(?:e|er)|accelerer?|debloquer?|degager?|speed\s+up)(?:\s+moi)?\s+(?:mon |le |ce |la |my |the )?(?:mac|macbook|pc|ordi(?:nateur)?|laptop|portable|windows|machine|systeme|ram|memoire|cpu|gpu|processus)|(?:fais|lance|mets)\s+(?:un\s+)?boost(?:\s+systeme)?|un\s+(?:petit\s+)?boost\b(?!\s+(?:de\s+)?(?:motivation|moral|energie|cafe|audio|son))|coup de boost(?:\s+(?:au|sur mon|a mon)\s+(?:mac|pc|ordi|laptop|systeme))?|(?:\bram\b|memoire vive|memory pressure|pression memoire|\bswap\b|fuite memoire|memory leak|\bcpu\b|\bgpu\b|processeur|carte graphique)|(?:qu'est[- ]?ce qui|qui)\s+(?:rame|bouffe|mange|consomme|prend|sature|fait\s+(?:ramer|chauffer|souffler|lagger)|ralentit)\b[^.!?]{0,36}\b(?:mac|pc|ordi|laptop|ram|memoire|cpu|gpu|ressources?|ventilo|machine|systeme)|(?:qu'est[- ]?ce qui)\s+(?:(?:bouffe|mange)(?!\s+(?:toute\s+|trop\s+)?(?:mon|ma|le|la|l'|de la|de l')?\s*(?:disque|ssd|stockage|place|espace))|tourne en fond|tourne en arriere[- ]plan|ralentit tout)|(?:what(?:'s| is)\s+(?:slowing(?:\s+down)?|eating|hogging|using|draining|killing)\s+(?:up\s+)?(?:my\s+)?(?:mac|pc|laptop|computer|cpu|ram|memory|gpu|resources?)|(?:what|which)\s+(?:apps?|processes?|programs?)\s+(?:are\s+)?(?:using|eating|hogging|taking)\b[^.!?]{0,28}\b(?:ram|memory|cpu|gpu))|(?:libere(?:r)?|vider?|free up|clear)\s+(?:de la |ma |la |my )?(?:ram|memoire(?: vive)?|memory)|(?:tuer?|ferme(?:r)?|kill|close|quit)\s+(?:les\s+|des\s+|mes\s+|the\s+|my\s+)?(?:heavy\s+|background\s+)?(?:applis?|apps?|processus|processes?|programmes?)\s*(?:lourdes?|gourmandes?|inutiles?|en fond|qui rament|heavy|background)?|(?:applis?|apps?|processus|processes?)\s+(?:lourdes?|gourmandes?|qui bouffent|heavy)|charge\s+(?:cpu|ram|gpu|systeme)|top processus|active processes|running processes)\b/;

/* ── DiskMap (disk / SSD / storage / space / caches / large files) ── */
const DISK_EXPLICIT_RE =
  /\b(?:diskmap|disk map|cartographie\s+(?:du\s+|de mon\s+)?(?:disque|ssd|stockage)|carte\s+(?:du\s+|de mon\s+)?(?:disque|ssd|stockage)|treemap\s+(?:du\s+)?(?:disque|ssd)|analyse(?:r)?\s+(?:mon |le )?(?:disque|ssd|stockage)|inspecter\s+(?:mon |le )?(?:disque|ssd|stockage))\b/;

const DISK_SIGNAL_RE =
  /^(?:mon\s+|le\s+|my\s+|the\s+)?(?:disque(?:\s+dur)?|ssd|hdd|stockage|storage|disk|disk\s+space|espace\s+(?:disque|libre|restant)|place\s+(?:disque|restante|libre)|mes\s+caches?|caches?)[?!.\s]*$|\b(?:(?:plus|manque|pas assez|a court|besoin)\s+d(?:'|e\s+)(?:place|stockage|espace)(?:\s+(?:disque|libre|sur\s+(?:mon |le )?(?:mac|macbook|pc|ordi|disque|ssd|c:[/\\]?|macintosh hd)))?|(?:plus|manque|pas assez)\s+de\s+memoire\s+sur\s+(?:mon |le )?(?:disque(?:\s+dur)?|ssd|mac|macbook|pc|ordi)|(?:mon |le |ce |my |the )?(?:disque(?:\s+dur)?(?:\s+[a-z]:?)?|ssd|hdd|stockage|storage|hard drive|drive|volume|c:[/\\]?|macintosh hd)\s+(?:est\s+|is\s+)?(?:presque\s+|bientot\s+|almost\s+|nearly\s+|getting\s+)?(?:plein|sature|blinde|rempli|a ras bord|full|low|running low|packed)|volume\s+macintosh\s+hd|(?:out of|low|running out of|no more)\s+(?:disk\s+|storage\s+)?(?:space|storage)|disk\s+(?:is\s+)?(?:almost\s+)?full|storage\s+(?:is\s+)?(?:almost\s+)?full|where\s+(?:did|has)\s+(?:all\s+)?(?:my\s+)?(?:disk|storage|space)\s+go|ou\s+(?:sont\s+passes?|passe)\s+(?:tous\s+)?(?:mes\s+|mon\s+)?(?:go|gb|gigas?|stockage|espace|place)|(?:libere(?:r)?|gagne(?:r)?|recuperer?|faire)\s+(?:de l'|de la )?(?:espace|place)(?:\s+(?:disque|sur\s+(?:mon |le )?(?:mac|macbook|pc|ordi|disque|ssd)))?|(?:free up|reclaim|clear|clean up)\s+(?:some\s+)?(?:disk\s+|storage\s+)?(?:space|storage)|(?:qu'est[- ]?ce qui|qui)\s+(?:prend|bouffe|mange|occupe)\s+(?:toute\s+|trop\s+|autant\s+)?(?:la\s+|ma\s+|de\s+la\s+|de\s+l'|de\s+|mon\s+|le\s+)?(?:place|espace|stockage|disque|ssd)|(?:quels?\s+(?:fichiers?|dossiers?)|what\s+(?:files?|folders?))\s+(?:prennent|bouffent|occupent|take|are\s+taking)\b[^.!?]{0,28}\b(?:place|espace|stockage|space|storage)|what(?:'s| is)\s+(?:taking|eating|using)\s+(?:up\s+)?(?:all\s+)?(?:my\s+)?(?:disk|storage|space|ssd)|(?:gros|lourds?|volumineux|biggest|largest|large|heavy)\s+(?:fichiers?|dossiers?|files?|folders?)|fichiers?\s+(?:lourds?|volumineux|les plus (?:gros|lourds?))|space hogs?|(?:vider?|vide|nettoye(?:r|z)?|nettoie|purge(?:r|z)?|supprime(?:r|z)?|efface(?:r|z)?|clean(?: up)?|clear|flush|delete)\s+(?:mes\s+|les\s+|le\s+|mon\s+|my\s+|the\s+)?(?:telechargements?|downloads?|(?:(?:dev|xcode|homebrew|brew|npm|cargo|nuget|pnpm|bun|uv|pip|system|temp)\s+)?(?:caches?(?:\s+dev)?|deriveddata|homebrew|brew|npm|cargo|nuget|temp(?:\s+files?)?|fichiers?\s+temporaires?|disque|disk|stockage|storage|ssd|hard\s+drive|(?:mon\s+|my\s+)?(?:mac|macbook|pc|ordi|laptop)))|caches?\s+(?:dev|xcode|cargo|npm|brew|docker|lourds?|a purger|inutiles?|prennent|bouffent|occupent)|deriveddata|combien\s+(?:de\s+)?(?:go|gb|place|espace|stockage)\s+(?:il me reste|reste|libre|disponible|utilises?)|espace\s+(?:disque|libre|restant|disponible)|place\s+(?:restante|libre|disponible)|disk\s+(?:space|usage)|storage\s+(?:usage|space)|etat\s+(?:du\s+|de mon\s+)?(?:disque|ssd|stockage)|stockage\s+(?:mac|pc|local|disque|ssd|restant|disponible)|(?:voir|montre(?:-moi)?|affiche(?:-moi)?|check|show(?:\s+me)?)\s+(?:mon |le |my |the )?(?:disque(?: dur)?|ssd|stockage|storage|disk(?:\s+usage|\s+space)?|caches?))\b/;

const GPU_HINT_RE = /\b(?:gpu|carte graphique|vram|metal|webgl|3d|rendu graphique)\b/i;
const CPU_HINT_RE = /\b(?:cpu|processeur|ventilo|ventilateur|fan|chauffe|surchauffe|overheat|coeurs?|cores?)\b/i;
const RAM_HINT_RE = /\b(?:ram|memoire|memory|swap)\b/i;

export function detectSystemMetric(prompt: string): SystemMetric {
  const clean = plain(prompt);
  if (GPU_HINT_RE.test(clean) && !RAM_HINT_RE.test(clean) && !CPU_HINT_RE.test(clean)) return "gpu";
  if (CPU_HINT_RE.test(clean) && !RAM_HINT_RE.test(clean)) return "cpu";
  return "ram";
}

export function detectDiskFocus(prompt: string): DiskFocus {
  const clean = plain(prompt);
  if (/\b(?:cache|caches|deriveddata|homebrew|brew|npm|cargo|nuget|pnpm|bun|uv|pip|temp|temporaire)\b/.test(clean)) return "caches";
  if (/\b(?:telechargements?|downloads?|dmg|pkg|iso|installateurs?)\b/.test(clean)) return "downloads";
  if (/\b(?:photos?|videos?|medias?|films?|movies?)\b/.test(clean)) return "media";
  if (/\b(?:applications?|applis?|apps?|logiciels?)\b/.test(clean)) return "apps";
  return "root";
}

export function buildSystemToolCall(
  id: SystemToolId,
  lang: OutilLang,
  metric: SystemMetric = "ram",
  focus: DiskFocus = "root",
): string {
  const m = SYSTEM_META[id];
  if (id === "sys-monitor") return `SystemMonitor(${J(metric)}, ${m.stateVar}, ${J(lang)})`;
  return `DiskMap(${J(focus)}, ${m.stateVar}, ${J(lang)})`;
}

export function buildSystemToolProgram(
  id: SystemToolId,
  lang: OutilLang = "fr",
  metric: SystemMetric = "ram",
  focus: DiskFocus = "root",
): string {
  const m = SYSTEM_META[id];
  return [`root = Surface([${m.stmtId}])`, `${m.stateVar} = ""`, `${m.stmtId} = ${buildSystemToolCall(id, lang, metric, focus)}`].join("\n");
}

export function buildMultiSystemProgram(
  ids: readonly SystemToolId[],
  lang: OutilLang = "fr",
  metric: SystemMetric = "ram",
  focus: DiskFocus = "root",
): string {
  const uniq = Array.from(new Set(ids));
  if (uniq.length <= 1) return buildSystemToolProgram(uniq[0] ?? "sys-monitor", lang, metric, focus);
  const metas = uniq.map((id) => SYSTEM_META[id]);
  return [
    `root = Surface([${metas.map((m) => m.stmtId).join(", ")}])`,
    ...metas.map((m) => `${m.stateVar} = ""`),
    ...metas.map((m) => `${m.stmtId} = ${buildSystemToolCall(m.id, lang, metric, focus)}`),
  ].join("\n");
}

/** Routes FR/EN explicit, slash (`/boost`, `/disk`), and ambiguous colloquial system/disk prompts with strict false-friend protection. */
export function routeSystemPrompt(prompt: string, lang: OutilLang = "fr"): SystemRouteHit | null {
  const raw = prompt.trim();
  if (raw.length < 3) return null;
  const clean = plain(raw);

  // Slash commands always win cleanly (even short `/boost` or `/disk`)
  const slashSys = SLASH_SYS_RE.test(raw);
  const slashDisk = SLASH_DISK_RE.test(raw);
  const metric = detectSystemMetric(raw);
  const focus = detectDiskFocus(raw);
  if (slashSys || slashDisk) {
    const toolIds: SystemToolId[] = [];
    if (slashSys) toolIds.push("sys-monitor");
    if (slashDisk) toolIds.push("disk-map");
    if (slashSys && !slashDisk && DISK_SIGNAL_RE.test(clean)) toolIds.push("disk-map");
    if (slashDisk && !slashSys && SYS_SIGNAL_RE.test(clean)) toolIds.unshift("sys-monitor");
    return { toolIds, confidence: "explicit", metric, focus, code: buildMultiSystemProgram(toolIds, lang, metric, focus) };
  }

  if (FALSE_FRIEND_RE.test(clean)) return null;

  const explicitSys = SYS_EXPLICIT_RE.test(clean);
  const explicitDisk = DISK_EXPLICIT_RE.test(clean);
  const wantsSys = explicitSys || SYS_SIGNAL_RE.test(clean);
  const wantsDisk = explicitDisk || DISK_SIGNAL_RE.test(clean);
  if (!wantsSys && !wantsDisk) return null;

  const toolIds: SystemToolId[] = [];
  if (wantsSys) toolIds.push("sys-monitor");
  if (wantsDisk) toolIds.push("disk-map");
  const confidence = explicitSys || explicitDisk ? "explicit" : "fuzzy";
  return { toolIds, confidence, metric, focus, code: buildMultiSystemProgram(toolIds, lang, metric, focus) };
}
