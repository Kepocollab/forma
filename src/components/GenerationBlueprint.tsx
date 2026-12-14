import { useId, useState } from "react";
import { RgbPixelBackdrop } from "./studio/RgbPixelBackdrop";
import { ReceiptEngine } from "./studio/ReceiptEngine";
import { BlueprintGhost } from "./studio/BlueprintGhost";
import type { ContextLang } from "@/context/types";

export interface GenerationBlueprintProps {
  phase: string;
  isStreaming: boolean;
  exiting?: boolean;
  lang?: ContextLang;
  compact?: boolean;
  prompt?: string;
  partialCode?: string;
  hasFirstChunk?: boolean;
  linesReceived?: number;
  onContinueElsewhere?: () => void;
}

/** Multi-line requests may contain pasted text. Never mount it until explicitly opened. */
function RequestDetails({ text, fr }: { text: string; fr: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div className="fm-request" data-testid="request-details">
      <button
        type="button"
        className="forma-press"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (fr ? "Masquer ma demande" : "Hide my request") : (fr ? "Voir ma demande" : "View my request")}
      </button>
      <p hidden={!expanded} id={id} dir="auto" tabIndex={0}>
        {expanded ? text : null}
      </p>
    </div>
  );
}

/** Motion is tied to actual events, not a fictional progress estimate. */
export function GenerationBlueprint({
  phase,
  isStreaming,
  exiting = false,
  lang = "en",
  compact,
  prompt,
  partialCode,
  hasFirstChunk,
  linesReceived,
  onContinueElsewhere,
}: GenerationBlueprintProps) {
  if (!isStreaming && !exiting) return null;
  const fr = lang === "fr";
  const received = hasFirstChunk ?? (linesReceived ?? 0) > 0;
  const repairing = /repair|répar/i.test(phase);
  const stage = repairing ? "repairing" : received ? "received" : "waiting";
  const status = repairing
    ? (fr ? "Vérification et correction de l’outil…" : "Checking and repairing the tool…")
    : received
      ? (fr ? "Premiers éléments reçus. Assemblage de l’outil…" : "First elements received. Assembling tool…")
      : (fr ? "En attente des premiers éléments…" : "Waiting for first elements…");
  const text = repairing ? "" : prompt?.trim() ?? "";
  const echo = text.length <= 135 && !/[\r\n]/.test(text) ? text : "";

  return (
    <div
      data-testid={exiting ? undefined : "forma-generation-blueprint"}
      data-stage={stage}
      data-exiting={exiting ? "true" : undefined}
      aria-hidden={exiting || undefined}
      className={`forma-handoff fs-make relative${exiting ? " pointer-events-none opacity-0 transition-opacity duration-150 ease-[var(--ease-morph)] motion-reduce:transition-none" : ""}`}
      style={exiting ? { position: "absolute", inset: "0 0 auto 0", zIndex: 2, minBlockSize: "min(200px, 30dvh)" } : undefined}
      data-compact={compact || undefined}
    >
      <RgbPixelBackdrop active={isStreaming && !exiting} />
      {!exiting && (
        <div className="fs-make-receipt relative z-[1]">
          {!compact && <ReceiptEngine stage={stage} />}
          <span role="status" aria-live="polite" aria-atomic="true" className="forma-handoff-state">
            {status}
          </span>
          {echo ? (
            <p dir="auto" className="forma-handoff-request">{echo}</p>
          ) : (
            text && <RequestDetails key={text} text={text} fr={fr} />
          )}
          {onContinueElsewhere && (
            <button
              type="button"
              className="fs-away forma-press forma-focus-glow"
              data-testid="wait-elsewhere"
              onClick={onContinueElsewhere}
            >
              {fr ? "Parcourir mes espaces pendant la construction" : "Browse spaces while building"}
            </button>
          )}
          <BlueprintGhost prompt={text} partialCode={partialCode} />
        </div>
      )}
    </div>
  );
}
