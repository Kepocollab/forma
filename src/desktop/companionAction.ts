/**
 * Silent, Action-First AI routing protocol for broad/natural DesktopCompanion prompts.
 * Trait NEVER talks when it can ACT visually: change style (preset or live custom SVG),
 * open any of the 36 catalog tools (incl. the 3 live Monid tools), Notebook, Logs, or a rich interactive OpenUI visualization,
 * or open File Explorer / Chrome. Speaks ONLY on [CANNOT] (impossible or unintelligible).
 */
import { ALL_PRESET_ACCESSORY_IDS, ACCESSORY_BY_ID, CURATED_LOOKS } from "@/components/companion/trait/accessories/catalog";
import { classifyAccessoryIntent } from "@/components/companion/trait/accessories/accessoryIntent";
import { parseCustomAccessoryJson } from "@/components/companion/trait/accessories/customAccessory";
import { getTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import type { AccessoryAction, AccessoryCategory, AccessoryId } from "@/components/companion/trait/accessories/types";
import { formatToolCatalogForPrompt, isDrawableToolId, TOOL_CATALOG_BY_ID, type DrawableToolId } from "@/engine/toolCatalog";

export type DesktopOpenUiMode = "auto" | "notebook" | "rich";

export type CompanionAiAction =
  | { readonly kind: "multi" }
  | { readonly kind: "notebook" }
  | { readonly kind: "logs" }
  | { readonly kind: "tool"; readonly toolId: DrawableToolId }
  | { readonly kind: "draw"; readonly prompt: string }
  | { readonly kind: "style"; readonly action: AccessoryAction }
  | { readonly kind: "files" }
  | { readonly kind: "web"; readonly query: string };

export interface ParsedCompanionResult {
  readonly action: CompanionAiAction | null;
  readonly cannot: boolean;
  readonly text: string;
}

const STYLE_LIST = ALL_PRESET_ACCESSORY_IDS.join(", ");
const TOOL_CATALOG_PROMPT = formatToolCatalogForPrompt();

export const COMPANION_ACTION_PROMPT =
  `STRICT: You are Forma's SILENT action router for "Trait", a visual hand-drawn desktop companion. ` +
  `CORE LAW: Trait NEVER chats, roleplays, or narrates in text when it can ACT visually. ` +
  `Output ONLY ONE action tag (no extra prose), unless genuinely impossible/trivia -> [CANNOT] <short sentence, max 18 words>.\n` +
  `AVAILABLE ACTIONS:\n` +
  `1. [OPEN:<toolId>] — PREFER THIS whenever ONE of the 36 tools in the catalog below fits, even from casual, messy, or indirect FR or EN phrasing ` +
  `(cooking countdown -> minuteur, grocery items -> courses, restaurant split -> addition, failing tests/red CI -> gh-ci, unread emails -> gmail, finding CV/doc -> drive, free slots/meetings -> calendar). ` +
  `MONID ROUTING (strict — ONLY when the prompt names a concrete product, brand, platform, or topic AND asks for live web data): ` +
  `(live social trends/buzz/viral on TikTok/YouTube/X -> monid-trend, reviews/opinions/best prices of a NAMED product/brand -> monid-review, recent news/market watch on a NAMED topic -> monid-signal). ` +
  `NEVER trigger Monid when the user asks a vague/context-free question with NO named product or topic (e.g. "quel est le meilleur modèle ?", "lequel est le mieux ?", "c'est lequel le top ?" without specifying what or without a linked window) — instead emit [CANNOT] with a brief 1-line clarifying question asking what domain/product they mean or inviting them to link a window. ` +
  `When the user explicitly requests 2+ tools OR a tool + notebook at the same time (e.g. "un notebook et un minuteur", "un minuteur et ma liste de courses"), output [OPEN:multi] instead of picking only one tool.\n` +
  `2. [DRAW:<concise brief>] — Draw a rich interactive OpenUI visualization for comparisons (A vs B), tables, charts, project roadmaps/Gantt, ` +
  `multi-category budgets, dashboards, or multi-tool daily briefings ("fais le point sur ma journée"). Never use [DRAW] when the user asks for 2+ distinct tools or a tool + notebook: emit [OPEN:multi].\n` +
  `3. [OPEN:notebook] — Draw an interactive spiral notebook ONLY for free-form writing, taking notes, a blank page, or brainstorming (NOT shopping lists or tasks that fit a dedicated tool).\n` +
  `4. [OPEN:web:<query>] — ONLY for opening one specific URL or when the user EXPLICITLY asks to open Chrome/the browser. NEVER use [OPEN:web] for live web trends, product opinions/prices, or recent news — [OPEN:monid-trend], [OPEN:monid-review] or [OPEN:monid-signal] always fit better.\n` +
  `5. [OPEN:files] — ONLY for local PC files/folders/downloads.\n` +
  `6. [OPEN:logs] — Draw the live activity/Git/GitHub log stream.\n` +
  `7. [STYLE:preset:<id1,id2>] — Equip built-in accessories/costumes on Trait. IDs: ${STYLE_LIST}. Use [STYLE:remove:all] (or head/eyes/hand) to remove, or [STYLE:random] for a surprise look.\n` +
  `8. [STYLE_SVG:{"head":{...},"eyes":{...},"hand":{...},"face":{"eyes":"happy","mouth":"grin","brows":"none"}}] — Draw a brand-new custom costume/profession/item on Trait when NOT in the preset list (e.g. viking, vampire, scuba diver, mustache, bunny ears, santa). Body circle cx=50 cy=50 r=43 (head y=-32..16 x=10..90; eyes (41,45)&(59,45); hand x=94..140 y=18..76). Each slot has strokes:[{d,cls:"trait-ink|trait-amber|trait-steel|trait-sienna|trait-forest|trait-coral",w:2.2..3.1}] and optional fills:[{d,fill:"surface|amber|steel|forest|dark|coral|sienna"}].\n` +
  `9. [CANNOT] <short sentence, max 18 words> — ONLY for real-world side effects (bank transfer, sending emails/SMS, deleting OS files, hardware/audio control), pure general-knowledge trivia ("capitale de la Mongolie"), or underspecified context-free questions that name no product/topic/tool ("quel est le meilleur modèle ?"). NEVER emit [CANNOT] when the user names a concrete product/topic for live web trends, buyer reviews/prices, or recent news — emit [OPEN:monid-trend], [OPEN:monid-review], or [OPEN:monid-signal] instead!\n` +
  `FORBIDDEN: NEVER roleplay in text (NEVER reply "Je suis ta princesse" — emit [STYLE:...] or [STYLE_SVG:...]). NEVER promise to draw without emitting the tag. ` +
  `If linked account data is provided below and the user asks to check/show/visualize it, emit [DRAW:...] or the matching [OPEN:<toolId>].\n` +
  `TOOL CATALOG (id: when to use — NOT when):\n${TOOL_CATALOG_PROMPT}`;

const TAG_HEAD_LIMIT = 120;
const OPEN_TAG_RE = /\[OPEN:([a-z0-9_-]+)(?::([^\]]*))?\]/i;
const OPEN_ALL_RE = /\[OPEN:([a-z0-9_-]+)(?::[^\]]*)?\]/gi;
const DRAW_TAG_RE = /\[DRAW(?::([^\]]*))?\]/i;
const STYLE_TAG_RE = /\[STYLE:([a-z]+)(?::([^\]]+))?\]/i;
const STYLE_SVG_RE = /^[\s>*•-]*\[STYLE_SVG:\s*(\{[\s\S]*\})\s*\]/i;
const CANNOT_TAG_RE = /\[CANNOT\]/i;

