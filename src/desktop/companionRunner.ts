/**
 * Silent Action-First command runner for DesktopCompanion.
 * Executes visual actions (custom/preset styles, OpenUI tools/notebooks/rich visuals,
 * Chrome, Explorer) with ZERO speech bubble. Opens the speech bubble ONLY when Trait
 * cannot understand or cannot perform the request.
 */
import { CURATED_LOOKS } from "@/components/companion/trait/accessories/catalog";
import { CUSTOM_STYLE_SYSTEM_PROMPT, parseCustomAccessoryJson } from "@/components/companion/trait/accessories/customAccessory";
import { getTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import type { AccessoryAction } from "@/components/companion/trait/accessories/types";
import type { TraitActor } from "@/components/companion/trait/traitActor";
import type { TraitBase, TraitCueKind } from "@/components/companion/trait/traitCues";
import { matchTraitMemePrompt, triggerTraitMeme } from "@/components/companion/memes/memeTrigger";
import { HOME_STARTER_PROMPTS } from "@/components/HomeHeroStarters";
import { isMonidToolId, routeMonidPrompt } from "@/engine/monidIntent";
import { buildOfflineRichProgram } from "@/engine/offlineRichBuilders";
import { isZeroPeopleContradiction } from "@/engine/outilsIntent";
import { routeSystemPrompt } from "@/engine/systemOutilsIntent";
import { isNotebookIntent } from "@/engine/notebookIntent";
import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart, LiveErrorInfo } from "@/engine/types";
import { buildDesktopCompareFallback } from "@/openui/toolStrictPrompts";
import type { CompanionSpeechTone } from "./CompanionReplyBubble";
import { runDesktopAccessoryAction } from "./companionAccessory";
import { COMPANION_ACTION_PROMPT, dispatchCompanionAiAction, parseCompanionAction, type DesktopOpenUiMode } from "./companionAction";
import { cannotReply, classifyDesktopPrompt, cleanBubbleReply, fallbackCompanionReply, fetchCompanionRawWithStatus, offlineFallbackDesktopIntent, type OfflineDesktopFallback } from "./companionSpeech";
import { markOfflinePromptHint } from "./desktopOverlayPlacement";
import { classifyLiveError, notifyLiveError } from "./liveErrorNotice";

