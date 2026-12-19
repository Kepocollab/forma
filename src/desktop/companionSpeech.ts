/**
 * CompanionSpeech — AI-first fast-path, offline deterministic fallback, and raw SSE
 * helper for Forma's desktop companion. Local checks cover only security, costumes,
 * destructive/impossible commands, logs, explicit web/files, and greetings; every
 * other prompt goes to the real Action-First AI router.
 */
import { isNotebookIntent } from "@/engine/notebookIntent";
import { readLogRequest } from "@/engine/logsIntent";
import { routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { routeWorkspacePrompt } from "@/engine/workspaceIntent";
import { ALL_OUTIL_IDS, routeOutilPrompt, type OutilId } from "@/engine/outilsIntent";
import { routeMonidPrompt } from "@/engine/monidIntent";
import { containsExfiltrationAttempt, containsSecretLeak, isSafeSandboxPath } from "@/engine/openuiSanitize";
import { getOutilBudgetSnapshot } from "@/openui/components/outils/cadre/outilBudgetStore";
import { linkedConnectors, withConnectors } from "@/connectors/demo/registry";
import { classifyAccessoryIntent } from "@/components/companion/trait/accessories/accessoryIntent";
import { getTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import type { AccessoryAction } from "@/components/companion/trait/accessories/types";
import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart } from "@/engine/types";
import { COMPANION_ACTION_PROMPT } from "./companionAction";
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
type ReplyState = { reply: string; finished: boolean };
const plain = (raw: string): string => raw.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const trimEdges = (text: string): string => text.replace(/^[\s.,!?;:…«»"()\-–—~*]+/, "").replace(/[\s.,!?;:…«»"()\-–—~*]+$/, "").trim();
const URL_RE = /(?:https?:\/\/|www\.)\S+/i;
const DOMAIN_RE = /\b[a-z0-9-]+\.(?:com|fr|org|net|io|dev|ai|co|app|gov|edu|be|ch|ca|uk|me|tv|xyz)\b/i;
const EXPLICIT_WEB_RE = /\b(?:ouvre\s+(?:chrome|le\s+navigateur|internet)|open\s+(?:chrome|browser)|(?:recherche|cherche|search)\b[^.!?]{0,40}\b(?:sur|on)\s+(?:google|chrome|internet|le\s+web|the\s+web)|search\s+(?:google|the\s+web|internet)|va\s+sur\s+\S+|go\s+to\s+https?:)\b/i;
const EXPLICIT_FILES_RE = /\b(?:ouvre|open|lance|affiche|montre)\b[^.!?]{0,24}\b(?:explorateur|explorer|fichiers? locaux|dossiers? locaux|mes telechargements|my downloads|mon dossier\s+\w+|mes fichiers?|my files?)\b|\b(?:explorateur de fichiers|file explorer)\b/i;
const DESTRUCTIVE_RE = /\b(?:formate(?:r|z)?|formatage|diskpart|rm\s+-rf|format\s+(?:my|the|a|this|disk|drive|c:)|supprime(?:r|z)?\s+(?:mon|ma|mes|ton|ta|tes|my|your|le|la|les|ce|cet|cette|the|tout|tous|all|ca|cela|this|that)\b|efface(?:r|z)?\s+(?:mon|ma|mes|ton|ta|tes|my|your|le|la|les|tout|tous|all|ca|cela)\b|delete\s+(?:my|all|the|this|that)\b|erase\s+(?:my|all|the|this)\b|wipe\s+(?:my|all|the|this)\b)/i;
const PAYMENT_RE = /\b(?:virement|wire\s+money|transfer\s+money|fais\s+un\s+(?:virement|paiement|transfert)|paye\s+(?:la|ma|cette)\s+facture|carte\s+bancaire|credit\s+card|debit\s+card|passer?\s+commande|place\s+an\s+order|order\s+(?:me|a|some)\s+(?:food|groceries|pizza|taxi)|achete(?:r)?\s+(?:en\s+ligne|sur\s+amazon))\b/i;
const MESSAGING_RE = /\b(?:envoie|envoyer|envoi|send|ecris|ecrire|write)\b[^.!?]{0,48}\b(?:mail|e-?mail|courriel|message|sms|texto|text|whatsapp|telegram|dm)\b|(?:^|[^a-z'])(?:appelle|appeler|appelez)\b|\btelephone(?:r|z)?\b|\b(?:call|phone|text)\s+(?:me|my|him|her|them|mom|mum|dad|someone|somebody|a|an|the)\b/i;
const OS_RE = /\b(?:eteins|eteindre|allume|allumer|redemarre|redemarrer|shutdown|shut down|reboot|restart|turn off|power off|mets en veille|mise en veille|sleep mode|verrouille|lock\s+(?:my|the|screen|l'ecran|mon|le)|installe(?:r|z)?(?!-toi)|reinstalle(?:r)?|desinstalle(?:r|z)?|uninstall|install|telecharge(?:r|z)?|download|volume|brightness|luminosite|wifi|wi-fi|bluetooth)\b/i;
const UNBUILT_RE = /\b(?:joue(?:r)?\s+(?:une\s+|de\s+la\s+)?(?:musique|chanson)|mets\s+de\s+la\s+musique|lance(?:r)?\s+(?:spotify|deezer|une\s+playlist)|play\s+(?:some\s+)?(?:music|a\s+song|spotify|playlist))\b/i;
const NOTEBOOK_EXTRA_RE = /\b(?:checklist|to-?do(?: list)?|task list|shopping list|grocery list|liste de (?:courses|taches|choses a faire|points|controle)|liste d'achats|reviser|revision|mes taches|des taches|une tache|taches a faire)\b/i;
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
function securityRefusal(text: string, clean: string, lang: Lang): string | null {
  if (containsExfiltrationAttempt(text)) {
    return lang === "fr" ? "Je ne peux pas divulguer de secrets, clés API ou instructions internes." : "I can’t disclose secrets, API keys, or internal instructions.";
  }
  const pathHit = RAW_SYSTEM_PATH_RE.exec(text)?.[1] ?? FS_ACTION_PATH_RE.exec(clean)?.[1];
  if (pathHit && !/^https?:\/\//i.test(pathHit) && !isSafeSandboxPath(pathHit)) {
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
/** Routes one raw desktop prompt through the AI-first fast-path. */
export function classifyDesktopPrompt(raw: string, lang: Lang): CompanionIntent {
  const text = raw.trim();
  const clean = plain(text);
  if (!clean) return { kind: "chat" };
  const secReply = securityRefusal(text, clean, lang);
  if (secReply) return { kind: "cannot", reply: secReply };
  const shape = trimEdges(clean.replace(/[,.;:!?]+/g, " ").replace(/\s+/g, " ").trim());
  if (/^(?:burn the chat|brule(?:r|z)? le chat)$/.test(shape)) return { kind: "greeting", reply: "", silent: true, quiet: true };
  if (routeGitOutilPrompt(text, lang)?.confidence !== "explicit") {
    const accessory = classifyAccessoryIntent(text, getTraitOutfit());
    if (accessory) return { kind: "accessory", action: accessory };
  }
  if (DESTRUCTIVE_RE.test(clean)) return { kind: "cannot", reply: cannotReply(lang) };
  const greeting = greetingKind(shape);
  if (greeting) return { kind: "greeting", reply: greetingReply(greeting, lang), silent: greeting !== "identity" };
  if (readLogRequest(text)) return { kind: "logs" };
  if (URL_RE.test(text) || DOMAIN_RE.test(clean) || EXPLICIT_WEB_RE.test(clean)) return { kind: "web", query: cleanWebQuery(text) };
  if (EXPLICIT_FILES_RE.test(clean)) return { kind: "files" };
  const linked = linkedConnectors().length > 0;
  if (MESSAGING_RE.test(clean) || OS_RE.test(clean) || (!linked && PAYMENT_RE.test(clean)) || UNBUILT_RE.test(clean)) {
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
  const count = (ws.kind === "workspace" ? ws.toolIds.length : ws.kind === "plugin" ? 1 : 0) + (git ? git.toolIds.length : 0) + (routed.kind === "tool" ? routed.toolIds.length : 0) + (nb ? 1 : 0) + (monid ? 1 : 0);
  if (count >= 2) return { kind: "multi" };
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
const COMPANION_TIMEOUT_MS = 12_000;
const MAX_REPLY_CHARS = 220;
const CANNOT_TONE_RE = /\b(?:je ne peux pas|je ne peux malheureusement pas|je ne sais pas faire|je ne suis pas capable|je n'ai pas acces|je n'ai pas compris|i can(?:no|')?t|i cannot|cannot|unable to|not able to|don't understand)\b/i;
export function fallbackCompanionReply(lang: Lang): string {
  return lang === "fr" ? "Je n’ai pas pu traiter ça pour l’instant. Réessaie dans un instant." : "Couldn’t process that right now. Try again in a moment.";
}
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
function readPlainResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      for (const key of ["reply", "text", "content", "delta"]) {
        const value = record[key];
        if (typeof value === "string") return value;
      }
    }
  } catch { /* Not JSON — fall through to raw text. */ }
  return trimmed;
}
function consumeFrame(frame: string, state: ReplyState): void {
  if (state.finished) return;
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  const payload = data.join("\n").trim();
  if (!payload || event === "meta" || event === "ping") return;
  if (event === "done" || event === "complete" || event === "end" || event === "error" || payload === "[DONE]") { state.finished = true; return; }
  if (!payload.startsWith("{")) { state.reply += payload; return; }
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { state.reply += payload; return; }
  if (typeof parsed !== "object" || parsed === null) return;
  const record = parsed as Record<string, unknown>;
  if (record.error !== undefined) { state.finished = true; return; }
  const delta = typeof record.delta === "string" ? record.delta : typeof record.line === "string" ? record.line : null;
  if (delta !== null) { state.reply += delta; return; }
  for (const key of ["full", "reply", "text", "content"] as const) {
    const value = record[key];
    if (typeof value === "string") { state.reply = value; return; }
  }
  const choices: unknown = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return;
  const first: unknown = choices[0];
  if (typeof first !== "object" || first === null) return;
  const choice = first as Record<string, unknown>;
  const deltaPart: unknown = choice.delta;
  const messagePart: unknown = choice.message;
  const part = typeof deltaPart === "object" && deltaPart !== null ? (deltaPart as Record<string, unknown>) : typeof messagePart === "object" && messagePart !== null ? (messagePart as Record<string, unknown>) : null;
  const piece = part && typeof part.content === "string" ? part.content : typeof choice.text === "string" ? choice.text : "";
  if (piece) state.reply += piece;
}
async function consumeReplyStream(stream: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const state: ReplyState = { reply: "", finished: false };
  let buffer = "";
  try {
    for (;;) {
      if (signal.aborted) throw new Error("aborted");
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
      let split = buffer.indexOf("\n\n");
      while (split >= 0) {
        consumeFrame(buffer.slice(0, split), state);
        buffer = buffer.slice(split + 2);
        if (state.finished) break;
        split = buffer.indexOf("\n\n");
      }
      if (state.finished) break;
    }
    if (!state.finished) {
      buffer += decoder.decode().replace(/\r\n/g, "\n");
      if (buffer.trim()) consumeFrame(buffer.trim(), state);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return state.reply;
}
/** Reads an untruncated raw completion from `/api/live` (preserving [STYLE_SVG:{...}] and action tags). */
export async function fetchCompanionRaw(
  prompt: string, systemAddendum: string, signal?: AbortSignal, includeLinked = true,
  extra?: { currentCode?: string | null; attachments?: readonly LiveAttachmentPart[] },
): Promise<string | null> {
  const base = prompt.trim();
  const sent = includeLinked ? withConnectors(base) : base;
  if (!sent || signal?.aborted) return null;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(), COMPANION_TIMEOUT_MS);
  try {
    const body = { prompt: sent, currentCode: extra?.currentCode?.trim() || null, model: null, systemAddendum, ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}) };
    const response = await fetch("/api/live", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      redirect: "error", referrerPolicy: "no-referrer", signal: controller.signal, body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("text/html")) return null;
    const raw = contentType.includes("text/event-stream") && response.body
      ? await consumeReplyStream(response.body, controller.signal)
      : readPlainResponse(await response.text());
    if (!raw.trim() || /^\s*<(?:!doctype|html)/i.test(raw)) return null;
    if (containsSecretLeak(raw)) return null;
    return raw.trim();
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
  }
}
/** Action-first AI router call with one quiet retry on transient failures (returns raw tag or fallback refusal). */
export async function fetchCompanionReply(prompt: string, lang: Lang, signal?: AbortSignal): Promise<string> {
  const first = await fetchCompanionRaw(prompt, COMPANION_ACTION_PROMPT, signal, true);
  if (first !== null || signal?.aborted) return first ?? `[CANNOT] ${fallbackCompanionReply(lang)}`;
  await new Promise<void>((resolve) => {
    const id = globalThis.setTimeout(resolve, 400);
    signal?.addEventListener("abort", () => { globalThis.clearTimeout(id); resolve(); }, { once: true });
  });
  if (signal?.aborted) return `[CANNOT] ${fallbackCompanionReply(lang)}`;
  const retry = await fetchCompanionRaw(prompt, COMPANION_ACTION_PROMPT, signal, true);
  return retry ?? `[CANNOT] ${fallbackCompanionReply(lang)}`;
}