const PROMISE_DRAW_RE = /\b(?:je te dessine|je t'ouvre|je te prepare|je vais dessiner|je lance|voici ton|voici un tableau|voici une vue|i'll draw|i will draw|drawing you|opening a|here is a visual)\b/i;
const ROLEPLAY_STYLE_RE = /\b(?:je suis (?:ta|ton|une|un|le|la)|me voila en|me voici en|je me mets en|je me deguise en|i am your|i'm your|i am a|now i'm a)\b/i;
const WRITE_HINT_RE = /\b(?:ecri(?:re|s)|noter|notes?|carnet|feuille|brouillon|idees?|write|writing|jot|pad|notebook)\b/i;
const VISUAL_RESCUE_RE = /\b(?:visualis(?:e|er|ation)|trace(?:r|-moi)?|dessine(?:r|-moi)?|tableau|tableur|dashboard|graphique|courbe|compar(?:e|er|atif|aison)|planning|budget|calendrier|agenda|organis(?:e|er)|planifi(?:e|er)|checklist|kanban|montre[- ]?moi en visuel|en visuel|resume visuel|show visually|visualize|chart|table|compare|roadmap|timeline)\b/i;

const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function unwrapFences(raw: string): string {
  const t = raw.trim();
  const m = /^```(?:[a-z0-9_-]+)?\s*\n?([\s\S]*?)\n?```$/i.exec(t);
  return (m?.[1] ?? t).trim();
}

