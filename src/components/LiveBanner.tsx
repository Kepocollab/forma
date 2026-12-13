import { AlertCircle } from "lucide-react";
import type { LiveErrorInfo, LiveStatus, StreamMode } from "@/engine/types";

/** Quota refusals from the free Gateway — recovery is your own key or Instant. */
const QUOTA_ERROR_TYPES: ReadonlySet<string> = new Set(["rate_limited", "promotion_blocked", "limit_exceeded", "insufficient_balance"]);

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
  if (mode !== "live" || !liveError) return null;

  const isQuotaError = Boolean(liveError && QUOTA_ERROR_TYPES.has(liveError.type));
  const fr = lang === "fr";
  const unavailable = !liveStatus.available;
  const noMaterial = /no (?:usable|openui)|without.*openui/i.test(liveError.message);
  const reason = isQuotaError ? (fr ? "Limite de requêtes atteinte." : "Request limit reached.")
    : unavailable ? (fr ? "La connexion IA n’est pas disponible." : "The AI connection is unavailable.")
    : noMaterial ? (fr ? "L’IA n’a envoyé aucun outil utilisable." : "The AI returned no usable tool.")
    : (fr ? "La génération IA s’est interrompue." : "AI generation was interrupted.");
  const showOwnKey = Boolean(onOpenConnectLive) && (isQuotaError || !liveStatus.available);

  return (
    <div
      role="status"
      aria-live="polite"
      className="forma-reveal mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2"
    >
      <div className="flex min-w-0 flex-[1_1_260px] items-start gap-2">
        {liveError ? (
          <AlertCircle size={15} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0 text-[var(--warning)]" />
        ) : null}
        <p className="min-w-0 text-[13px] leading-[1.45] text-[var(--fg)] [overflow-wrap:anywhere]">
          {reason}
        </p>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {liveError && onDismissError ? (
          <button
            type="button"
            onClick={onDismissError}
            className="forma-press forma-ghost inline-flex min-h-11 items-center rounded-full px-2.5 text-[13px] font-medium text-[var(--fg-muted)]"
          >
            {fr ? "Fermer" : "Dismiss"}
          </button>
        ) : null}
        {showOwnKey ? (
          <button
            type="button"
            onClick={onOpenConnectLive}
            className="forma-press inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-3 text-[13px] font-medium text-[var(--accent-fg)]"
          >
            {fr ? "Utiliser ma clé" : isQuotaError ? "Use own key" : "Connect API key"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onSwitchToInstant}
          className={
            showOwnKey
              ? "forma-press forma-ghost inline-flex min-h-11 items-center rounded-full px-2.5 text-[13px] font-medium text-[var(--fg-muted)]"
              : "forma-press inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-3 text-[13px] font-medium text-[var(--accent-fg)]"
          }
        >
          {fr ? "Continuer hors ligne" : "Continue offline"}
        </button>
      </div>
    </div>
  );
}
