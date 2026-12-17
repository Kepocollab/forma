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
  onRecheck: () => Promise<boolean>;
  onLaunch: (buttonEl: HTMLElement | null) => Promise<boolean>;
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
  onLaunch,
  close,
  lang = "fr",
}: RealDesktopPopupProps): JSX.Element {
  const fr = lang !== "en";
  const [copied, setCopied] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const copyTimerRef = useRef<number>(0);
  const noteTimerRef = useRef<number>(0);
  const roving = useRovingHighlight(".rd-os-btn");
  const { clear: clearRoving } = roving;

  useEffect(() => {
    if (!open) {
      clearRoving();
      setCopied(false);
      setLaunching(false);
      setStatusNote(null);
    }
  }, [open, clearRoving]);

  useEffect(() => () => {
    window.clearTimeout(copyTimerRef.current);
    window.clearTimeout(noteTimerRef.current);
  }, []);

  const flashNote = (msg: string, ms = 2600) => {
    setStatusNote(msg);
    window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => setStatusNote(null), ms);
  };

  const copyCommand = () => {
    void navigator.clipboard?.writeText(DEV_LAUNCH_CMD).catch(() => {});
    setCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  const handleLaunchClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (launching) return;
    setLaunching(true);
    const btn = event.currentTarget;
    void onLaunch(btn).then((ok) => {
      setLaunching(false);
      flashNote(
        ok
          ? (fr ? `Ouvert sur ${os === "mac" ? "Mac" : "Windows"}` : `Opened on ${os === "mac" ? "Mac" : "Windows"}`)
          : (fr ? "Lance l’application desktop locale ci-dessous" : "Start the local desktop app below"),
      );
    });
  };

  const handleRecheckClick = () => {
    if (bridgeState === "probing") return;
    void onRecheck().then((ok) => {
      flashNote(
        ok
          ? (fr ? "Application desktop connectée" : "Desktop app connected")
          : (fr ? "Application desktop non détectée localement" : "Desktop app not running locally"),
      );
    });
  };

  const osName = os === "mac" ? "Mac" : "Windows";
  const ready = bridgeState === "ready" || bridgeState === "launched";
  const probing = bridgeState === "probing";
  const primaryLabel = launching
    ? (fr ? `Lancement sur ${osName}…` : `Launching on ${osName}…`)
    : ready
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
            <span key={os} className="rd-icon-morph">
              <PlatformOsIcon os={os} size={16} className="rd-os-mark" />
            </span>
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
          data-os={os}
          role="radiogroup"
          aria-label={fr ? "Système cible" : "Target system"}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="rd-roving" />
          <span className="rd-active-thumb" aria-hidden="true" />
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
          data-launching={launching ? "true" : "false"}
          onClick={handleLaunchClick}
        >
          <span key={`i-${os}-${launching}-${ready}`} className="rd-morph">
            {ready ? <PlatformOsIcon os={os} size={15} /> : <ExternalLink size={15} aria-hidden="true" />}
          </span>
          <span key={`l-${os}-${launching}-${ready}`} className="rd-morph">
            {primaryLabel}
          </span>
        </button>

        <div className="rd-accordion" data-open={!ready ? "true" : "false"}>
          <div className="rd-accordion-inner">
            <div className="rd-cmd" data-testid="real-desktop-cmd">
              <code>{DEV_LAUNCH_CMD}</code>
              <button
                type="button"
                className="rd-copy forma-press forma-focus-glow"
                aria-label={fr ? "Copier la commande" : "Copy command"}
                onClick={copyCommand}
              >
                <span key={copied ? "ok" : "cp"} className="rd-morph">
                  {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="rd-accordion" data-open={statusNote ? "true" : "false"}>
          <div className="rd-accordion-inner">
            {statusNote ? (
              <div className="rd-status-note" role="status" data-testid="real-desktop-status">
                {statusNote}
              </div>
            ) : null}
          </div>
        </div>

        <div className="rd-footer">
          <button
            type="button"
            className="rd-secondary forma-press forma-focus-glow"
            data-testid="real-desktop-recheck"
            data-probing={probing ? "true" : "false"}
            aria-busy={probing}
            onClick={handleRecheckClick}
          >
            <RefreshCw size={13} className="rd-spin-icon" aria-hidden="true" />
            <span key={`r-${probing}-${ready}`} className="rd-morph">
              {probing
                ? (fr ? "Vérification…" : "Checking…")
                : bridgeState === "launched"
                  ? (fr ? "Ouvert" : "Opened")
                  : (fr ? "Vérifier la connexion" : "Check connection")}
            </span>
          </button>
        </div>
      </div>
    </Popup>
  );
}
