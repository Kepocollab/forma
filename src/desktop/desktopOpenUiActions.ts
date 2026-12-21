/* OpenUI action dispatcher wiring (@CopySummary, @OpenUrl, @PatchSurface, @ToAssistant) for DesktopOpenUiOverlay. */
import { useCallback, useEffect, useRef } from "react";
import { openExternalUrl } from "@/engine/externalUrl";
import { streamLivePatch } from "@/engine/liveClient";
import { hasRenderableSurface } from "@/engine/transport";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { applyStateOverridesToCode, dispatchAction, type FormaActionEvent } from "@/hooks/sessionHelpers";
import { emitOutilToast } from "@/openui/components/outils/cadre/outilKit";
import { buildToolStrictPrompt } from "@/openui/toolStrictPrompts";
import { buildCanvasStrictPrompt, CANVAS_COMPACT_SIGNATURES } from "./lasso/lassoPrompt";
import { preloadSavedCreationChunks } from "./creationsBridge";
import type { DesktopOpenUiMode } from "./companionAction";
import { purgeSerializedMatrixState } from "./desktopFollowUpState";
import { DESKTOP_MULTI_ADDENDUM, DESKTOP_RICH_ADDENDUM, FOLLOW_UP_SURFACE_ADDENDUM, STRICT_NOTEBOOK_ONLY, notifyLiveError, type OverlayReplayReq } from "./desktopOpenUiHelpers";
import { hasFallbackCard, hasProgramComponent } from "./desktopOverlayPlacement";

const STRICT_CLARIFY_ONLY =
  'STRICT: Output ONLY valid OpenUI Lang 1.0 (NO markdown fences, NO prose). Emit EXACTLY these 2 statements:\nroot = Surface([clarify])\nclarify = OutilClarify(question, [choice1, choice2, choice3, choice4], lang)\nOffer 3 to 4 concrete, distinct, directly actionable choices covering the user\'s multi-domain request (e.g. for "Organise ma semaine": tâches & planning, repas de la semaine, budget de la semaine, agenda). Keep each choice short (<= 34 chars) and match the user\'s language ("fr" or "en"). NEVER pick a single random tool.';

const CLARIFY_PICK_ADDENDUM =
  "The user clicked a specific option from OutilClarify: emit the concrete interactive OpenUI tool or visualization directly. NEVER emit OutilClarify again.";