const THINK_MS = 40, WORK_MS = 120, CANNOT_BEAT_MS = 60;
const MULTI_BLOCK_RE = /\b(?:dashboard|tableau de bord|breakdown|r[ée]partition|multi[- ]?(?:bloc|block|panel|section|view|widget)|overview|vue d['’]ensemble)\b/i;
const COMPARE_WORD_RE = /\b(?:compar(?:e|er|atif|aison|ison)|vs\.?|versus|contre)\b/i;
const normStarter = (raw: string): string => raw.trim().toLowerCase().replace(/\s+/g, " ");
const STARTER_ROUTES = new Map<string, { mode: DesktopOpenUiMode; toolId?: DrawableToolId }>([
  ["split a $78.10 dinner between 4 friends with editable names", { mode: "auto", toolId: "addition" }],
  ["partage une addition de 78,10 € entre 4 amis avec prénoms modifiables", { mode: "auto", toolId: "addition" }],
  ["daily focus & habit dashboard for this week", { mode: "auto", toolId: "habitudes" }],
  ["tableau d'habitudes et focus de la semaine", { mode: "auto", toolId: "habitudes" }],
  ["plan my 3 priorities for tomorrow with time blocks", { mode: "notebook" }],
  ["planifie mes 3 priorités de demain par créneaux", { mode: "notebook" }],
  ...HOME_STARTER_PROMPTS.en.map((p) => [normStarter(p), { mode: "notebook" as DesktopOpenUiMode }] as const),
  ...HOME_STARTER_PROMPTS.fr.map((p) => [normStarter(p), { mode: "notebook" as DesktopOpenUiMode }] as const),
]);

export interface CompanionRunOps {
  onOpenChromeSearch: (query: string) => void;
  onOpenExplorer: () => void;
  onRunOpenUiPrompt?: (prompt: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[], liveError?: LiveErrorInfo) => void;
}

export interface CompanionRunnerEnv {
  lang: "fr" | "en";
  offline?: boolean;
  hasActiveSurface?: boolean;
  activeSurfaceCode?: string;
  attachments?: readonly LiveAttachmentPart[];
  hasAttachedSources?: boolean;
  isCurrent: () => boolean;
  after: (ms: number, fn: () => void) => void;
  setBase: (base: TraitBase) => void;
  fireCue: (kind: TraitCueKind) => void;
  pulseActor: () => void;
  showCannot: (text: string, tone?: CompanionSpeechTone) => void;
  setAbort: (ac: AbortController | null) => void;
  onRoutingChange?: (prompt: string | null) => void;
  ops: CompanionRunOps;
}

function pickFallbackLook(): AccessoryAction {
  const outfit = getTraitOutfit();
  const pick = CURATED_LOOKS.find((look) => !look.every((id) => outfit.eyes === id || outfit.head === id || outfit.hand === id)) ?? CURATED_LOOKS[0]!;
  return { kind: "equip", items: pick, selfChosen: true, clearOthers: true };
}

function runCustomStyleLive(subject: string, env: CompanionRunnerEnv): void {
  if (env.offline) {
    runDesktopAccessoryAction({ action: pickFallbackLook(), after: env.after, isCurrent: env.isCurrent, setBase: env.setBase, fireCue: env.fireCue });
    return;
  }
  env.setBase("think");
  const ac = new AbortController();
  env.setAbort(ac);
  void (async () => {
    const raw = (await fetchCompanionRawWithStatus(`Costume / style to draw on Trait: ${subject}`, CUSTOM_STYLE_SYSTEM_PROMPT, ac.signal, false)).text;
    if (!env.isCurrent() || ac.signal.aborted) return;
    env.setAbort(null);
    const defs = raw ? parseCustomAccessoryJson(raw, subject) : [];
    const action: AccessoryAction = defs.length > 0
      ? { kind: "custom", defs, clearOthers: true, label: subject }
      : pickFallbackLook();
    runDesktopAccessoryAction({ action, after: env.after, isCurrent: env.isCurrent, setBase: env.setBase, fireCue: env.fireCue });
  })();
}

function dispatchOfflineFallback(
  text: string, extraContext: string, hasAtt: boolean, att: readonly LiveAttachmentPart[] | undefined,
  env: CompanionRunnerEnv, precomputed?: OfflineDesktopFallback,
): void {
  const fb = (precomputed !== undefined ? precomputed : offlineFallbackDesktopIntent(text, env.lang))
    ?? (hasAtt
      ? (/\b(?:compar|visualis|tableau|chart|graph|budget|plan|resume|analy[sz]|dashboard|schema|table|matrix|matrice)\b/i.test(text)
        ? { kind: "draw" as const }
        : { kind: "notebook" as const })
      : null);
  if (isZeroPeopleContradiction(text)) { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "clarify", undefined, att); return; }
  if (!hasAtt && buildOfflineRichProgram(text, env.lang)) { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "rich", undefined, att); return; }
  if (fb?.kind === "tool") { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "auto", fb.toolId, att); return; }
  if (fb?.kind === "multi") { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "multi", undefined, att); return; }
  if (fb?.kind === "clarify") { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "clarify", undefined, att); return; }
  if (fb?.kind === "notebook") { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "notebook", undefined, att); return; }
  if (fb?.kind === "draw") { markOfflinePromptHint(text); env.setBase("idle"); env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "rich", undefined, att); return; }
  if (fb?.kind === "cannot") { env.setBase("idle"); env.showCannot(fb.reply, "cannot"); env.fireCue("oops"); return; }
  env.setBase("idle");
  env.showCannot(fallbackCompanionReply(env.lang), "reply");
}

function handleStyleAction(action: AccessoryAction, env: CompanionRunnerEnv): void {
  if (action.kind === "custom_style") {
    runCustomStyleLive(action.subject, env);
    return;
  }
  runDesktopAccessoryAction({ action, after: env.after, isCurrent: env.isCurrent, setBase: env.setBase, fireCue: env.fireCue });
}

