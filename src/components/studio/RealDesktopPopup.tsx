import { Check, ChevronDown, Copy, ExternalLink, RefreshCw, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import type { ContextLang } from "@/context/types";
import { openExternalUrl } from "@/engine/externalUrl";
import type { DesktopTargetOs } from "@/utils/osPlatform";
import { GridRevealRow } from "./GridRevealRow";
import { PlatformOsIcon } from "./OsBrandIcons";
import { Popup, usePanelPresence } from "./Popup";

export type RealDesktopBridgeState = "idle" | "probing" | "ready" | "offline" | "launched";

export interface RealDesktopPopupProps {
  anchor: RefObject<HTMLButtonElement | null>;
  open: boolean;
  os: DesktopTargetOs;
  onSelectOs?: (os: DesktopTargetOs) => void;
  bridgeState: RealDesktopBridgeState;
  onRecheck: () => Promise<boolean>;
  onLaunch: (buttonEl: HTMLElement | null) => Promise<boolean>;
  close: () => void;
  lang?: ContextLang;
}

const DEV_LAUNCH_CMD = "npm run desktop:dev";
const REPO_URL = "https://github.com/Kepocollab/forma";
const RELEASES_URL = "https://github.com/Kepocollab/forma/releases";

export function RealDesktopPopup({
  anchor,
  open,
  os,
  bridgeState,
  onRecheck,
  onLaunch,
  close,
  lang = "en",
}: RealDesktopPopupProps): JSX.Element {
  const fr = lang === "fr";
  const [copied, setCopied] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) setDevOpen(false);
  }
  const [launching, setLaunching] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const lastNoteRef = useRef<string>("");
  if (statusNote) lastNoteRef.current = statusNote;
  const notePresent = usePanelPresence(Boolean(statusNote), 200);
  const copyTimerRef = useRef<number>(0);
  const noteTimerRef = useRef<number>(0);
  const recheckInnerRef = useRef<HTMLSpanElement | null>(null);
  const prevRecheckCenterRef = useRef<number | null>(null);
  const recheckFlipAnimRef = useRef<Animation | null>(null);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setLaunching(false);
      setStatusNote(null);
    }
  }, [open]);

  useEffect(() => () => {
    window.clearTimeout(copyTimerRef.current);
    window.clearTimeout(noteTimerRef.current);
  }, []);

  const flashNote = (msg: string, ms = 3200) => {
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

  const handleRecheckClick = () => {
    if (bridgeState === "probing") return;
    void onRecheck().then((ok) => {
      flashNote(
        ok
          ? (fr ? "Application locale détectée." : "Local desktop app detected.")
          : (fr ? "Aucune application locale détectée." : "No local desktop app detected."),
      );
    });
  };

  const handleOpenLocal = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (launching) return;
    setLaunching(true);
    const btn = event.currentTarget;
    void onLaunch(btn).then((ok) => {
      setLaunching(false);
      flashNote(
        ok
          ? (fr ? `Ouvert sur ${os === "mac" ? "Mac" : "Windows"}` : `Opened on ${os === "mac" ? "Mac" : "Windows"}`)
          : (fr ? "Connexion perdue — relancez la commande locale." : "Connection lost — run the local command."),
      );
    });
  };

  const openLink = (url: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void openExternalUrl(url);
  };

  const ready = bridgeState === "ready" || bridgeState === "launched";
  const openLocalPresent = usePanelPresence(ready, 180);

  useLayoutEffect(() => {
    const el = recheckInnerRef.current;
    if (!el || !open || !devOpen) {
      prevRecheckCenterRef.current = null;
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const center = rect.left + rect.width / 2;
    const prev = prevRecheckCenterRef.current;
    prevRecheckCenterRef.current = center;
    if (prev === null) return;
    const dx = prev - center;
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || Math.abs(dx) < 0.5 || typeof el.animate !== "function") return;
    recheckFlipAnimRef.current?.cancel();
    recheckFlipAnimRef.current = el.animate(
      [{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    return () => { recheckFlipAnimRef.current?.cancel(); recheckFlipAnimRef.current = null; };
  }, [open, devOpen, openLocalPresent]);
  const probing = bridgeState === "probing";
  const trustNote = os === "mac"
    ? (fr ? "1er lancement : Réglages Système → Confidentialité et sécurité → Ouvrir quand même." : "First launch: System Settings → Privacy & Security → Open Anyway.")
    : (fr ? "1er lancement : SmartScreen → Informations complémentaires → Exécuter quand même." : "First launch: SmartScreen → More info → Run anyway.");
  const perks = fr
    ? [
        "Calque transparent au-dessus de vos vraies apps",
        "Lit et relie n’importe quelle fenêtre ouverte",
        "Moteur Rust local et clic-à-travers natif",
      ]
    : [
        "Transparent overlay over your real apps",
        "Reads and links any open window",
        "Local Rust engine and native click-through",
      ];

  return (
    <Popup
      anchor={anchor}
      close={close}
      open={open}
      label="TRAIT Desktop (Mac & Windows)"
      testId="real-desktop-popup"
      wide
    >
      <div className="rd-panel">
        <div className="rd-head">
          <div className="rd-title-wrap">
            <PlatformOsIcon os={os} size={16} className="rd-os-mark" />
            <span className="rd-title">TRAIT Desktop (Mac &amp; Windows)</span>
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

        <ul className="rd-perks">
          {perks.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        <a
          href={RELEASES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="rd-primary forma-press forma-focus-glow"
          data-testid="real-desktop-releases-link"
          onClick={openLink(RELEASES_URL)}
        >
          <span>{fr ? "Télécharger pour Mac / Windows" : "Download for Mac / Windows"}</span>
          <ExternalLink size={14} aria-hidden="true" />
        </a>

        <div className="rd-meta-row">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rd-text-link forma-focus-glow"
            data-testid="real-desktop-repo-link"
            onClick={openLink(REPO_URL)}
          >
            {fr ? "Voir sur GitHub" : "View on GitHub"}
          </a>
          <button
            type="button"
            className="rd-dev-toggle forma-press forma-focus-glow"
            data-testid="real-desktop-dev-toggle"
            aria-expanded={devOpen}
            onClick={() => setDevOpen((prev) => !prev)}
          >
            <span>{fr ? "Lancer en local (devs)" : "Run locally (developers)"}</span>
            <ChevronDown size={13} className="rd-dev-chev" data-open={devOpen ? "true" : "false"} aria-hidden="true" />
          </button>
        </div>

        <p className="rd-trust-note" data-testid="real-desktop-trust-note">{trustNote}</p>

        <div
          className="rd-accordion"
          data-open={devOpen ? "true" : "false"}
          aria-hidden={!devOpen}
          inert={!devOpen ? true : undefined}
        >
          <div className="rd-accordion-inner">
            <div className="rd-dev-body">
              <div className="rd-cmd" data-testid="real-desktop-cmd">
                <code>{DEV_LAUNCH_CMD}</code>
                <button
                  type="button"
                  className="rd-copy forma-press forma-focus-glow"
                  data-copied={copied ? "true" : "false"}
                  aria-label={fr ? "Copier la commande" : "Copy command"}
                  onClick={copyCommand}
                >
                  <span className="forma-copy-icon" aria-hidden="true">
                    <Copy size={14} strokeWidth={1.9} className="forma-copy-glyph" aria-hidden="true" />
                    <Check size={14} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
                  </span>
                </button>
              </div>

              <div>
                <div className="rd-footer" data-has-open={ready ? "true" : "false"}>
                  <button
                    type="button"
                    className="rd-secondary forma-press forma-focus-glow"
                    data-testid="real-desktop-recheck"
                    data-probing={probing ? "true" : "false"}
                    aria-busy={probing}
                    onClick={handleRecheckClick}
                  >
                    <span ref={recheckInnerRef} className="rd-recheck-inner">
                      <RefreshCw size={13} className="rd-spin-icon" aria-hidden="true" />
                      <span>{probing ? (fr ? "Vérification…" : "Checking…") : (fr ? "Vérifier la connexion" : "Check connection")}</span>
                    </span>
                  </button>
                  {openLocalPresent && (
                    <button
                      type="button"
                      className="rd-secondary rd-open-local forma-press forma-focus-glow"
                      data-testid="real-desktop-open-local"
                      data-closing={!ready ? "true" : undefined}
                      aria-hidden={!ready || undefined}
                      tabIndex={ready ? undefined : -1}
                      disabled={launching || !ready}
                      onClick={handleOpenLocal}
                    >
                      <PlatformOsIcon os={os} size={13} />
                      <span>{fr ? "Ouvrir" : "Open app"}</span>
                    </button>
                  )}
                </div>

                <GridRevealRow open={Boolean(statusNote)} innerClassName="pt-2">
                  {notePresent && lastNoteRef.current ? (
                    <div
                      className="rd-status-note"
                      role="status"
                      data-testid="real-desktop-status"
                      data-closing={!statusNote ? "true" : undefined}
                    >
                      {statusNote ?? lastNoteRef.current}
                    </div>
                  ) : null}
                </GridRevealRow>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Popup>
  );
}