const MAX_CONTEXT_CHARS = 2000;
const CANVAS_PRIMITIVE_RE = /\b(?:TranslateCard|GlossCard|InkScene|InkPath|InkCallout|ScatterPlot|ScatterPoint|StepFlow|FlowNode|AnnotatedExcerpt|TextSpan|AxisCompare|AxisRow|LiveFormula|FormulaVar)\s*\(/;
let replaySeq = 0;

function nextReplayId(): number {
  replaySeq = (replaySeq + 1) % 1000;
  return Date.now() * 1000 + replaySeq;
}

function serializeActionContext(context: unknown): string {
  if (context === undefined) return "";
  if (typeof context === "string") return context.trim();
  try {
    return JSON.stringify(context) ?? "";
  } catch {
    return "";
  }
}

/** True when the rendered OpenUI code represents a live interactive surface (not an error, plugin, or clarify card). */
export function isActiveOverlaySurface(code: string): boolean {
  return hasRenderableSurface(code) && !hasFallbackCard(code)
    && !hasProgramComponent(code, "OutilPluginPrompt")
    && !hasProgramComponent(code, "OutilClarify");
}

/** Captures the active OpenUI surface with live `$state` values baked into declarations for follow-up calls. */
export function snapshotActiveSurface(code: string, state: Record<string, unknown>): string {
  return isActiveOverlaySurface(code) ? applyStateOverridesToCode(code, state) : "";
}

/** Builds the live OpenUI system addendum, appending in-place continuity guidance when an active surface is open. */
export function buildOverlaySystemAddendum(
  targetToolId: DrawableToolId | undefined,
  notebookOnlyOrMode: boolean | DesktopOpenUiMode,
  sendCurrentCode: boolean,
  lang: "fr" | "en",
  fromClarify = false,
): string {
  const isClarify = !targetToolId && notebookOnlyOrMode === "clarify";
  const isCanvas = !targetToolId && notebookOnlyOrMode === "canvas";
  const isMulti = !targetToolId && notebookOnlyOrMode === "multi";
  const notebookOnly = !targetToolId && (notebookOnlyOrMode === true || notebookOnlyOrMode === "notebook");
  const base = targetToolId
    ? buildToolStrictPrompt(targetToolId, lang)
    : isCanvas
      ? buildCanvasStrictPrompt(lang)
      : isClarify
        ? `${STRICT_CLARIFY_ONLY}\nUse ${JSON.stringify(lang)} for the final lang argument.`
        : notebookOnly
          ? `${STRICT_NOTEBOOK_ONLY}\nUse ${JSON.stringify(lang)} for the final lang argument.`
          : isMulti
            ? DESKTOP_MULTI_ADDENDUM
            : DESKTOP_RICH_ADDENDUM;
  const withFollowUp = sendCurrentCode && !targetToolId && !isClarify ? `${base}\n${FOLLOW_UP_SURFACE_ADDENDUM}` : base;
  return fromClarify ? `${withFollowUp}\n${CLARIFY_PICK_ADDENDUM}` : withFollowUp;
}

export function formatActionFollowUpPrompt(prompt: string, context: unknown): string {
  const serialized = serializeActionContext(context);
  if (!serialized) return prompt;
  const clipped = serialized.length > MAX_CONTEXT_CHARS ? `${serialized.slice(0, MAX_CONTEXT_CHARS)}…` : serialized;
  return `${prompt}\n\nContext:\n${clipped}`;
}

export interface DesktopActionDispatcherDeps {
  readonly getTaskId: () => number | null;
  readonly getLang: () => "fr" | "en";
  readonly getOffline?: () => boolean;
  readonly codeRef: { current: string };
  readonly stateRef: { current: Record<string, unknown> };
  readonly patchAbortRef: { current: AbortController | null };
  readonly applyProgram: (nextCode: string, preserveState: boolean, nextState?: Record<string, unknown>) => void;
  readonly setReplay: (next: OverlayReplayReq) => void;
  readonly onStatus?: (phase: "think" | "work" | "done" | "error") => void;
}

export interface DesktopActionController {
  readonly handleAction: (event: FormaActionEvent) => void;
  readonly cancelPatch: () => void;
}

/** Creates a framework-agnostic desktop action dispatcher backed by shared `dispatchAction`. */
export function createDesktopActionDispatcher(deps: DesktopActionDispatcherDeps): DesktopActionController {
  const cancelPatch = (): void => {
    deps.patchAbortRef.current?.abort();
    deps.patchAbortRef.current = null;
  };

  const handleAction = (event: FormaActionEvent): void => {
    const lang = deps.getLang();
    dispatchAction(event, {
      lang,
      notify: (msg) => emitOutilToast(msg),
      openUrl: (url) => {
        void openExternalUrl(url);
      },
      patchSurface: ({ patchId, label, instruction }) => {
        if (!hasRenderableSurface(deps.codeRef.current)) return;
        if (deps.getOffline?.()) {
          emitOutilToast(lang === "fr" ? "Mode local actif." : "Running on this device.");
          return;
        }
        cancelPatch();
        const ac = new AbortController();
        deps.patchAbortRef.current = ac;
        const currentCode = applyStateOverridesToCode(deps.codeRef.current, deps.stateRef.current);
        const liveState = purgeSerializedMatrixState(currentCode, deps.stateRef.current).state;
        const usesCanvas = CANVAS_PRIMITIVE_RE.test(currentCode);
        deps.onStatus?.("work");
        void streamLivePatch({
          patchId, label, instruction, currentCode, liveState,
          ...(usesCanvas ? { systemAddendum: CANVAS_COMPACT_SIGNATURES } : {}),
          signal: ac.signal,
        })
          .then((res) => {
            if (ac.signal.aborted) return;
            if (deps.patchAbortRef.current === ac) deps.patchAbortRef.current = null;
            preloadSavedCreationChunks(res.mergedCode);
            const cleaned = purgeSerializedMatrixState(res.mergedCode, deps.stateRef.current);
            if (cleaned.purged) {
              deps.stateRef.current = cleaned.state;
              deps.applyProgram(res.mergedCode, true, cleaned.state);
            } else {
              deps.applyProgram(res.mergedCode, true);
            }
            if (label) emitOutilToast(label);
          })
          .catch((err: unknown) => {
            if (ac.signal.aborted) return;
            if (deps.patchAbortRef.current === ac) deps.patchAbortRef.current = null;
            deps.onStatus?.("error");
            if (!notifyLiveError(err, lang, false)) {
              emitOutilToast(lang === "fr" ? "Mise à jour impossible pour le moment." : "Unable to update surface right now.");
            }
          });
      },
      continueConversation: ({ prompt, context }) => {
        const taskId = deps.getTaskId();
        if (taskId === null) return;
        cancelPatch();
        const baseCode = hasRenderableSurface(deps.codeRef.current)
          ? applyStateOverridesToCode(deps.codeRef.current, deps.stateRef.current)
          : undefined;
        deps.setReplay({
          id: nextReplayId(),
          taskId,
          prompt: formatActionFollowUpPrompt(prompt, context),
          mode: "auto",
          targetToolId: undefined,
          baseCode,
        });
      },
    });
  };

  return { handleAction, cancelPatch };
}

export interface UseDesktopOpenUiActionsOpts {
  readonly taskId: number | null;
  readonly lang: "fr" | "en";
  readonly offline?: boolean;
  readonly codeRef: { current: string };
  readonly stateRef: { current: Record<string, unknown> };
  readonly applyProgram: (nextCode: string, preserveState: boolean, nextState?: Record<string, unknown>) => void;
  readonly setReplay: (next: OverlayReplayReq) => void;
  readonly onStatus?: (phase: "think" | "work" | "done" | "error") => void;
}

/** React hook binding OpenUI Renderer `onAction` events to DesktopOpenUiOverlay state and patch lifecycle. */
export function useDesktopOpenUiActions(opts: UseDesktopOpenUiActionsOpts): DesktopActionController {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const patchAbortRef = useRef<AbortController | null>(null);

  const controllerRef = useRef<DesktopActionController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createDesktopActionDispatcher({
      getTaskId: () => optsRef.current.taskId,
      getLang: () => optsRef.current.lang,
      getOffline: () => Boolean(optsRef.current.offline),
      codeRef: opts.codeRef,
      stateRef: opts.stateRef,
      patchAbortRef,
      applyProgram: (nextCode, preserveState, nextState) => optsRef.current.applyProgram(nextCode, preserveState, nextState),
      setReplay: (next) => optsRef.current.setReplay(next),
      onStatus: (phase) => optsRef.current.onStatus?.(phase),
    });
  }

  const cancelPatch = useCallback(() => {
    controllerRef.current?.cancelPatch();
  }, []);

  const handleAction = useCallback((event: FormaActionEvent) => {
    controllerRef.current?.handleAction(event);
  }, []);

  useEffect(() => () => { patchAbortRef.current?.abort(); patchAbortRef.current = null; }, [opts.taskId]);

  return { handleAction, cancelPatch };
}
