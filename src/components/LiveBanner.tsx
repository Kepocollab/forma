import { AlertCircle } from "lucide-react";
import type { LiveErrorInfo, LiveStatus, StreamMode } from "@/engine/types";

const LIVE_SETUP_HINT =
  "Live mode needs an API key. Connect one in seconds, or set THESYS_API_KEY in .env.";

/** Quota refusals from the free Gateway — recovery is your own key or Instant. */
const QUOTA_ERROR_TYPES: ReadonlySet<string> = new Set(["rate_limited", "promotion_blocked", "limit_exceeded"]);

export interface LiveBannerProps {
  mode: StreamMode;
  liveStatus: LiveStatus;
  liveError: LiveErrorInfo | null;
  onDismissError?: () => void;
  onSwitchToInstant: () => void;
  /** Opens the one-click Connect API key modal. */
  onOpenConnectLive?: () => void;
}

export function LiveBanner({
  mode,
  liveStatus,
  liveError,
  onDismissError,
  onSwitchToInstant,
  onOpenConnectLive,
}: LiveBannerProps) {
  if (mode !== "live") return null;
  if (!liveError && liveStatus.available) return null;

  const isQuotaError = Boolean(liveError && QUOTA_ERROR_TYPES.has(liveError.type));
  const showOwnKey = Boolean(onOpenConnectLive) && (isQuotaError || !liveStatus.available);

  return (
    <div
      role="status"
      aria-live="polite"
      className="forma-reveal mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {liveError ? (
          <AlertCircle size={15} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0 text-[var(--warning)]" />
        ) : null}
        <p className="min-w-0 text-[13px] leading-[1.45] text-[var(--fg)] [overflow-wrap:anywhere]">
          {liveError ? liveError.message : LIVE_SETUP_HINT}
          {liveError ? (
            <code className="ms-2 inline-block rounded-[8px] bg-[var(--surface-alt)] px-1.5 py-0.5 align-[1px] text-[12px] text-[var(--fg-muted)]">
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
            className="forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]"
          >
            Dismiss
          </button>
        ) : null}
        {showOwnKey ? (
          <button
            type="button"
            onClick={onOpenConnectLive}
            className="forma-press inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--accent-fg)]"
          >
            {isQuotaError ? "Use own key" : "Connect API key"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onSwitchToInstant}
          className={
            showOwnKey
              ? "forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]"
              : "forma-press inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--accent-fg)]"
          }
        >
          Switch to Instant
        </button>
      </div>
    </div>
  );
}
