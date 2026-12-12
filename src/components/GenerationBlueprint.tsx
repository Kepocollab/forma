import type { ContextLang } from "@/context/types";

export interface GenerationBlueprintProps {
  phase: string;
  isStreaming: boolean;
  lang?: ContextLang;
  compact?: boolean;
  prompt?: string;
  hasFirstChunk?: boolean;
  linesReceived?: number;
}

/** A change of stage needs a real stream event, not elapsed time. The first
 * valid interactive block replaces this handoff in SurfaceStage. */
export function GenerationBlueprint({
  phase, isStreaming, lang = "en", compact, prompt, hasFirstChunk, linesReceived,
}: GenerationBlueprintProps) {
  if (!isStreaming) return null;
  const fr = lang === "fr";
  const received = hasFirstChunk ?? (linesReceived ?? 0) > 0;
  const repairing = /repair|répar/i.test(phase);
  const stage = repairing ? "repairing" : received ? "received" : "waiting";
  const status = repairing ? (fr ? "Vérification et correction de l’outil…" : "Checking and repairing the tool…")
    : received ? (fr ? "Premiers éléments reçus" : "First elements received")
      : fr ? "En attente des premiers éléments…" : "Waiting for the first elements…";
  // A file-backed request can include multiple excerpts. Never replay a
  // serialized payload or a long private passage as a workspace heading.
  const text = prompt?.trim() ?? "";
  const echo = text.length <= 140 && !/[\r\n]/.test(text) ? text.replace(/\s+/g, " ") : "";
  return (
    <div data-testid="forma-generation-blueprint" data-stage={stage} className="forma-handoff"
      data-compact={compact || undefined}>
      <div aria-hidden="true" className="forma-blueprint-grid" />
      {echo && <p dir="auto" className="forma-handoff-request">{echo}</p>}
      <span role="status" aria-live="polite" aria-atomic="true" className="forma-handoff-state">
        <span key={stage} className="forma-text-sheen-once">{status}</span>
      </span>
    </div>
  );
}
