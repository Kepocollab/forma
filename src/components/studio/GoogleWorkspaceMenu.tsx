import { ExternalLink, Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ContextLang } from "@/context/types";
import { useLinks } from "@/connectors/demo/links";
import {
  ALL_GOOGLE_SERVICES, GOOGLE_STATUS_EVENT, announceGoogleStatus, disconnectGoogle, fetchGoogleStatus,
  openGoogleAuthPopup, startGoogleAuth, type GoogleService, type GoogleStatusPayload,
} from "@/engine/googleBridgeClient";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/googleMenu.css";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";
import { Popup } from "./Popup";

export interface GoogleWorkspaceMenuProps {
  lang?: ContextLang;
  onAddFiles?: (files: FileList) => void;
  onPasteTextAsSource?: (text: string, meta?: { title?: string; author?: string }) => void | boolean;
  onOpenPasteModal?: () => void;
  onOpenCalendar?: () => void;
  onBeforeOpen?: () => void;
}

const GOOGLE_TOOLS = [
  { id: "gmail", label: "Gmail", Icon: GmailIcon },
  { id: "drive", label: "Google Drive", Icon: GoogleDriveIcon },
  { id: "calendar", label: "Google Calendar", Icon: GoogleCalendarIcon },
] as const;
const CONSOLE_URL = "https://console.cloud.google.com/apis/credentials";
const prefersReduced = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

function useSmoothHeight(ref: RefObject<HTMLDivElement | null>, depKey: string): void {
  const prevH = useRef<number | null>(null);
  const animRef = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nextH = el.scrollHeight, fromH = prevH.current;
    prevH.current = nextH;
    if (fromH === null || Math.abs(fromH - nextH) < 2 || prefersReduced() || typeof el.animate !== "function") return;
    animRef.current?.cancel();
    animRef.current = el.animate([{ height: `${fromH}px` }, { height: `${nextH}px` }], { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [ref, depKey]);
}

function GoogleGIcon() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54v-3.1H1.25a12 12 0 0 0 0 10.74l4-3.1z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z" />
    </svg>
  );
}

