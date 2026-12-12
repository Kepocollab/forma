import { useLayoutEffect, useRef } from "react";
import type { ContextLang } from "@/context/types";
import { unfoldCreationShell } from "./studio/creationMotion";

export interface GenerationBlueprintProps {
  phase: string;
  isStreaming: boolean;
  lang?: ContextLang;
  compact?: boolean;
  prompt?: string;
  hasFirstChunk?: boolean;
  linesReceived?: number;
}

/** Motion is tied to actual events, not a fictional progress estimate. */
export function GenerationBlueprint({ phase, isStreaming, lang = "en", compact, prompt, hasFirstChunk, linesReceived }: GenerationBlueprintProps) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!isStreaming) return;
    let animation: Animation | undefined;
    const frame = requestAnimationFrame(() => { animation = unfoldCreationShell(panel.current); });
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const clear = () => { if (media.matches) animation?.cancel(); };
    media.addEventListener("change", clear);
    return () => { cancelAnimationFrame(frame); animation?.cancel(); media.removeEventListener("change", clear); };
  }, [isStreaming]);
  if (!isStreaming) return null;
  const fr = lang === "fr";
  const received = hasFirstChunk ?? (linesReceived ?? 0) > 0;
  const repairing = /repair|répar/i.test(phase);
  const stage = repairing ? "repairing" : received ? "received" : "waiting";
  const status = repairing ? fr ? "Vérification et correction de l’outil…" : "Checking and repairing the tool…"
    : received ? fr ? "Les premiers éléments arrivent." : "First elements arriving."
      : fr ? "Demande envoyée" : "Request sent";
  const text = prompt?.trim() ?? "";
  const echo = text.length <= 135 && !/[\r\n]/.test(text) ? text : "";
  return <div data-testid="forma-generation-blueprint" data-stage={stage} className="forma-handoff fs-make" data-compact={compact || undefined}>
    <div ref={panel} aria-hidden="true" className="fs-make-material"><i/><i/><i/></div>
    <div className="fs-make-receipt">
      <span role="status" aria-live="polite" aria-atomic="true" className="forma-handoff-state">
        <span key={stage} className="fs-make-status">{status}</span>
      </span>
      {echo && <p dir="auto" className="forma-handoff-request">{echo}</p>}
    </div>
  </div>;
}