export function executeDesktopPrompt(text: string, extraContext: string, env: CompanionRunnerEnv): void {
  const surfaceActive = Boolean(env.hasActiveSurface || env.activeSurfaceCode?.trim());
  const att = env.attachments?.length ? env.attachments : undefined;
  const hasAtt = Boolean(extraContext.trim() || att);
  const hasUserAtt = Boolean(att?.length || env.hasAttachedSources);
  const meme = matchTraitMemePrompt(text);
  if (meme && triggerTraitMeme(meme)) { env.setBase("idle"); return; }
  const intent = classifyDesktopPrompt(text, env.lang, { hasActiveSurface: surfaceActive });
  if (intent.kind === "logs") { env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "auto", undefined, att); return; }
  if (intent.kind === "accessory") { handleStyleAction(intent.action, env); return; }

  const openExplorer = /\b(?:ouvre|open|lance|launch|affiche)\b[^.!?]{0,24}\b(?:explorateur|explorer|dossier|folder|documents?|telechargements?|downloads?)\b/i.test(text);
  if (intent.kind === "web" || (intent.kind === "files" && (!extraContext || openExplorer))) {
    env.setBase("think");
    env.after(THINK_MS, () => {
      if (!env.isCurrent()) return;
      env.setBase("work");
      env.after(40, () => { if (env.isCurrent()) env.pulseActor(); });
      env.after(280, () => { if (env.isCurrent()) env.pulseActor(); });
      if (intent.kind === "web") env.ops.onOpenChromeSearch(intent.query);
      else env.ops.onOpenExplorer();
      env.after(WORK_MS, () => {
        if (!env.isCurrent()) return;
        env.setBase("idle");
        env.fireCue("done");
      });
    });
    return;
  }

  if (intent.kind === "greeting") {
    if (intent.quiet) { env.setBase("idle"); return; }
    if (intent.silent || !intent.reply) {
      env.setBase("idle");
      env.fireCue("wink");
      return;
    }
    env.setBase("idle");
    env.showCannot(intent.reply, "warm");
    env.fireCue("wink");
    return;
  }

  if (intent.kind === "cannot") {
    env.setBase("think");
    env.after(CANNOT_BEAT_MS, () => {
      if (!env.isCurrent()) return;
      env.setBase("idle");
      env.showCannot(intent.reply, "cannot");
      env.fireCue("oops");
    });
    return;
  }

  const fb = intent.kind === "chat" ? offlineFallbackDesktopIntent(text, env.lang) : null;
  const runUi = (mode: DesktopOpenUiMode, toolId?: DrawableToolId, markHint = Boolean(env.offline)) => {
    if (markHint) markOfflinePromptHint(text);
    env.setBase("idle");
    env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, mode, toolId, att);
  };
  if (intent.kind === "chat" && !surfaceActive && isZeroPeopleContradiction(text)) { runUi("clarify"); return; }
  if (intent.kind === "chat" && !surfaceActive && fb?.kind === "cannot") { env.setBase("idle"); env.showCannot(fb.reply, "cannot"); env.fireCue("oops"); return; }
  // Deterministic fast-path for /boost, /disk, and unmistakable system/disk asks (exact 1:1 or combined multi-tool).
  if (intent.kind === "chat" && !hasUserAtt) {
    const sysHit = routeSystemPrompt(text, env.lang);
    if (sysHit) {
      if (fb?.kind === "multi" || sysHit.toolIds.length >= 2) runUi("multi", undefined, true);
      else runUi("auto", sysHit.toolIds[0], true);
      return;
    }
  }
  // Explicit notebook / meeting-prep / brain-dump asks open the notebook locally first unless combined with another tool.
  if (intent.kind === "chat" && isNotebookIntent(text) && fb?.kind !== "multi") {
    if (env.offline) markOfflinePromptHint(text);
    env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "notebook", undefined, att);
    return;
  }
  // Active OpenUI surface on Desktop: send follow-ups straight to OpenUI with currentCode.
  if (intent.kind === "chat" && surfaceActive) { runUi("auto"); return; }
  // Bypass the 1st LLM router for unambiguous prompts (zero extra /api/live call, no offline hint in live mode).
  if (intent.kind === "chat" && !hasAtt) {
    const starter = STARTER_ROUTES.get(normStarter(text));
    if (starter) { runUi(starter.mode, starter.toolId); return; }
    const explicitTool = fb?.kind === "tool" && (!isMonidToolId(fb.toolId) || routeMonidPrompt(text)?.confidence === "explicit") ? fb.toolId : undefined;
    const isRich = buildOfflineRichProgram(text, env.lang) !== null;
    const isCompare = buildDesktopCompareFallback(text, env.lang) !== null;
    if (isRich || (isCompare && !explicitTool)) { runUi("rich"); return; }
    if (fb?.kind === "multi") { runUi("multi"); return; }
    const compareBlocked = COMPARE_WORD_RE.test(text) && explicitTool !== "kilo";
    if (explicitTool && (env.offline || (!MULTI_BLOCK_RE.test(text) && !compareBlocked))) { runUi("auto", explicitTool); return; }
  }
  if (env.offline) { dispatchOfflineFallback(text, extraContext, hasAtt, att, env, fb); return; }

  // Broad / ambiguous prompt: think SILENTLY (native thought dots only, ZERO speech bubble!),
  // then execute the visual action directly. Speak ONLY if [CANNOT] / truly impossible.
  env.setBase("think");
  env.onRoutingChange?.(text);
  const ac = new AbortController();
  env.setAbort(ac);
  void (async () => {
    const replyPrompt = extraContext ? `${text}\n\n${extraContext}` : text;
    const rawExtra = att || env.activeSurfaceCode ? { currentCode: env.activeSurfaceCode, attachments: att } : undefined;
    let res = await fetchCompanionRawWithStatus(replyPrompt, COMPANION_ACTION_PROMPT, ac.signal, true, rawExtra);
    if (res.text === null && !res.nonRetryable && env.isCurrent() && !ac.signal.aborted) {
      await new Promise<void>((resolve) => {
        const id = globalThis.setTimeout(resolve, 350);
        ac.signal.addEventListener("abort", () => { globalThis.clearTimeout(id); resolve(); }, { once: true });
      });
      if (env.isCurrent() && !ac.signal.aborted) {
        res = await fetchCompanionRawWithStatus(replyPrompt, COMPANION_ACTION_PROMPT, ac.signal, true, rawExtra);
      }
    }
    if (!env.isCurrent() || ac.signal.aborted) {
      if (env.isCurrent()) env.onRoutingChange?.(null);
      return;
    }
    env.setAbort(null);
    env.onRoutingChange?.(null);
    if (res.text === null) {
      const liveErr = res.error && classifyLiveError(res.error) ? res.error : null;
      if (liveErr) {
        env.setBase("idle");
        if (fb?.kind === "cannot") { env.showCannot(fb.reply, "cannot"); env.fireCue("oops"); return; }
        notifyLiveError(liveErr, env.lang, false);
        if (surfaceActive || (!fb && !hasAtt)) { env.fireCue("oops"); return; }
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "auto", fb?.kind === "tool" ? fb.toolId : undefined, att, liveErr);
        return;
      }
      dispatchOfflineFallback(text, extraContext, hasAtt, att, env, fb);
      return;
    }
    const parsed = parseCompanionAction(res.text, text, hasAtt);
    if (parsed.action) {
      env.setBase("idle");
      dispatchCompanionAiAction(parsed.action, text, extraContext, {
        ...env.ops,
        onStyleAction: (a) => handleStyleAction(a, env),
      }, env.lang, att);
      return;
    }
    const cleanText = cleanBubbleReply(parsed.text) || cannotReply(env.lang);
    env.setBase("idle");
    env.showCannot(cleanText, "cannot");
    env.fireCue("oops");
  })();
}

export function pulseFromRef(actorRef: { current: TraitActor | null }): void {
  actorRef.current?.pulse();
}
