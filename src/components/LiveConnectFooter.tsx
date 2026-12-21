import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Check, Laptop, Loader2, Sparkles } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";

const MODE_BUTTON =
  "forma-press forma-wave-host me-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)] transition-transform duration-200";

function LiveSubmitButton({ fr, submitting }: { fr: boolean; submitting: boolean }) {
  return (
    <button
      type="submit"
      disabled={submitting}
      data-busy={submitting ? "true" : "false"}
      className="forma-press inline-grid min-h-11 place-items-center rounded-full bg-[var(--accent)] px-4 text-[12px] font-medium text-[var(--accent-fg)] disabled:opacity-60"
    >
      <span className="forma-label-swap-idle inline-flex items-center justify-center whitespace-nowrap" aria-hidden={submitting || undefined}>
        {fr ? "Utiliser cette clé" : "Use this key"}
      </span>
      <span className="forma-label-swap-active inline-flex items-center justify-center gap-1.5 whitespace-nowrap" aria-hidden={!submitting || undefined}>
        <Loader2 size={14} strokeWidth={2} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" />
        <span>{fr ? "Connexion…" : "Connecting…"}</span>
      </span>
    </button>
  );
}

export interface LiveConnectFooterProps {
  open: boolean;
  fr: boolean;
  editKey: boolean;
  connected: boolean;
  isLiveMode: boolean;
  liveAvailable: boolean;
  submitting: boolean;
  onClose: () => void;
  onRequestClose: () => void;
  onDisconnect?: () => void;
  onUseOfflineInstant?: () => void;
  onSwitchToLive?: () => void;
}

export function LiveConnectFooter({
  open, fr, editKey, connected, isLiveMode, liveAvailable, submitting,
  onClose, onRequestClose, onDisconnect, onUseOfflineInstant, onSwitchToLive,
}: LiveConnectFooterProps) {
  const [modePulse, setModePulse] = useState(false);
  const modeTimer = useRef<number | null>(null);
  const modeWave = useOpticalWave("signal");

  useEffect(() => {
    if (!open) {
      if (modeTimer.current !== null) { window.clearTimeout(modeTimer.current); modeTimer.current = null; }
      setModePulse(false);
    }
  }, [open]);

  useEffect(() => () => {
    if (modeTimer.current !== null) window.clearTimeout(modeTimer.current);
  }, []);

  function triggerModeSwitch(event: ReactMouseEvent<HTMLButtonElement>, action: () => void): void {
    modeWave.trigger(event, "signal");
    setModePulse(true);
    action();
    if (modeTimer.current !== null) window.clearTimeout(modeTimer.current);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { onClose(); return; }
    modeTimer.current = window.setTimeout(() => { modeTimer.current = null; setModePulse(false); onClose(); }, 210);
  }

  return (
    <div key={editKey ? "edit" : "overview"} className="forma-footer-swap flex flex-wrap items-center justify-end gap-1.5">
      {!editKey && isLiveMode && onUseOfflineInstant ? (
        <button type="button" onPointerDown={modeWave.onPointerDown} onClick={(e) => triggerModeSwitch(e, onUseOfflineInstant)}
          data-pulse={modePulse ? "true" : undefined}
          className={`${MODE_BUTTON} ${modePulse ? "scale-[0.96]" : ""}`}>
          <span className="forma-mode-icon" aria-hidden="true">
            <Laptop size={14} strokeWidth={1.9} className="forma-mode-glyph-idle" />
            <Check size={14} strokeWidth={2.2} className="forma-mode-glyph-done" />
          </span>
          <span>{fr ? "Sur cet appareil" : "On this device"}</span>
        </button>
      ) : !editKey && !isLiveMode && liveAvailable && onSwitchToLive ? (
        <button type="button" onPointerDown={modeWave.onPointerDown} onClick={(e) => triggerModeSwitch(e, onSwitchToLive)}
          data-pulse={modePulse ? "true" : undefined}
          className={`${MODE_BUTTON} ${modePulse ? "scale-[0.96]" : ""}`}>
          <span className="forma-mode-icon" aria-hidden="true">
            <Sparkles size={14} strokeWidth={1.9} className="forma-mode-glyph-idle" />
            <Check size={14} strokeWidth={2.2} className="forma-mode-glyph-done" />
          </span>
          <span>{fr ? "Utiliser l’IA" : "Use AI"}</span>
        </button>
      ) : null}
      {!editKey && connected && onDisconnect ? (
        <button type="button" onClick={() => { onDisconnect(); onClose(); }} className="forma-press forma-ghost me-auto inline-flex min-h-11 items-center rounded-full px-3 text-[12px] font-medium text-[var(--fg-muted)]">
          {fr ? "Déconnecter ma clé" : "Disconnect key"}
        </button>
      ) : null}
      <button type="button" onClick={onRequestClose} className="forma-press forma-ghost inline-flex min-h-11 items-center rounded-full px-3.5 text-[12px] font-medium text-[var(--fg-muted)]">
        {fr ? "Annuler" : "Cancel"}
      </button>
      {editKey ? <LiveSubmitButton fr={fr} submitting={submitting} /> : null}
    </div>
  );
}
