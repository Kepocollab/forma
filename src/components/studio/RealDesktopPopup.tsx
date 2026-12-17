import { Check, Copy, ExternalLink, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState, type JSX, type RefObject } from "react";
import type { ContextLang } from "@/context/types";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import type { DesktopTargetOs } from "@/utils/osPlatform";
import { PlatformOsIcon } from "./OsBrandIcons";
import { Popup } from "./Popup";

export type RealDesktopBridgeState = "idle" | "probing" | "ready" | "offline" | "launched";

export interface RealDesktopPopupProps {
  anchor: RefObject<HTMLButtonElement | null>;
  open: boolean;
  os: DesktopTargetOs;
  onSelectOs: (os: DesktopTargetOs) => void;
  bridgeState: RealDesktopBridgeState;
  onRecheck: () => void;
  onLaunchBridge: () => void;
  close: () => void;
  lang?: ContextLang;
}

const DEV_LAUNCH_CMD = "npm run desktop:dev";

export function RealDesktopPopup({
  anchor,
  open,
  os,
  onSelectOs,
  bridgeState,
  onRecheck,
  onLaunchBridge,
  close,
  lang = "fr",
}: RealDesktopPopupProps): JSX.Element {
  const fr = lang !== "en";
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number>(0);
  const roving = useRovingHighlight(".rd-os-btn");
  const { clear: clearRoving } = roving;

  useEffect(() => {
    if (!open) {
      clearRoving();
      setCopied(false);
    }
  }, [open, clearRoving]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const copyCommand = () => {
    void navigator.clipboard?.writeText(DEV_LAUNCH_CMD).catch(() => {});
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  const openDeepLink = () => {
    const link = document.createElement("a");
    link.href = `forma://desktop?os=${os}`;
    link.click();
  };

  const osName = os === "mac" ? "Mac" : "Windows";
  const ready = bridgeState === "ready" || bridgeState === "launched";
  const primaryLabel = ready
    ? (fr ? `Ouvrir sur votre ${osName}` : `Open on your ${osName}`)
    : (fr ? `Lancer sur ${osName}` : `Launch on ${osName}`);

  return (
    <Popup
      anchor={anchor}
      close={close}
      open={open}
      label={fr ? "Forma Desktop réel" : "Forma Real Desktop"}
      testId="real-desktop-popup"
      wide
    >
      <div className="rd-panel">
        <div className="rd-head">
          <div className="rd-title-wrap">
            <PlatformOsIcon os={os} size={16} className="rd-os-mark" />
            <span className="rd-title">Forma Desktop</span>
          </div>
          <button
            type="button"
            className="fs-icon forma-close-x forma-press forma-focus-glow"
            data-testid="real-desktop-close"
            aria-label={fr ? "Fermer" : "Close"}
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          ref={roving.containerRef}
          className="rd-os-switch"
          role="radiogroup"
          aria-label={fr ? "Système cible" : "Target system"}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="rd-roving" />
          {(["mac", "windows"] as const).map((target) => {
            const active = os === target;
            return (
              <button
                key={target}
                type="button"
                role="radio"
                aria-checked={active}
                data-active={active ? "true" : "false"}
                data-testid={`real-desktop-os-${target}`}
                className="rd-os-btn forma-press forma-focus-glow"
                onClick={() => onSelectOs(target)}
              >
                <PlatformOsIcon os={target} size={14} />
                <span>{target === "mac" ? "Mac" : "Windows"}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="rd-primary forma-press forma-focus-glow"
          data-testid="real-desktop-launch"
          onClick={ready ? onLaunchBridge : openDeepLink}
        >
          {ready ? <PlatformOsIcon os={os} size={15} /> : <ExternalLink size={15} aria-hidden="true" />}
          <span>{primaryLabel}</span>
        </button>

        {!ready && (
          <div className="rd-cmd" data-testid="real-desktop-cmd">
            <code>{DEV_LAUNCH_CMD}</code>
            <button
              type="button"
              className="rd-copy forma-press forma-focus-glow"
              aria-label={fr ? "Copier la commande" : "Copy command"}
              onClick={copyCommand}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>
          </div>
        )}

        <div className="rd-footer">
          <button
            type="button"
            className="rd-secondary forma-press forma-focus-glow"
            data-testid="real-desktop-recheck"
            disabled={bridgeState === "probing"}
            onClick={onRecheck}
          >
            <RefreshCw size={13} className={bridgeState === "probing" ? "animate-spin" : ""} aria-hidden="true" />
            <span>{bridgeState === "launched" ? (fr ? "Ouvert" : "Opened") : (fr ? "Vérifier la connexion" : "Check connection")}</span>
          </button>
        </div>
      </div>
    </Popup>
  );
}
