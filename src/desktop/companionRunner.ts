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
import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart } from "@/engine/types";
import type { CompanionSpeechTone } from "./CompanionReplyBubble";
import { runDesktopAccessoryAction } from "./companionAccessory";
import { COMPANION_ACTION_PROMPT, dispatchCompanionAiAction, parseCompanionAction, type DesktopOpenUiMode } from "./companionAction";
import { cannotReply, classifyDesktopPrompt, cleanBubbleReply, fallbackCompanionReply, fetchCompanionRaw, offlineFallbackDesktopIntent } from "./companionSpeech";
import { isNotebookIntent } from "@/engine/notebookIntent";
import { markOfflinePromptHint } from "./desktopOverlayPlacement";

const THINK_MS = 40, WORK_MS = 120, CANNOT_BEAT_MS = 60;

export interface CompanionRunOps {
  onOpenChromeSearch: (query: string) => void;
  onOpenExplorer: () => void;
  onRunOpenUiPrompt?: (prompt: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[]) => void;
}

export interface CompanionRunnerEnv {
  lang: "fr" | "en";
  hasActiveSurface?: boolean;
  activeSurfaceCode?: string;
  attachments?: readonly LiveAttachmentPart[];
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
  env.setBase("think");
  const ac = new AbortController();
  env.setAbort(ac);
  void (async () => {
    const raw = await fetchCompanionRaw(`Costume / style to draw on Trait: ${subject}`, CUSTOM_STYLE_SYSTEM_PROMPT, ac.signal, false);
    if (!env.isCurrent() || ac.signal.aborted) return;
    env.setAbort(null);
    const defs = raw ? parseCustomAccessoryJson(raw, subject) : [];
    const action: AccessoryAction = defs.length > 0
      ? { kind: "custom", defs, clearOthers: true, label: subject }
      : pickFallbackLook();
    runDesktopAccessoryAction({ action, after: env.after, isCurrent: env.isCurrent, setBase: env.setBase, fireCue: env.fireCue });
  })();
}

function handleStyleAction(action: AccessoryAction, env: CompanionRunnerEnv): void {
  if (action.kind === "custom_style") {
    runCustomStyleLive(action.subject, env);
    return;
  }
  runDesktopAccessoryAction({ action, after: env.after, isCurrent: env.isCurrent, setBase: env.setBase, fireCue: env.fireCue });
}

export function executeDesktopPrompt(text: string, extraContext: string, env: CompanionRunnerEnv): void {
  const intent = classifyDesktopPrompt(text, env.lang);

  const att = env.attachments?.length ? env.attachments : undefined;
  const hasAtt = Boolean(extraContext.trim() || att);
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

  // Explicit notebook / meeting-prep / brain-dump asks open the notebook locally first:
  // unless another tool is also requested in the same sentence ("carnet et minuteur").
  if (intent.kind === "chat" && isNotebookIntent(text) && offlineFallbackDesktopIntent(text, env.lang)?.kind !== "multi") {
    env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "notebook", undefined, att);
    return;
  }
  // Active OpenUI surface on Desktop: send follow-ups straight to the live OpenUI model
  // with currentCode + full componentGroups, bypassing the single-tag action router.
  if (intent.kind === "chat" && (env.hasActiveSurface || Boolean(env.activeSurfaceCode?.trim()))) {
    env.setBase("idle");
    env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "auto", undefined, att);
    return;
  }

  // Broad / ambiguous prompt: think SILENTLY (native thought dots only, ZERO speech bubble!),
  // then execute the visual action directly. Speak ONLY if [CANNOT] / truly impossible.
  env.setBase("think");
  env.onRoutingChange?.(text);
  const ac = new AbortController();
  env.setAbort(ac);
  void (async () => {
    const replyPrompt = extraContext ? `${text}\n\n${extraContext}` : text;
    const rawExtra = att || env.activeSurfaceCode ? { currentCode: env.activeSurfaceCode, attachments: att } : undefined;
    let raw = await fetchCompanionRaw(replyPrompt, COMPANION_ACTION_PROMPT, ac.signal, true, rawExtra);
    if (raw === null && env.isCurrent() && !ac.signal.aborted) {
      await new Promise<void>((resolve) => {
        const id = globalThis.setTimeout(resolve, 350);
        ac.signal.addEventListener("abort", () => { globalThis.clearTimeout(id); resolve(); }, { once: true });
      });
      if (env.isCurrent() && !ac.signal.aborted) {
        raw = await fetchCompanionRaw(replyPrompt, COMPANION_ACTION_PROMPT, ac.signal, true, rawExtra);
      }
    }
    if (!env.isCurrent() || ac.signal.aborted) {
      if (env.isCurrent()) env.onRoutingChange?.(null);
      return;
    }
    env.setAbort(null);
    env.onRoutingChange?.(null);
    if (raw === null) {
      const fb = offlineFallbackDesktopIntent(text, env.lang)
        ?? (hasAtt
          ? (/\b(?:compar|visualis|tableau|chart|graph|budget|plan|resume|analy[sz]|dashboard|schema|table|matrix|matrice)\b/i.test(text)
            ? { kind: "draw" as const }
            : { kind: "notebook" as const })
          : null);
      if (fb?.kind === "tool") {
        markOfflinePromptHint(text);
        env.setBase("idle");
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "auto", fb.toolId, att);
        return;
      }
      if (fb?.kind === "multi") {
        markOfflinePromptHint(text);
        env.setBase("idle");
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "multi", undefined, att);
        return;
      }
      if (fb?.kind === "clarify") {
        markOfflinePromptHint(text);
        env.setBase("idle");
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "clarify", undefined, att);
        return;
      }
      if (fb?.kind === "notebook") {
        markOfflinePromptHint(text);
        env.setBase("idle");
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "notebook", undefined, att);
        return;
      }
      if (fb?.kind === "draw") {
        markOfflinePromptHint(text);
        env.setBase("idle");
        env.ops.onRunOpenUiPrompt?.(text, extraContext || undefined, "rich", undefined, att);
        return;
      }
      if (fb?.kind === "cannot") {
        env.setBase("idle");
        env.showCannot(fb.reply, "cannot");
        env.fireCue("oops");
        return;
      }
      env.setBase("idle");
      env.showCannot(fallbackCompanionReply(env.lang), "reply");
      return;
    }
    const parsed = parseCompanionAction(raw, text, hasAtt);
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