function parseStyleTag(mode: string, arg: string): AccessoryAction | null {
  const m = mode.toLowerCase();
  if (m === "remove" || m === "clear") {
    const a = arg.toLowerCase();
    const cats: AccessoryCategory[] = [];
    if (!a || a === "all" || a === "tout") return { kind: "remove", categories: ["eyes", "head", "hand"] };
    if (a.includes("eye")) cats.push("eyes");
    if (a.includes("head")) cats.push("head");
    if (a.includes("hand")) cats.push("hand");
    return { kind: "remove", categories: cats.length ? cats : ["eyes", "head", "hand"] };
  }
  if (m === "random") {
    const outfit = getTraitOutfit();
    const pick = CURATED_LOOKS.find((look) => !look.every((id) => outfit.eyes === id || outfit.head === id || outfit.hand === id)) ?? CURATED_LOOKS[0]!;
    return { kind: "equip", items: pick, selfChosen: true, clearOthers: true };
  }
  if (m === "preset" || m === "equip") {
    const ids = arg
      .split(/[,\s|+]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is AccessoryId => ACCESSORY_BY_ID.has(s as AccessoryId));
    if (ids.length > 0) return { kind: "equip", items: ids, selfChosen: false, clearOthers: true };
  }
  return null;
}

export function parseCompanionAction(rawReply: string, userPrompt = ""): ParsedCompanionResult {
  const unwrapped = unwrapFences(rawReply);

  const svgMatch = STYLE_SVG_RE.exec(unwrapped);
  if (svgMatch?.[1]) {
    const defs = parseCustomAccessoryJson(svgMatch[1], userPrompt.slice(0, 28));
    if (defs.length > 0) return { action: { kind: "style", action: { kind: "custom", defs, clearOthers: true, label: userPrompt } }, cannot: false, text: "" };
  }

  const head = unwrapped.slice(0, TAG_HEAD_LIMIT);
  let hasMultiTag = false;
  const openTargets = new Set<string>();
  OPEN_ALL_RE.lastIndex = 0;
  for (let m = OPEN_ALL_RE.exec(head); m; m = OPEN_ALL_RE.exec(head)) {
    const key = (m[1] ?? "").toLowerCase();
    if (key === "multi") hasMultiTag = true;
    else if (key === "notebook" || key === "carnet") openTargets.add("notebook");
    else if (isDrawableToolId(key)) openTargets.add(key);
  }
  if (hasMultiTag || openTargets.size >= 2) return { action: { kind: "multi" }, cannot: false, text: "" };
  const candidates: Array<{ kind: "style" | "draw" | "open" | "cannot"; match: RegExpExecArray }> = [];
  for (const [kind, rx] of [
    ["style", STYLE_TAG_RE],
    ["draw", DRAW_TAG_RE],
    ["open", OPEN_TAG_RE],
    ["cannot", CANNOT_TAG_RE],
  ] as const) {
    const match = rx.exec(head);
    if (match) candidates.push({ kind, match });
  }
  candidates.sort((a, b) => a.match.index - b.match.index);

  for (const { kind, match } of candidates) {
    const text = unwrapped.slice(match.index + (match[0]?.length ?? 0)).trim();
    if (kind === "style") {
      const parsedStyle = parseStyleTag(match[1] ?? "", match[2] ?? "");
      if (parsedStyle) return { action: { kind: "style", action: parsedStyle }, cannot: false, text };
      continue;
    }
    if (kind === "draw") {
      const arg = (match[1] ?? "").trim();
      return { action: { kind: "draw", prompt: arg || userPrompt }, cannot: false, text };
    }
    if (kind === "open") {
      const key = (match[1] ?? "").toLowerCase();
      const arg = (match[2] ?? "").trim();
      if (key === "notebook" || key === "carnet") return { action: { kind: "notebook" }, cannot: false, text };
      if (key === "logs" || key === "log") return { action: { kind: "logs" }, cannot: false, text };
      if (key === "files" || key === "explorer") return { action: { kind: "files" }, cannot: false, text };
      if (key === "web" || key === "chrome") return { action: { kind: "web", query: arg || userPrompt }, cannot: false, text };
      if (isDrawableToolId(key)) return { action: { kind: "tool", toolId: key }, cannot: false, text };
      return { action: null, cannot: false, text };
    }
    return { action: null, cannot: true, text };
  }

  // Safety nets: NEVER allow passive roleplay or unfulfilled draw promises when an action fits.
  const cleanReply = plain(unwrapped);
  const cleanPrompt = plain(userPrompt);

  if (ROLEPLAY_STYLE_RE.test(cleanReply)) {
    const rescuedStyle = classifyAccessoryIntent(userPrompt, getTraitOutfit());
    if (rescuedStyle) return { action: { kind: "style", action: rescuedStyle }, cannot: false, text: "" };
    return { action: { kind: "style", action: { kind: "custom_style", subject: userPrompt.slice(0, 36) } }, cannot: false, text: "" };
  }

  if (PROMISE_DRAW_RE.test(cleanReply)) {
    const mentioned = (Object.keys(TOOL_CATALOG_BY_ID) as DrawableToolId[]).find(
      (id) => cleanReply.includes(id) || cleanReply.includes(plain(TOOL_CATALOG_BY_ID[id].titleFr)),
    );
    if (mentioned) return { action: { kind: "tool", toolId: mentioned }, cannot: false, text: unwrapped };
    if (WRITE_HINT_RE.test(cleanPrompt) || WRITE_HINT_RE.test(cleanReply) || /\b(?:truc|espace|endroit)\b/.test(cleanReply)) {
      return { action: { kind: "notebook" }, cannot: false, text: unwrapped };
    }
    return { action: { kind: "draw", prompt: userPrompt }, cannot: false, text: unwrapped };
  }

  if (VISUAL_RESCUE_RE.test(cleanPrompt) && !/\b(?:je ne peux pas|impossible|i can(?:'|no)?t)\b/i.test(cleanReply)) {
    return { action: { kind: "draw", prompt: userPrompt }, cannot: false, text: "" };
  }

  return { action: null, cannot: true, text: unwrapped };
}

export function buildOpenUiPromptForAction(action: CompanionAiAction, userPrompt: string): { prompt: string; mode: DesktopOpenUiMode; targetToolId?: DrawableToolId } | null {
  if (action.kind === "notebook") return { prompt: `Carnet — ${userPrompt}`, mode: "notebook" };
  if (action.kind === "logs") return { prompt: userPrompt, mode: "auto" };
  if (action.kind === "tool") return { prompt: userPrompt, mode: "auto", targetToolId: action.toolId };
  if (action.kind === "draw") return { prompt: userPrompt || action.prompt, mode: "rich" };
  return null;
}

export function dispatchCompanionAiAction(
  action: CompanionAiAction,
  userPrompt: string,
  extraContext: string,
  ops: {
    onOpenExplorer: () => void;
    onOpenChromeSearch: (q: string) => void;
    onRunOpenUiPrompt?: (p: string, ctx?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId) => void;
    onStyleAction?: (a: AccessoryAction) => void;
  },
): void {
  if (action.kind === "multi") { ops.onRunOpenUiPrompt?.(userPrompt, extraContext || undefined, "auto"); return; }
  if (action.kind === "files") { ops.onOpenExplorer(); return; }
  if (action.kind === "web") { ops.onOpenChromeSearch(action.query); return; }
  if (action.kind === "style") { ops.onStyleAction?.(action.action); return; }
  const built = buildOpenUiPromptForAction(action, userPrompt);
  if (built) ops.onRunOpenUiPrompt?.(built.prompt, extraContext || undefined, built.mode, built.targetToolId);
}
