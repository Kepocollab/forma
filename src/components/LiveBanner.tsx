import type { LiveErrorInfo, LiveStatus, StreamMode } from "@/engine/types";

const LIVE_SETUP_HINT =
  "Live mode needs THESYS_API_KEY in .env (or npx @openuidev/cli@latest generate-api-key).";

export interface LiveBannerProps {
  mode: StreamMode;
  liveStatus: LiveStatus;
  liveError: LiveErrorInfo | null;
  onDismissError?: () => void;
  onSwitchToInstant: () => void;
}

export function LiveBanner({
  mode,
  liveStatus,
  liveError,
  onDismissError,
  onSwitchToInstant,
}: LiveBannerProps) {
  if (mode !== "live") return null;
  if (!liveError && liveStatus.available) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="forma-reveal mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span
          aria-hidden="true"
          className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
            liveError ? "bg-[var(--warning)]" : "bg-[var(--signal)]"
          }`}
        />
        <p className="min-w-0 text-[12.5px] leading-[1.45] text-[var(--fg)] [overflow-wrap:anywhere]">
          {liveError ? liveError.message : LIVE_SETUP_HINT}
          {liveError ? (
            <code className="forma-mono ms-2 inline-block rounded-[6px] bg-[var(--surface-alt)] px-1.5 py-0.5 align-[1px] text-[10.5px] text-[var(--fg-muted)]">
              {liveError.type}
            </code>
          ) : null}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {liveError && onDismissError ? (
          <button
            type="button"
            onClick={onDismissError}
            className="forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--fg-muted)]"
          >
            Dismiss
          </button>
        ) : null}
        <button
          type="button"
          onClick={onSwitchToInstant}
          className="forma-press inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[11.5px] font-medium text-[var(--accent-fg)]"
        >
          Switch to Instant
        </button>
      </div>
    </div>
  );
}
