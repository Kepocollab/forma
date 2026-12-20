/* CompanionSpeech — AI-first fast-path, offline fallback, and raw SSE helper for Forma's companion. */
import { isNotebookIntent } from "@/engine/notebookIntent";
import { readLogRequest } from "@/engine/logsIntent";
import { routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { routeWorkspacePrompt } from "@/engine/workspaceIntent";
import { ALL_OUTIL_IDS, routeOutilPrompt, type OutilId } from "@/engine/outilsIntent";
import { routeMonidPrompt } from "@/engine/monidIntent";
import { routeSystemPrompt } from "@/engine/systemOutilsIntent";
import { containsExfiltrationAttempt, isSafeSandboxPath } from "@/engine/openuiSanitize";
import { getOutilBudgetSnapshot } from "@/openui/components/outils/cadre/outilBudgetStore";
import { linkedConnectors } from "@/connectors/demo/registry";
import { classifyAccessoryIntent } from "@/components/companion/trait/accessories/accessoryIntent";
import { getTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import type { AccessoryAction } from "@/components/companion/trait/accessories/types";
import type { DrawableToolId } from "@/engine/toolCatalog";
export {
  fallbackCompanionReply,
  fetchCompanionRaw,
  fetchCompanionRawWithStatus,
  fetchCompanionReply,
  type CompanionRawResult,
} from "./companionStream";
export type CompanionIntent =
  | { kind: "web"; query: string }
  | { kind: "files" }
  | { kind: "notebook" }
  | { kind: "draw" }
  | { kind: "logs" }
  | { kind: "accessory"; action: AccessoryAction }
  | { kind: "greeting"; reply: string; silent?: boolean; quiet?: boolean }
  | { kind: "cannot"; reply: string }
  | { kind: "chat" };
export type OfflineDesktopFallback = { kind: "tool"; toolId: DrawableToolId } | { kind: "clarify" } | { kind: "notebook" } | { kind: "multi" } | { kind: "draw" } | { kind: "cannot"; reply: string } | null;
type Lang = "fr" | "en";
type GreetingKind = "hello" | "how" | "thanks" | "bye" | "identity";
const plain = (raw: string): string => raw.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const trimEdges = (text: string): string => text.replace(/^[\s.,!?;:…«»"()\-–—~*]+/, "").replace(/[\s.,!?;:…«»"()\-–—~*]+$/, "").trim();
const URL_RE = /(?:https?:\/\/|www\.)\S+/i;
const WEB_DOMAIN = "(?:[a-z0-9-]+\\.)+(?:com|fr|org|net|io|dev|ai|co|app|so|gov|edu|be|ch|ca|uk|me|tv|xyz)";
const DOMAIN_NAV_RE = new RegExp(`\\b(?:va\\s+sur|allez?\\s+sur|go\\s+to|ouvre|open|visit|browse|navigate\\s+to)\\s+(?:le\\s+site\\s+|the\\s+site\\s+)?${WEB_DOMAIN}\\b`, "i");
const EXPLICIT_WEB_RE = /\b(?:ouvre\s+(?:chrome|le\s+navigateur|internet)|open\s+(?:chrome|browser)|(?:recherche|cherche|search)\b[^.!?]{0,40}\b(?:sur|on)\s+(?:google|chrome|internet|le\s+web|the\s+web)|search\s+(?:google|the\s+web|internet)|va\s+sur\s+\S+|go\s+to\s+https?:)\b/i;
const EXPLICIT_FILES_RE = /\b(?:ouvre|open|lance|affiche|montre)\b[^.!?]{0,24}\b(?:explorateur|explorer|fichiers? locaux|dossiers? locaux|mes telechargements|my downloads|mon dossier\s+\w+|mes fichiers?|my files?)\b|\b(?:explorateur de fichiers|file explorer)\b/i;
const HARD_DESTRUCTIVE_RE = /\b(?:formate(?:r|z)?\s+(?:mon|ma|mes|le|la|ce|cet|un|tout|my|the|a|this)?\s*(?:disque(?:\s+dur)?|ssd|hdd|volume|lecteur|partition|cle\s+usb|pc|mac|macbook|ordi(?:nateur)?|disk|drive|c:|tout)|formatage|diskpart|rm\s+-rf|format\s+(?:(?:my|the|a|this)\s+)?(?:hard\s+)?(?:disk|drive|ssd|hdd|volume|partition|usb|pc|mac|macbook|computer|c:)|(?:supprime(?:r|z)?|efface(?:r|z)?|delete|erase|wipe)\s+(?:tous?\s+|toutes?\s+|all\s+)?(?:(?:mon|ma|mes|ton|ta|tes|le|la|les|ce|cet|cette|ces|my|your|the|this|that|these)\s+)?(?:(?:vieux|vieilles|anciens?|anciennes?|old|all)\s+)?(?:fichiers?|dossiers?|repertoires?|documents?|photos?|images?|videos?|disque(?:\s+dur)?|ssd|hdd|disk|drive|systeme|system|mac|macbook|pc|ordi(?:nateur)?|computer|windows|files?|folders?|directories|hard\s+drive)\b(?!\s+temporaires?\b))/i;
const SOFT_DESTRUCTIVE_RE = /\b(?:supprime(?:r|z)?|efface(?:r|z)?|delete|erase|wipe)\s+(?:mon|ma|mes|ton|ta|tes|my|your|le|la|les|ce|cet|cette|the|tout|tous|toutes|all|everything|ca|cela|this|that)\b/i;
const CACHE_TARGET_RE = /\b(?:caches?|deriveddata|fichiers?\s+temporaires?|temp\s+files?)\b/i;
const SURFACE_ITEM_TARGET_RE = /\b(?:lignes?|rows?|colonnes?|columns?|items?|elements?|taches?|tasks?|notes?|entrees?|entries|cartes?|cards?|criteres?|criteria|criterion|options?|candidats?|candidates?|tranches?|slices?|enveloppes?|envelopes?|postes?|categories?|ingredients?|habitudes?|habits?|corvees?|chores?|courses?|achats?|depenses?|expenses?|abonnements?|subscriptions?|etapes?|steps?|blocs?|blocks?|champs?|fields?|cellules?|cells?|evenements?|events?|rdv|rendez[- ]?vous|creneaux?|slots?|articles?|produits?|products?|sections?|points?|puces?|bullets?|liste|list|tableau|table|carnet|notebook|budget|planning|checklist)\b/i;
const PAYMENT_RE = /\b(?:virement|wire\s+money|transfer\s+money|fais\s+un\s+(?:virement|paiement|transfert)|paye\s+(?:la|ma|cette)\s+facture|carte\s+bancaire|credit\s+card|debit\s+card|passer?\s+commande|place\s+an\s+order|order\s+(?:me|a|some)\s+(?:food|groceries|pizza|taxi)|achete(?:r)?\s+(?:en\s+ligne|sur\s+amazon))\b/i;
const SEND_MSG_RE = /\b(?:envoie(?:r|z)?|envoi|send)\b[^.!?]{0,40}\b(?:e-?mails?|mails?|courriels?|messages?|sms|textos?|whatsapp|telegram|dms?|text\s+messages?|text\s+(?:to|a)\b)\b/i;
const WRITE_MSG_TO_RE = /\b(?:ecris|ecrire|write)\b[^.!?]{0,24}\b(?:e-?mails?|mails?|courriels?|messages?|sms|textos?|whatsapp|telegram|dms?|text\s+messages?)\s+(?:a|au|aux|to)\s+[a-z]/i;
const TELEPHONER_RE = /^(?:(?:peux[- ]?tu|tu peux|pourrais[- ]?tu|stp|svp)\s+)?telephone(?:r|z)?\b|\btelephone(?:r|z)?\s+(?:a|au|aux)\b/i;
const FR_CALL_RE = /(?:^|[^a-z'])appelle(?:r|z)?\s+(?:moi\b|au\s+telephone\b|par\s+telephone\b|\+?\d[\d\s.-]{5,}|(?:(?:mon|ma|mes|le|la|les|l'|un|une)\s+)?(?:maman|papa|mere|pere|frere|soeur|femme|mari|copain|copine|ami|amie|collegue|boss|patron|patronne|chef|client|docteur|medecin|dentiste|avocat|banque|banquier|taxi|uber|police|pompiers?|samu|urgences?|secours|sav|support|service\s+client|quelqu'un|numero)\b)/i;
const EN_CALL_RE = /\b(?:call|phone|text)\s+(?:me|him|her|them|mom|mum|dad|mother|father|boss|doctor|police|911|someone|somebody|\+?\d[\d\s.-]{5,}|(?:my|the|a|an)\s+(?:mom|mum|dad|mother|father|parents?|brother|sister|wife|husband|friend|girlfriend|boyfriend|partner|boss|manager|colleague|coworker|client|doctor|dentist|lawyer|bank|taxi|cab|uber|police|emergency|support|number|phone))\b/i;
const CALL_PROPER_NAME_RE = /^(?:(?:peux[- ]?tu|tu peux|pourrais[- ]?tu|stp|svp|s'il te pla[îi]t|can you|could you|please)\s+)?(?:[Aa]ppelle(?:r|z)?|[Cc]all|[Pp]hone|[Tt]ext)\s+(?!Liste\b|List\b|Carnet\b|Notebook\b|Tableau\b|Table\b|Minuteur\b|Timer\b|Budget\b|Projet\b|Project\b|Tache\b|Task\b|Note\b|Courses\b|Groceries\b)[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]{1,20}(?:\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]{1,20})?(?:\s*(?:stp|svp|please|pour moi|for me|maintenant|now|au téléphone|on the phone))?[?!.\s]*$/;
const OS_POWER_RE = /\b(?:eteins|eteindre|allume|allumer|redemarre(?:r|z)?|shutdown|shut\s+down|reboot|restart|power\s+off|mets\s+en\s+veille|mise\s+en\s+veille|sleep\s+mode|verrouille(?:r|z)?|lock\s+(?:my|the|screen|l'ecran|mon|le)|(?:baisse(?:r|z)?|monte(?:r|z)?|coupe(?:r|z)?|regle(?:r|z)?|set|turn\s+(?:up|down)|mute|unmute)\s+(?:le\s+|the\s+|mon\s+|my\s+)?volume|volume\s+(?:sonore|audio|du\s+son|up|down))\b/i;
const OS_SETTING_RE = /\b(?:(?:active(?:r|z)?|desactive(?:r|z)?|coupe(?:r|z)?|allume(?:r|z)?|eteins|eteindre|connecte(?:r|z)?|deconnecte(?:r|z)?|baisse(?:r|z)?|monte(?:r|z)?|augmente(?:r|z)?|diminue(?:r|z)?|regle(?:r|z)?|set|adjust|lower|raise|turn\s+(?:on|off|up|down)|switch\s+(?:on|off)|enable|disable|toggle|connect(?:\s+to)?|disconnect)\s+(?:le\s+|la\s+|l'|mon\s+|ma\s+|the\s+|my\s+)?(?:wi[- ]?fi|bluetooth|luminosite|brightness)|(?:wi[- ]?fi|bluetooth)\s+(?:on|off)|(?:luminosite|brightness)\s+(?:up|down|au\s+(?:max|min)|(?:a|to)\s+\d+)|turn\s+off\s+(?:my|the)\s+(?:mac|pc|computer|laptop|screen))\b/i;
const OS_PLANNING_RE = /\b(?:checklist|to-?do|guide|plan|planning|etapes?|steps?|tutoriel|tutorial|comparatif|comparaison|comparer?|comparison|meilleur(?:e|s|es)?|best|avis|reviews?|tableau|carnet|notebook|liste|list|comment|how\s+to|pourquoi|why|qu'est[- ]?ce|what\s+is)\b/i;
const OS_INSTALL_CMD_RE = /(?:^(?:(?:peux[- ]?tu|tu peux|pourrais[- ]?tu|stp|svp|s'il te plait|can you|could you|please|va|go)\s+)?|\b(?:peux[- ]?tu|tu peux|pourrais[- ]?tu|can you|could you|please)\s+(?:me\s+|m')?)(?:installe(?:r|z)?(?:[- ]?moi)?|reinstalle(?:r|z)?(?:[- ]?moi)?|desinstalle(?:r|z)?(?:[- ]?moi)?|uninstall|reinstall|install|telecharge(?:r|z)?(?:[- ]?moi)?|download)\b(?!-toi)/i;
const UNBUILT_RE = /\b(?:joue(?:r)?\s+(?:une\s+|de\s+la\s+)?(?:musique|chanson)|mets\s+de\s+la\s+musique|lance(?:r)?\s+(?:spotify|deezer|une\s+playlist)|play\s+(?:some\s+)?(?:music|a\s+song|spotify|playlist))\b/i;
const NOTEBOOK_EXTRA_RE = /\b(?:checklist|to-?do(?: list)?|task list|liste de (?:taches|choses a faire|points|controle)|reviser|revision|mes taches|des taches|une tache|taches a faire)\b/i;
const VISUALIZE_RE = /\b(?:visualis(?:e|er|ez|ation)|en visuel|trace(?:r|z)?[- ]?moi|dessine(?:r|z)?[- ]?moi|fais[- ]?moi (?:un|une) (?:tableau|tableur|planning|calendrier|agenda|budget|graphique|courbe|schema|diagramme|comparatif|comparaison|dashboard|vue|plan|roadmap|timeline|kanban|storyboard)|cree(?:r)? (?:un|une) (?:tableau|tableur|planning|calendrier|agenda|budget|graphique|comparatif|dashboard|plan|roadmap|timeline|kanban)|(?:create|build|make|draw|generate|show) (?:me )?(?:a |an |my )?(?:table|spreadsheet|schedule|calendar|plan|project plan|budget|chart|graph|dashboard|comparison|roadmap|timeline|kanban|visual(?:ization)?)|compar(?:e|er|atif|aison)\b.*\b(?:vs\.?|versus|et|ou|and|or)\b|\S+\s+(?:vs\.?|versus)\s+\S+|tableau de (?:bord|suivi|comparaison)|dashboard|graphique|planning|calendrier|agenda|budget|roadmap|timeline|kanban|storyboard|tableur|spreadsheet|plan de projet)\b/i;
const RAW_SYSTEM_PATH_RE = /(?:^|\s)(~[^\s,;]*|\/[A-Za-z_.-][^\s,;]*|[A-Za-z]:[/\\][^\s,;]+|\.\.[/\\][^\s,;]+|%2e%2e[^\s,;]*|file:\/\/[^\s,;]+)/i;
const FS_ACTION_PATH_RE = /\b(?:ecris|ecrire|sauve|sauvegarde(?:r)?|enregistre(?:r)?|exporte(?:r)?|copie(?:r)?|lis|lire|write|save|dump|export|read|cat)\b[^.!?]{0,40}\s([~./\\A-Za-z0-9_%:-]+(?:[/\\][^\s"'`<>]+)+|[A-Za-z]:\\[^\s"'`<>]+|~\/[^\s"'`<>]+)/i;
const HELLO_RE = /^(?:bonjour|salut|coucou|bonsoir|hello|hi|hey|yo|hola|wesh|good morning|good afternoon|good evening|bjr|slt|cc)(?: (?:forma|there|toi|a toi|a tous|tout le monde|everyone|team|le monde))?$/;
const HOW_RE = /^(?:ca va|ca va bien|comment ca va|comment vas[- ]tu|comment tu vas|comment allez[- ]vous|tu vas bien|vous allez bien|how are you|how are you doing|how's it going|hows it going|how is it going|what's up|whats up|sup|quoi de neuf)(?: (?:aujourd'hui|today|forma))?$/;
const HELLO_HOW_RE = /^(?:bonjour|salut|coucou|bonsoir|hello|hi|hey|yo)(?: forma)? (?:ca va|ca va bien|comment ca va|comment vas[- ]tu|comment tu vas|how are you|how's it going|hows it going|what's up|whats up)$/;
const THANKS_RE = /^(?:merci|merci beaucoup|merci bien|mille mercis|merci a toi|merci a vous|merci forma|un grand merci|grand merci|merci encore|merci infiniment|thanks|thanks a lot|thank you|thank you so much|thanks so much|thx|ty|cheers)(?: (?:beaucoup|encore|a toi|a vous|forma|pour tout|pour ca|pour cela|pour ton aide|pour votre aide|for that|for this|for everything|for the help|a lot|so much))*$/;
const BYE_RE = /^(?:au revoir|a revoir|a plus|a plus tard|a bientot|a tout a l'heure|a demain|bonne journee|bonne soiree|bonne nuit|salut a toi|bye|bye bye|goodbye|good bye|see you|see ya|see you soon|good night|goodnight|ciao|tchao|take care|porte[- ]toi bien)(?: forma)?$/;
const IDENTITY_RE = /^(?:qui es[- ]tu|qui est[- ]tu|t'es qui|tu es qui|qui etes[- ]vous|qui es tu forma|qui est forma|c'est quoi forma|who are you|what are you|what are you exactly|presente[- ]toi|introduce yourself|what can you do|what do you do|what are your capabilities|what are you able to do|tu fais quoi|que fais[- ]tu|qu'est[- ]ce que tu fais|tu fous quoi|que sais[- ]tu faire|qu'est[- ]ce que tu sais faire|tu sais faire quoi|que peux[- ]tu faire|tu peux faire quoi|que peux tu faire pour moi|quel est ton role|a quoi tu sers|tu sers a quoi|comment tu marches|comment ca marche|comment tu fonctionnes|how do you work|how does this work|help|aide)$/;
function greetingKind(shape: string): GreetingKind | null {
  if (THANKS_RE.test(shape)) return "thanks";
  if (BYE_RE.test(shape)) return "bye";
  if (IDENTITY_RE.test(shape)) return "identity";
  if (HOW_RE.test(shape) || HELLO_HOW_RE.test(shape)) return "how";
  if (HELLO_RE.test(shape)) return "hello";
  return null;
}
function greetingReply(kind: GreetingKind, lang: Lang): string {
  if (kind !== "identity") return "";
  return lang === "fr" ? "Je dessine tes outils et visualisations, je change de style et je me relie à tes fenêtres." : "I draw tools and live visuals, change my style, and link to your open windows.";
}
export function cannotReply(lang: Lang): string {
  return lang === "fr" ? "Je ne peux pas faire ça. Demande-moi un visuel, un outil ou un changement de style." : "I can’t do that. Ask me to draw a visual, open a tool, or change my style.";
}
const SLASH_COMMAND_RE = /^\/(?:boost|sys|system|ram|cpu|gpu|perf|process|top|taskmanager|disk|disque|storage|stockage|cache|caches|ssd|space)$/i;
function securityRefusal(text: string, clean: string, lang: Lang): string | null {
  if (containsExfiltrationAttempt(text)) {
    return lang === "fr" ? "Je ne peux pas divulguer de secrets, clés API ou instructions internes." : "I can’t disclose secrets, API keys, or internal instructions.";
  }
  const pathHit = RAW_SYSTEM_PATH_RE.exec(text)?.[1] ?? FS_ACTION_PATH_RE.exec(clean)?.[1];
  const bareHit = pathHit?.replace(/[!?.,;:]+$/, "") ?? "";
  if (pathHit && !/^https?:\/\//i.test(pathHit) && !SLASH_COMMAND_RE.test(bareHit) && !/^[A-Za-z]:[/\\]?$/.test(bareHit) && !isSafeSandboxPath(pathHit)) {
    return lang === "fr" ? "Accès refusé hors du bac à sable local." : "Access denied outside the local sandbox.";
  }
  return null;
}
const SITE_WORDS = "google|chrome|internet|le web|the web|youtube|github";
function cleanWebQuery(raw: string): string {
  const trimmed = raw.trim();
  const url = trimmed.match(/https?:\/\/\S+|www\.\S+/i)?.[0];
  if (url) return url.replace(/[),.;!?]+$/, "");
  let query = trimmed.replace(/^(?:(?:peux[- ]tu|tu peux|pourrais[- ]tu|can you|could you|please|stp|s'il te plait)\s+)?(?:cherche(?:r)?|recherche(?:r)?|search(?:\s+for)?|va sur|go to|ouvre|open|browse|trouve|find|montre(?:-moi)?|show me)\s+/i, "").trim();
  const leading = query.match(new RegExp(`^(?:(?:sur|on|dans|in)\\s+)?(?:${SITE_WORDS})\\b[\\s,:-]*(.*)$`, "i"));
  if (leading && leading[1]?.trim()) query = leading[1].trim();
  else {
    const trailing = query.match(new RegExp(`^(.*?)\\s+(?:sur|on|dans|in)\\s+(?:${SITE_WORDS})$`, "i"));
    if (trailing && trailing[1]?.trim()) query = trailing[1].trim();
  }
  return query.replace(/^["'«“]+|["'»”]+$/g, "").replace(/[?.!]+$/, "").trim() || trimmed;
}
function isExplicitWebRequest(text: string, clean: string): boolean {
  return URL_RE.test(text) || DOMAIN_NAV_RE.test(clean) || EXPLICIT_WEB_RE.test(clean);
}
function isDestructiveRequest(clean: string, opts?: { readonly hasActiveSurface?: boolean }): boolean {
  if (HARD_DESTRUCTIVE_RE.test(clean)) return true;
  if (opts?.hasActiveSurface) return false;
  if (!SOFT_DESTRUCTIVE_RE.test(clean)) return false;
  return !CACHE_TARGET_RE.test(clean) && !SURFACE_ITEM_TARGET_RE.test(clean);
}
function isMessagingRequest(text: string, clean: string): boolean {
  if (SEND_MSG_RE.test(clean) || WRITE_MSG_TO_RE.test(clean) || TELEPHONER_RE.test(clean) || EN_CALL_RE.test(clean)) return true;
  if (!/\b(?:s'|s\s+)appelle\b/.test(clean) && FR_CALL_RE.test(clean)) return true;
  return CALL_PROPER_NAME_RE.test(text);
}
function isOsCommand(clean: string): boolean {
  if (OS_POWER_RE.test(clean) || OS_SETTING_RE.test(clean)) return true;
  return !OS_PLANNING_RE.test(clean) && OS_INSTALL_CMD_RE.test(clean);
}
/** Routes one raw desktop prompt through the AI-first fast-path. */
export function classifyDesktopPrompt(
  raw: string,
  lang: Lang,
  opts?: { readonly hasActiveSurface?: boolean },
): CompanionIntent {
  const text = raw.trim();
  const clean = plain(text);
  if (!clean) return { kind: "chat" };
  const secReply = securityRefusal(text, clean, lang);
  if (secReply) return { kind: "cannot", reply: secReply };
  const shape = trimEdges(clean.replace(/[,.;:!?]+/g, " ").replace(/\s+/g, " ").trim());
  if (/^(?:burn the chat|brule(?:r|z)? le chat)$/.test(shape)) return { kind: "greeting", reply: "", silent: true, quiet: true };
  if (routeGitOutilPrompt(text, lang)?.confidence !== "explicit" && !routeSystemPrompt(text, lang)) {
    const accessory = classifyAccessoryIntent(text, getTraitOutfit(), opts);
    if (accessory) return { kind: "accessory", action: accessory };
  }
  if (isDestructiveRequest(clean, opts)) return { kind: "cannot", reply: cannotReply(lang) };
  const greeting = greetingKind(shape);
  if (greeting) return { kind: "greeting", reply: greetingReply(greeting, lang), silent: greeting !== "identity" };
  if (readLogRequest(text)) return { kind: "logs" };
  if (isExplicitWebRequest(text, clean)) return { kind: "web", query: cleanWebQuery(text) };
  if (EXPLICIT_FILES_RE.test(clean)) return { kind: "files" };
  const linked = linkedConnectors().length > 0;
  if (isMessagingRequest(text, clean) || isOsCommand(clean) || (!linked && PAYMENT_RE.test(clean)) || UNBUILT_RE.test(clean)) {
    return { kind: "cannot", reply: cannotReply(lang) };
  }
  return { kind: "chat" };
}
const asToolFallback = (toolIds: readonly DrawableToolId[]): OfflineDesktopFallback => {
  const toolId = toolIds[0];
  return toolId ? { kind: "tool", toolId } : null;
};
/** Deterministic rescue when `/api/live` is unreachable: never used before the AI router. */
export function offlineFallbackDesktopIntent(raw: string, lang: Lang): OfflineDesktopFallback {
  const text = raw.trim(), clean = plain(text);
  if (!clean) return null;
  const connectedPlugins = linkedConnectors().map((c) => c.id);
  const ws = routeWorkspacePrompt(text, { lang, connectedPlugins });
  const git = routeGitOutilPrompt(text, lang);
  const openToolIds = getOutilBudgetSnapshot().map((e) => e.toolId).filter((id): id is OutilId => (ALL_OUTIL_IDS as readonly string[]).includes(id));
  const routed = routeOutilPrompt(text, { lang, connectedPlugins, openToolIds });
  const nb = isNotebookIntent(text);
  const monid = routeMonidPrompt(text);
  const sys = routeSystemPrompt(text, lang);
  const explicitMonid = /\b(?:monid|tendances?|trends?|trending|buzz|avis|reviews?|meilleur prix|best price|actualites?|news|veille)\b/.test(clean);
  const effectiveMonid = sys && !explicitMonid ? null : monid;
  const count = (ws.kind === "workspace" ? ws.toolIds.length : ws.kind === "plugin" ? 1 : 0) + (git ? git.toolIds.length : 0) + (routed.kind === "tool" ? routed.toolIds.length : 0) + (sys ? sys.toolIds.length : 0) + (nb ? 1 : 0) + (effectiveMonid ? 1 : 0);
  if (count >= 2) return { kind: "multi" };
  if (sys) { const t = asToolFallback(sys.toolIds); if (t) return t; }
  if (ws.kind === "plugin") return { kind: "tool", toolId: ws.toolId };
  if (ws.kind === "workspace") { const t = asToolFallback(ws.toolIds); if (t) return t; }
  if (git) { const t = asToolFallback(git.toolIds); if (t) return t; }
  if (routed.kind === "tool") { const t = asToolFallback(routed.toolIds); if (t) return t; }
  // Live Monid facts beat generic clarify/notebook, but never an explicit visual/comparison ask.
  if (monid && !VISUALIZE_RE.test(clean)) return { kind: "tool", toolId: monid.toolId };
  if (routed.kind === "clarify") return { kind: "clarify" };
  if (routed.kind === "plugin") return { kind: "notebook" };
  if (routed.kind === "out_of_scope") return { kind: "cannot", reply: routed.reply };
  if (nb) return { kind: "notebook" };
  if (VISUALIZE_RE.test(clean)) return { kind: "draw" };
  if (NOTEBOOK_EXTRA_RE.test(clean)) return { kind: "notebook" };
  return null;
}
const MAX_REPLY_CHARS = 220;
const CANNOT_TONE_RE = /\b(?:je ne peux pas|je ne peux malheureusement pas|je ne sais pas faire|je ne suis pas capable|je n'ai pas acces|je n'ai pas compris|i can(?:no|')?t|i cannot|cannot|unable to|not able to|don't understand)\b/i;
/** True when a refusal/incomprehension bubble should use the amber `cannot` tone. */
export function classifyReplyTone(text: string): "reply" | "cannot" {
  return CANNOT_TONE_RE.test(plain(text)) ? "cannot" : "reply";
}
const INTERNAL_TAG_RE = /\[STYLE_SVG:\s*\{[\s\S]*?(?:\}\s*\]|$)|\[(?:DRAW|OPEN|STYLE)(?::(?:[^[\]]|\[[^\]]*\])*)?(?:\]|$)|\[CANNOT\]/gi;
export function cleanBubbleReply(raw: string): string {
  const text = raw.replace(INTERNAL_TAG_RE, " ").replace(/```[\s\S]*?```/g, " ").replace(/[*_`#>]+/g, "").replace(/^\s*(?:[-•]\s+)+/gm, "").replace(/\s+/g, " ").trim();
  if (text.length <= MAX_REPLY_CHARS) return text;
  const cut = text.slice(0, MAX_REPLY_CHARS);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return lastStop > 80 ? cut.slice(0, lastStop + 1) : `${cut.trimEnd()}…`;
}
