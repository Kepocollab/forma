import { useId, useState } from "react";
import { ReceiptEngine } from "./studio/ReceiptEngine";
import type { ContextLang } from "@/context/types";

export interface GenerationBlueprintProps {
  phase: string;
  isStreaming: boolean;
  lang?: ContextLang;
  compact?: boolean;
  prompt?: string;
  hasFirstChunk?: boolean;
  linesReceived?: number;
  onContinueElsewhere?: () => void;
}

/** Multi-line requests may contain pasted text. Never mount it until explicitly opened. */
function RequestDetails({ text, fr }: { text: string; fr: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <div className="fm-request" data-testid="request-details">
    <button type="button" className="forma-press" aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? fr ? "Masquer ma demande" : "Hide my request" : fr ? "Voir ma demande" : "View my request"}
    </button>
    <p hidden={!expanded} id={id} dir="auto" tabIndex={0}>{expanded ? text : null}</p>
  </div>;
}

/** Motion is tied to actual events, not a fictional progress estimate. */
export function GenerationBlueprint({ phase, isStreaming, lang = "en", compact, prompt, hasFirstChunk, linesReceived, onContinueElsewhere }: GenerationBlueprintProps) {
  if (!isStreaming) return null;
  const fr = lang === "fr";
  const received = hasFirstChunk ?? (linesReceived ?? 0) > 0;
  const repairing = /repair|répar/i.test(phase);
  const stage = repairing ? "repairing" : received ? "received" : "waiting";
  const status = repairing ? fr ? "Vérification et correction de l’outil…" : "Checking and repairing the tool…"
    : received ? fr ? "Premiers éléments reçus. Aucun outil prêt pour l’instant." : "First elements received. No tool ready yet."
      : fr ? "En attente des premiers éléments." : "Waiting for the first elements.";
  const text = repairing ? "" : prompt?.trim() ?? "";
  const echo = text.length <= 135 && !/[\r\n]/.test(text) ? text : "";
  return <div data-testid="forma-generation-blueprint" data-stage={stage} className="forma-handoff fs-make" data-compact={compact || undefined}>
    <div className="fs-make-receipt">
      {!compact && <ReceiptEngine stage={stage}/> }
      <span role="status" aria-live="polite" aria-atomic="true" className="forma-handoff-state">
        {status}
      </span>
      {echo ? <p dir="auto" className="forma-handoff-request">{echo}</p>
        : text && <RequestDetails key={text} text={text} fr={fr} />}
      {onContinueElsewhere && <button type="button" className="fs-away forma-press" data-testid="wait-elsewhere" onClick={onContinueElsewhere}>
        {fr ? "Voir mes espaces sans interrompre" : "Open my spaces without stopping"}
      </button>}
    </div>
  </div>;
}
