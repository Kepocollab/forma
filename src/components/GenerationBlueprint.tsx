import { useEffect, useState, type CSSProperties } from "react";

export interface GenerationBlueprintProps {
  phase: string;
  isStreaming: boolean;
  compact?: boolean;
  /** User prompt echoed quietly while the first OpenUI chunk is in flight. */
  prompt?: string;
  /** False until the first streamed OpenUI statement lands. */
  hasFirstChunk?: boolean;
  /** Real streamed statement/line count shown once the first chunk lands. */
  linesReceived?: number;
}

export interface StreamingStatusPillProps {
  phase: string;
  isStreaming: boolean;
}

function slotIndex(index: number): CSSProperties {
  return { "--slot-index": `${index}` } as CSSProperties;
}

/** Calm pre-chunk micro-steps: factual intent handoff, never a progress bar. */
const PRE_CHUNK_STEPS = ["Understanding inputs…", "Structuring controls…", "Streaming OpenUI…"] as const;

/** Short single-line echo of the user's prompt (72 chars max, whitespace collapsed). */
function shortEcho(prompt: string): string {
  const clean = prompt.trim().replace(/\s+/g, " ");
  return clean.length > 72 ? `${clean.slice(0, 72).trimEnd()}…` : clean;
}

/**
 * Quiet factual progress pill shown over a streaming surface. Renders only
 * while streaming, so it disappears cleanly the instant the stream ends and
 * the rendered blocks lock in place.
 */
export function StreamingStatusPill({ phase, isStreaming }: StreamingStatusPillProps) {
  if (!isStreaming) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="forma-streaming-status-pill"
      className="forma-glass-popover pointer-events-none inline-flex items-center gap-2 rounded-full border border-[var(--line)] px-3 py-1.5"
    >
      <span aria-hidden="true" className="forma-ember h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--signal)]" />
      <span className="forma-text-sheen whitespace-nowrap text-[12px] font-medium leading-4">
        {phase || "Assembling live controls…"}
      </span>
    </span>
  );
}

const METRIC_WELLS = [0, 1, 2] as const;
const CONTROL_LABELS = ["w-2/5", "w-1/3", "w-1/2"] as const;
const CONTROL_FILLS = ["w-2/3", "w-1/2", "w-3/4"] as const;

/**
 * Living Generation Choreography: a factual intent handoff status bar over a
 * subtle blueprint dot-grid canvas, then three structural slots that emerge
 * in a calm domino stagger (0ms / 45ms / 90ms) instead of pulsing together.
 * Real OpenUI blocks crystallize into this exact shell once code arrives.
 */
