/**
 * Live TRAIT Canvas OpenUI renderer embedded cleanly inside Link's answer card (`RepereCard`).
 * Renders real `@openuidev/react-lang` `<Renderer />` with smooth GPU arrival, `@CopySummary`
 * handling, and 1-click pop-out onto the desktop overlay.
 */
import { Renderer } from "@openuidev/react-lang";
import { Maximize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, type JSX } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { lassoLibrary } from "@/desktop/lasso/lassoSessionHelpers";
import { openExternalUrl } from "@/engine/externalUrl";
import { applyStateOverridesToCode, dispatchAction, type FormaActionEvent } from "@/hooks/sessionHelpers";
import { detectCurrency, emitOutilToast } from "@/openui/components/outils/cadre/outilKit";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { LINK_DRAW_EVENT, type LinkDrawDetail } from "./useReperes";

const EMPTY_INITIAL_STATE: Record<string, unknown> = {};

export interface LinkCanvasSlotProps {
  readonly code: string;
  readonly lang: "fr" | "en";
  readonly streaming: boolean;
  readonly title: string;
  readonly onExpand?: () => void;
}

/** Renders an inline animated TRAIT Canvas OpenUI surface inside a linked window's RepereCard. */
export function LinkCanvasSlot({ code, lang, streaming, title, onExpand }: LinkCanvasSlotProps): JSX.Element | null {
  const fr = lang === "fr";
  const liveStateRef = useRef<Record<string, unknown>>({});
  const wasStreamingRef = useRef(streaming);

  useEffect(() => {
    if (streaming && !wasStreamingRef.current) liveStateRef.current = {};
    wasStreamingRef.current = streaming;
  }, [streaming]);

  const handleStateUpdate = useCallback((next: Record<string, unknown>) => {
    liveStateRef.current = next;
  }, []);

  const currency = detectCurrency(code, lang);
  const barOpen = !streaming;
  const barPresent = usePanelPresence(barOpen, 220);

  const host = useMemo<FormaHost>(() => ({
    workspaceId: "link-canvas",
    lang,
    currency,
    prompt: title,
    readOnly: false,
    run: streaming ? { status: "running" } : null,
    progress: null,
    stop: () => undefined,
    regenerate: () => undefined,
  }), [lang, currency, title, streaming]);

  const onAction = useCallback((event: FormaActionEvent) => {
    dispatchAction(event, {
      lang,
      notify: (msg) => emitOutilToast(msg),
      openUrl: (url) => { void openExternalUrl(url); },
      patchSurface: ({ label, instruction }) => {
        const brief = (instruction ?? label ?? "").trim();
        if (!brief) return;
        window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, {
          detail: { brief, context: title, mode: "canvas" },
        }));
      },
      continueConversation: ({ prompt }) => {
        const brief = prompt.trim();
        if (!brief) return;
        window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, {
          detail: { brief, context: title, mode: "canvas" },
        }));
      },
    });
  }, [lang, title]);

  const popOutToDesktop = useCallback(() => {
    const baked = applyStateOverridesToCode(code, liveStateRef.current);
    window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, {
      detail: { brief: title, context: "", mode: "canvas", prebuiltCode: baked },
    }));
    onExpand?.();
  }, [title, code, onExpand]);

  if (!code.trim()) return null;

  return (
    <div
      className="rp-canvas-slot"
      data-testid="link-canvas-slot"
      data-hide-canvas-title="true"
      data-hide-surface-header="true"
      data-streaming={streaming ? "true" : undefined}
    >
      <FormaHostContext.Provider value={host}>
        <Renderer
          library={lassoLibrary}
          response={code}
          isStreaming={streaming}
          initialState={EMPTY_INITIAL_STATE}
          publishObservability={false}
          onAction={onAction}
          onStateUpdate={handleStateUpdate}
        />
      </FormaHostContext.Provider>
      <div className="rp-canvas-bar-wrap" data-open={barOpen ? "true" : "false"} aria-hidden={!barOpen || undefined} inert={!barOpen || undefined}>
        <div className="rp-canvas-bar-inner">
          {barPresent ? (
            <div className="rp-canvas-bar">
              <button
                type="button"
                data-testid="link-canvas-expand"
                onClick={popOutToDesktop}
                className="tc-pill-btn forma-press"
                aria-label={fr ? "Ouvrir en grand sur le bureau" : "Expand on desktop"}
              >
                <Maximize2 size={11} strokeWidth={2.1} aria-hidden="true" />
                <span>{fr ? "Ouvrir en grand" : "Expand"}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
