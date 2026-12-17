import { Check, RotateCcw } from "lucide-react";

export interface TabRun {
  phase: "streaming" | "done" | "error" | "interrupted";
  done?: number;
  total?: number;
  errorType?: string | null;
  lang: "fr" | "en";
}

const COPY = {
  fr: { making: "En cours", retry: "Réessayer", ready: "Prêt", failed: "Échec", interrupted: "Interrompu" },
  en: { making: "Working", retry: "Retry", ready: "Ready", failed: "Failed", interrupted: "Interrupted" },
};

/**
 * Quiet, monochrome run state inside a workspace tab: a neutral `1/3` when the step
 * count is known, else a short phase label; a check when ready; Retry after a failure.
 * No fake percentage, no sound, no focus steal and no automatic jump.
 */
export function TabRunIndicator({ run }: { run: TabRun }) {
  const copy = COPY[run.lang];
  if (run.phase === "streaming") {
    const known = run.total !== undefined && run.total > 0 && (run.done ?? 0) > 0;
    return (
      <span className="forma-tab-run shrink-0 text-[12px] font-medium tabular-nums text-[var(--fg)]" aria-live="polite">
        {known ? `${Math.min(run.done ?? 0, run.total ?? 0)}/${run.total}` : copy.making}
        <span className="sr-only">{known ? ` ${copy.making}` : ""}</span>
      </span>
    );
  }
  if (run.phase === "done") {
    return (
      <span className="forma-tab-run inline-flex shrink-0 text-[var(--fg-muted)]">
        <Check size={13} strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">{copy.ready}</span>
      </span>
    );
  }
  return (
    <span className="forma-tab-run inline-flex shrink-0 items-center text-[12px] font-medium text-[var(--fg-muted)]">
      <span className="sr-only">{run.phase === "error" ? copy.failed : copy.interrupted}</span>
    </span>
  );
}

/** Sibling retry button rendered outside <button role="tab"> to avoid nested interactive controls. */
export function TabRunRetryButton({ run, onRetry }: { run: TabRun; onRetry: () => void }) {
  if (run.phase !== "error" && run.phase !== "interrupted") return null;
  const copy = COPY[run.lang];
  return (
    <button
      type="button"
      aria-label={copy.retry}
      title={copy.retry}
      onClick={(event) => { event.stopPropagation(); onRetry(); }}
      className="forma-press relative z-10 inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-1.5 text-[12px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring-edge)] focus-visible:outline-offset-[-2px]"
    >
      <RotateCcw size={11} strokeWidth={1.75} aria-hidden="true" />{copy.retry}
    </button>
  );
}