export function GenerationBlueprint({ phase, isStreaming, compact = false, prompt, hasFirstChunk, linesReceived }: GenerationBlueprintProps) {
  const echo = prompt ? shortEcho(prompt) : "";
  // Pre-first-chunk steps run until the first streamed statement lands — never gated on phase text.
  const firstChunk = hasFirstChunk ?? (linesReceived ?? 0) > 0;
  const preChunk = isStreaming && !firstChunk;
  const [step, setStep] = useState(0);
  useEffect(() => { setStep(0); }, [echo]);
  useEffect(() => {
    if (!preChunk) return;
    const timer = window.setInterval(() => setStep((prev) => Math.min(prev + 1, PRE_CHUNK_STEPS.length - 1)), 1200);
    return () => window.clearInterval(timer);
  }, [preChunk, echo]);
  const statusText = preChunk ? (PRE_CHUNK_STEPS[step] ?? "Understanding inputs…") : isStreaming && linesReceived !== undefined ? `${phase || "Streaming OpenUI…"} · ${linesReceived} statement${linesReceived === 1 ? "" : "s"}` : phase || "Parsing inputs…";
  return (
    <div
      data-testid="forma-generation-blueprint"
      role="status"
      aria-label={statusText}
      className={`relative overflow-hidden rounded-[20px] ${compact ? "min-h-[300px]" : "min-h-[420px]"}`}
    >
      <div aria-hidden="true" className="forma-blueprint-grid pointer-events-none absolute inset-0" />
      <div className={`relative flex flex-col ${compact ? "gap-3 p-4" : "gap-3.5 p-4 sm:p-5"}`}>
        <div className="flex items-center gap-2.5 px-0.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              isStreaming ? "forma-ember bg-[var(--signal)]" : "bg-[var(--fg-muted)]"
            }`}
          />
          <span
            className={`text-[13px] font-medium leading-4 ${
              isStreaming ? "forma-text-sheen" : "text-[var(--fg-muted)]"
            }`}
          >
            {statusText}
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-[var(--line)]" />
        </div>
        {echo ? (
          <p className="truncate px-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">“{echo}”</p>
        ) : null}

        <div
          className="forma-domino-slot flex items-center gap-3 rounded-[14px] bg-[var(--surface-alt)] px-3.5 py-3"
          style={slotIndex(0)}
        >
          <div aria-hidden="true" className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="h-3 w-44 max-w-full rounded-full bg-[var(--surface-hover)]" />
            <span className="h-2.5 w-24 rounded-full bg-[var(--line-strong)] opacity-60" />
          </div>
          <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-2.5 py-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--fg-muted)]" />
            <span className="h-2 w-10 rounded-full bg-[var(--surface-hover)]" />
          </span>
        </div>

        <div className="forma-domino-slot grid grid-cols-3 gap-3" style={slotIndex(1)}>
          {METRIC_WELLS.map((index) => (
            <div key={index} aria-hidden="true" className="flex flex-col gap-2 rounded-[12px] bg-[var(--surface-alt)] p-3.5">
              <span className="h-2.5 w-1/2 rounded-full bg-[var(--line-strong)] opacity-50" />
              <span className="h-4 w-3/4 rounded-[6px] bg-[var(--surface-hover)]" />
              <span className="h-2.5 w-1/3 rounded-full bg-[var(--surface-hover)] opacity-70" />
            </div>
          ))}
        </div>

        <div className="forma-domino-slot grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" style={slotIndex(2)}>
          <div aria-hidden="true" className="flex flex-col justify-center gap-4 rounded-[14px] bg-[var(--surface-alt)] p-3.5">
            {CONTROL_LABELS.map((labelWidth, index) => (
              <div key={index} className="flex flex-col gap-1.5">
                <span className={`h-2.5 ${labelWidth} rounded-full bg-[var(--line-strong)] opacity-50`} />
                <span className="relative h-1.5 rounded-full bg-[var(--surface-hover)]">
                  <span className={`absolute inset-y-0 left-0 ${CONTROL_FILLS[index]} rounded-full bg-[var(--fg-muted)]`} />
                </span>
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="rounded-[14px] bg-[var(--surface-alt)] p-3.5">
            <svg viewBox="0 0 320 140" fill="none" className={`w-full ${compact ? "h-24" : "h-32 sm:h-36"}`}>
              <path d="M28 20 H308" stroke="var(--line)" strokeWidth="1" />
              <path d="M28 58 H308" stroke="var(--line)" strokeWidth="1" />
              <path d="M28 96 H308" stroke="var(--line)" strokeWidth="1" />
              <path d="M28 12 V128 H308" stroke="var(--line-strong)" strokeWidth="1" />
              <path d="M28 112 C90 98 150 78 308 36" stroke="var(--fg-muted)" strokeOpacity="0.6" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M28 122 C100 104 190 86 308 54" stroke="var(--fg)" strokeWidth="2" strokeLinecap="round" />
              <circle cx="176" cy="86" r="3.5" fill="var(--fg)" />
            </svg>
            <div className="mt-1 flex items-center gap-3 px-1">
              <span className="h-2.5 w-16 rounded-full bg-[var(--line-strong)] opacity-50" />
              <span className="h-2.5 w-10 rounded-full bg-[var(--surface-hover)]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