export function GoogleWorkspaceMenu({ onBeforeOpen, onOpenCalendar, lang = "fr" }: GoogleWorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<GoogleStatusPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const links = useLinks();
  const fr = lang !== "en";
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  useLayoutEffect(() => { if (!open) clearRoving(); }, [open, clearRoving]);

  useEffect(() => {
    let alive = true;
    const ac = new AbortController();
    void fetchGoogleStatus(ac.signal).then((s) => { if (alive && s) setStatus(s); });
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<GoogleStatusPayload>).detail;
      if (alive && detail) { setStatus(detail); if (detail.connected) setShowSetup(false); }
    };
    window.addEventListener(GOOGLE_STATUS_EVENT, onStatus);
    return () => { alive = false; ac.abort(); window.removeEventListener(GOOGLE_STATUS_EVENT, onStatus); };
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const ac = new AbortController();
    void fetchGoogleStatus(ac.signal, true).then((s) => { if (alive && s) setStatus(s); });
    return () => { alive = false; ac.abort(); };
  }, [open]);

  const launchAuth = useCallback(async (services: readonly GoogleService[] = ALL_GOOGLE_SERVICES) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const started = await startGoogleAuth(services);
      if (!started) { setError(fr ? "Serveur injoignable." : "Server unreachable."); return; }
      if (!started.configured || !started.authUrl) { setShowSetup(true); return; }
      setShowSetup(false);
      const popupRes = await openGoogleAuthPopup(started.authUrl);
      if (popupRes.error === "popup_blocked") { setError(fr ? "Fenêtre bloquée par le navigateur." : "Popup blocked by browser."); return; }
      const refreshed = await fetchGoogleStatus(undefined, true);
      if (refreshed) { announceGoogleStatus(refreshed); setStatus(refreshed); }
      if (!popupRes.ok && !refreshed?.connected) setError(fr ? "Connexion annulée." : "Sign-in cancelled.");
    } finally { setBusy(false); }
  }, [busy, fr]);

  const handleDisconnect = useCallback(async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try { const next = await disconnectGoogle(); if (next) setStatus(next); } finally { setBusy(false); }
  }, [busy]);

  const isServiceOn = (id: GoogleService): boolean =>
    status !== null ? status.connected && status.scopes.includes(id) : links.has(id);

  const handleServiceClick = (id: GoogleService) => {
    if (isServiceOn(id)) { setOpen(false); if (id === "calendar") onOpenCalendar?.(); return; }
    void launchAuth(status?.connected ? Array.from(new Set([...status.scopes, id])) : ALL_GOOGLE_SERVICES);
  };

  const closeMenu = () => { setOpen(false); setError(null); };
  const toggle = () => { if (!open) { onBeforeOpen?.(); setOpen(true); } else closeMenu(); };
  const connected = status?.connected === true;
  const viewKey = connected ? `on:${status?.email ?? ""}` : "off";
  useSmoothHeight(accountRef, `${open}:${viewKey}:${showSetup}:${Boolean(error)}`);
  const displayName = status?.name || status?.email || "";
  const subEmail = status?.name && status?.email && status.name !== status.email ? status.email : "";

  return (
    <div className="gw-menu-wrap">
      <button ref={triggerRef} type="button" className="gw-trigger forma-press forma-focus-glow" data-testid="google-workspace-trigger"
        aria-label="Google Workspace" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={toggle}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); onBeforeOpen?.(); setOpen(true); } }}>
        <span className="gw-cluster" aria-hidden="true">
          <GoogleDriveIcon size={17} className="gw-icon-drive" />
          <GmailIcon size={20} className="gw-icon-gmail" />
          <GoogleCalendarIcon size={17} className="gw-icon-calendar" />
        </span>
      </button>

      <Popup open={open} anchor={triggerRef} close={closeMenu} align="end" kind="menu" label="Google Workspace" id={menuId} testId="google-workspace-popover">
        <div className="fs-menu forma-roving-host gw-menu-list" role="menu" aria-label="Google Workspace" ref={roving.containerRef}
          onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            <div ref={accountRef} className="gw-account-section">
              <div key={viewKey} className="gw-view-swap">
                {connected ? (
                  <div className="gw-account-row">
                    <div className="gw-account-id">
                      <span className="gw-account-name">{displayName}</span>
                      {subEmail && <span className="gw-account-email">{subEmail}</span>}
                    </div>
                    <div className="gw-account-actions">
                      <button type="button" data-testid="google-switch-account" disabled={busy} onClick={() => void launchAuth(ALL_GOOGLE_SERVICES)} className="gw-soft-btn forma-press forma-focus-glow">
                        {fr ? "Changer" : "Switch"}
                      </button>
                      <button type="button" data-testid="google-disconnect-btn" disabled={busy} onClick={() => void handleDisconnect()} className="gw-soft-btn forma-press forma-focus-glow">
                        {fr ? "Déconnecter" : "Disconnect"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button" data-testid="google-signin-btn" disabled={busy} onClick={() => void launchAuth(ALL_GOOGLE_SERVICES)} className="gw-primary-btn forma-press forma-focus-glow">
                      {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <GoogleGIcon />}
                      <span>{busy ? (fr ? "Connexion…" : "Connecting…") : (fr ? "Se connecter avec Google" : "Sign in with Google")}</span>
                    </button>
                    <div className="gw-sub-drawer" data-open={showSetup ? "true" : "false"} data-testid="google-setup-drawer" aria-hidden={!showSetup} inert={!showSetup ? true : undefined}>
                      <div className="gw-sub-inner">
                        <div className="gw-setup-note">
                          <span>{fr ? "Ajoutez " : "Add "}<code>FORMA_GOOGLE_CLIENT_ID</code>{fr ? " dans .env / Vercel." : " to .env / Vercel."}</span>
                          <a href={CONSOLE_URL} target="_blank" rel="noopener noreferrer" className="gw-setup-link forma-focus-glow">
                            <span>Google Cloud Console</span><ExternalLink size={11} strokeWidth={2} aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    </div>
                  </>
                )}
                {error && <span role="alert" className="gw-alert-note">{error}</span>}
              </div>
            </div>

            {GOOGLE_TOOLS.map((tool) => {
              const on = isServiceOn(tool.id);
              return (
                <button key={tool.id} type="button" role="menuitem" className="fs-item gw-item forma-press forma-focus-glow text-[14px]"
                  data-testid={`google-workspace-${tool.id}`} disabled={busy} onClick={() => handleServiceClick(tool.id)}>
                  <span className="gw-item-icon"><tool.Icon size={20} /></span>
                  <span>{tool.label}</span>
                  <span className="cc-item-sub gw-item-sub" data-on={on ? "" : undefined}>{on ? (fr ? "Connecté" : "Connected") : (fr ? "Connecter" : "Connect")}</span>
                </button>
              );
            })}
          </div>
        </div>
      </Popup>
    </div>
  );
}
