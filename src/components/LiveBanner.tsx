import { AlertCircle } from "lucide-react";
import type { LiveErrorInfo, LiveStatus, StreamMode } from "@/engine/types";

const LIVE_SETUP_HINT = "Connect a key for AI or continue on this device.";

/** Quota refusals from the free Gateway — recovery is your own key or Instant. */
const QUOTA_ERROR_TYPES: ReadonlySet<string> = new Set(["rate_limited", "promotion_blocked", "limit_exceeded"]);

export interface LiveBannerProps {
  lang?: "en" | "fr";
  mode: StreamMode;
  liveStatus: LiveStatus;
  liveError: LiveErrorInfo | null;
  onDismissError?: () => void;
  onSwitchToInstant: () => void;
  /** Opens the one-click Connect API key modal. */
  onOpenConnectLive?: () => void;
}

export function LiveBanner({
  lang,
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
  const fr = lang === "fr";
  const hint = fr ? "Ajoute une clé pour l’IA ou continue sur cet appareil." : LIVE_SETUP_HINT;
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
          {liveError ? fr ? isQuotaError ? "Limite de requêtes atteinte. Réessaie plus tard ou utilise ta clé." :
            "La demande à l’IA a échoué. Vérifie la connexion et réessaie." : liveError.message : hint}
          {liveError && <span className="ms-1 text-[12px] text-[var(--fg-muted)]" title={liveError.message}>
            ({liveError.type})
          </span>}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {liveError && onDismissError ? (
          <button
            type="button"
            onClick={onDismissError}
            className="forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]"
          >
            {fr ? "Fermer" : "Dismiss"}
          </button>
        ) : null}
        {showOwnKey ? (
          <button
            type="button"
            onClick={onOpenConnectLive}
            className="forma-press inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--accent-fg)]"
          >
            {fr ? "Utiliser ma clé" : isQuotaError ? "Use own key" : "Connect API key"}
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
          {fr ? "Sur cet appareil" : "On this device"}
        </button>
      </div>
    </div>
  );
}
