import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ContextLang } from "@/context/types";
import { linkMany, unlinkMany, useLinks } from "@/connectors/demo/links";
import { markOfflinePromptHint } from "@/desktop/desktopOverlayPlacement";
import {
  ALL_GOOGLE_SERVICES, GOOGLE_STATUS_EVENT, announceGoogleStatus, disconnectGoogle, fetchGoogleStatus,
  openGoogleAuthPopup, startGoogleAuth, startNativeGoogleAuth, type GoogleService, type GoogleStatusPayload,
} from "@/engine/googleBridgeClient";
import { getSavedGoogleClientId, isValidGoogleClientId, saveGoogleClientId, startBrowserGoogleAuth } from "@/engine/googleBrowserAuth";
import { openExternalUrl } from "@/engine/externalUrl";
import { isNativeWebview } from "@/utils/nativeFetch";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/googleMenu.css";
import { GridRevealRow } from "./GridRevealRow";
import { openGoogleChecklist } from "./googleChecklistStore";
import {
  DEMO_SERVICES, GOOGLE_TOOLS, GoogleGIcon, GoogleTriggerCluster, elementCenter, googleServicePrompt, resolveGoogleRedirectUri,
} from "./googleMenuParts";
import { Popup } from "./Popup";

export interface GoogleWorkspaceMenuProps {
  lang?: ContextLang;
  onAddFiles?: (files: FileList) => void;
  onPasteTextAsSource?: (text: string, meta?: { title?: string; author?: string }) => void | boolean;
  onOpenPasteModal?: () => void;
  onOpenCalendar?: () => void;
  onLaunchDemo?: (prompt: string, origin: { x: number; y: number }) => void;
  onBeforeOpen?: () => void;
}

const CONSOLE_URL = "https://console.cloud.google.com/apis/credentials";

export function GoogleWorkspaceMenu({ onBeforeOpen, onOpenCalendar, onLaunchDemo, lang = "en" }: GoogleWorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<GoogleStatusPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(() => getSavedGoogleClientId());
  const [copiedUri, setCopiedUri] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastErrorRef = useRef<string | null>(null);
  if (error) lastErrorRef.current = error;
  const links = useLinks();
  const fr = lang !== "en";
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  useLayoutEffect(() => { if (!open) clearRoving(); }, [open, clearRoving]);
  useEffect(() => () => { if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current); }, []);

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

  const launchBrowserAuth = useCallback(async (cid: string, services: readonly GoogleService[] = ALL_GOOGLE_SERVICES) => {
    setBusy(true); setError(null);
    try {
      const res = isNativeWebview()
        ? await startNativeGoogleAuth(cid, services)
        : await startBrowserGoogleAuth(cid, services);
      if (res.ok && res.status) { announceGoogleStatus(res.status); setStatus(res.status); setShowSetup(false); return; }
      if (res.error === "popup_blocked") { setError(fr ? "Fenêtre bloquée par le navigateur." : "Popup blocked by browser."); return; }
      if (res.error === "invalid_client_id") { setError(fr ? "ID client Google invalide." : "Invalid Google Client ID."); setShowSetup(true); return; }
      setError(fr ? "Connexion annulée." : "Sign-in cancelled.");
    } finally { setBusy(false); }
  }, [fr]);

  const launchAuth = useCallback(async (services: readonly GoogleService[] = ALL_GOOGLE_SERVICES) => {
    if (busy) return;
    const savedCid = getSavedGoogleClientId();
    if (savedCid) { await launchBrowserAuth(savedCid, services); return; }
    setBusy(true); setError(null);
    try {
      const started = await startGoogleAuth(services);
      if (!started || !started.configured || !started.authUrl) { setShowSetup(true); return; }
      setShowSetup(false);
      const popupRes = await openGoogleAuthPopup(started.authUrl);
      if (popupRes.error === "popup_blocked") { setError(fr ? "Fenêtre bloquée par le navigateur." : "Popup blocked by browser."); return; }
      const refreshed = await fetchGoogleStatus(undefined, true);
      if (refreshed) { announceGoogleStatus(refreshed); setStatus(refreshed); }
      if (!popupRes.ok && !refreshed?.connected) setError(fr ? "Connexion annulée." : "Sign-in cancelled.");
    } finally { setBusy(false); }
  }, [busy, fr, launchBrowserAuth]);

  const submitClientId = useCallback(async () => {
    const clean = clientIdInput.trim();
    if (!isValidGoogleClientId(clean)) { setError(fr ? "Collez un ID *.apps.googleusercontent.com" : "Paste a *.apps.googleusercontent.com ID"); return; }
    saveGoogleClientId(clean);
    await launchBrowserAuth(clean, ALL_GOOGLE_SERVICES);
  }, [clientIdInput, fr, launchBrowserAuth]);

  const handleDisconnect = useCallback(async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try { const next = await disconnectGoogle(); if (next) setStatus(next); } finally { setBusy(false); }
  }, [busy]);

  const closeMenu = useCallback(() => {
    if (copyTimerRef.current !== null) { window.clearTimeout(copyTimerRef.current); copyTimerRef.current = null; }
    setOpen(false); setError(null); setCopiedUri(false);
  }, []);
  const launchDemoPrompt = (prompt: string, el?: HTMLElement | null) => {
    markOfflinePromptHint(prompt);
    closeMenu();
    onLaunchDemo?.(prompt, elementCenter(el, triggerRef.current));
  };
  const connected = status?.connected === true;
  const demoOn = !connected && DEMO_SERVICES.some((id) => links.has(id));
  const configured = status?.configured === true;
  const isServiceOn = (id: GoogleService): boolean => (connected ? status!.scopes.includes(id) : links.has(id));
  const enableDemo = (id?: GoogleService, el?: HTMLElement | null) => {
    linkMany(DEMO_SERVICES);
    launchDemoPrompt(id ? googleServicePrompt(id, fr) : (fr ? "Montre ma boîte mail et mon agenda" : "What's in my inbox and on my calendar?"), el);
  };
  const exitDemo = () => { unlinkMany(DEMO_SERVICES); setError(null); };
  const redirectUri = resolveGoogleRedirectUri(isNativeWebview());

  const copyRedirectUri = useCallback(() => {
    void navigator.clipboard?.writeText(redirectUri).then(() => {
      setCopiedUri(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => { copyTimerRef.current = null; setCopiedUri(false); }, 1600);
    }).catch(() => {});
  }, [redirectUri]);

  const handleServiceClick = (id: GoogleService, el?: HTMLElement | null) => {
    if (connected) { closeMenu(); if (id === "calendar" && onOpenCalendar) onOpenCalendar(); else launchDemoPrompt(googleServicePrompt(id, fr), el); return; }
    if (demoOn || !configured) { enableDemo(id, el); return; }
    void launchAuth(ALL_GOOGLE_SERVICES);
  };

  const handleOpenConsole = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    void openExternalUrl(CONSOLE_URL);
    openGoogleChecklist(redirectUri);
    closeMenu();
  }, [closeMenu, redirectUri]);
  const toggle = () => { if (!open) { onBeforeOpen?.(); setOpen(true); } else closeMenu(); };
  const viewKey = connected ? `on:${status?.email ?? ""}` : demoOn ? "demo" : "off";
  useLayoutEffect(() => { clearRoving(); }, [viewKey, showSetup, error, clearRoving]);
  const displayName = status?.name || status?.email || "";
  const subEmail = status?.name && status?.email && status.name !== status.email ? status.email : "";

  return (
    <div className="gw-menu-wrap">
      <button ref={triggerRef} type="button" className="gw-trigger forma-press forma-focus-glow" data-testid="google-workspace-trigger"
        aria-label="Google Workspace" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={toggle}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); onBeforeOpen?.(); setOpen(true); } }}>
        <GoogleTriggerCluster />
      </button>

      <Popup open={open} anchor={triggerRef} close={closeMenu} align="end" kind="menu" label="Google Workspace" id={menuId} testId="google-workspace-popover">
        <div className="fs-menu forma-roving-host gw-menu-list" role="menu" aria-label="Google Workspace" ref={roving.containerRef}
          onPointerMove={(e) => {
            if ((e.target as Element | null)?.closest(".gw-account-section")) { roving.onPointerLeave(e); return; }
            roving.onPointerMove(e);
          }}
          onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            <div className="gw-account-section">
              <div key={viewKey} className="gw-view-swap">
                {connected ? (
                  <div className="gw-account-row">
                    <div className="gw-account-id">
                      <span className="gw-account-name">{displayName}</span>
                      {subEmail && <span className="gw-account-email">{subEmail}</span>}
                    </div>
                    <div className="gw-account-actions">
                      <button type="button" data-testid="google-switch-account" disabled={busy} onClick={() => void launchAuth(ALL_GOOGLE_SERVICES)} className="gw-soft-btn forma-press forma-focus-glow">{fr ? "Changer" : "Switch"}</button>
                      <button type="button" data-testid="google-disconnect-btn" disabled={busy} onClick={() => void handleDisconnect()} className="gw-soft-btn forma-press forma-focus-glow">{fr ? "Déconnecter" : "Disconnect"}</button>
                    </div>
                  </div>
                ) : demoOn ? (
                  <div className="gw-account-row" data-testid="google-demo-active">
                    <div className="gw-account-id">
                      <span className="gw-account-name">{fr ? "Espace démo" : "Demo workspace"}</span>
                    </div>
                    <div className="gw-account-actions">
                      <button type="button" data-testid="google-demo-open" onClick={(e) => launchDemoPrompt(fr ? "Montre ma boîte mail et mon agenda" : "What's in my inbox and on my calendar?", e.currentTarget)} className="gw-soft-btn forma-press forma-focus-glow">{fr ? "Ouvrir" : "Open"}</button>
                      <button type="button" data-testid="google-demo-exit" onClick={exitDemo} className="gw-soft-btn forma-press forma-focus-glow">{fr ? "Quitter" : "Exit"}</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button" data-testid="google-demo-btn" disabled={busy} onClick={(e) => enableDemo(undefined, e.currentTarget)}
                      className={`${configured ? "gw-secondary-btn" : "gw-primary-btn"} forma-press forma-focus-glow`}>
                      <span>{fr ? "Essayer avec des données démo" : "Try with demo data"}</span>
                    </button>
                    <button type="button" data-testid="google-signin-btn" disabled={busy} onClick={() => void launchAuth(ALL_GOOGLE_SERVICES)}
                      className={`${configured ? "gw-primary-btn" : "gw-secondary-btn"} forma-press forma-focus-glow`}>
                      {busy ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <GoogleGIcon />}
                      <span>{busy ? (fr ? "Connexion…" : "Connecting…") : (fr ? "Se connecter avec Google" : "Sign in with Google")}</span>
                    </button>
                    <div className="gw-sub-drawer" data-open={showSetup ? "true" : "false"} data-testid="google-setup-drawer" aria-hidden={!showSetup} inert={!showSetup ? true : undefined}>
                      <div className="gw-sub-inner">
                        <form className="gw-setup-note" onSubmit={(e) => { e.preventDefault(); void submitClientId(); }}>
                          <div className="gw-uri-row">
                            <input type="text" autoComplete="off" spellCheck={false} value={clientIdInput}
                              onChange={(e) => { setClientIdInput(e.target.value); setError(null); }}
                              placeholder={fr ? "ID client Google…" : "Google Client ID…"}
                              aria-label={fr ? "ID client Google" : "Google Client ID"}
                              data-testid="google-client-id-input" className="gw-cid-input forma-field-flat" />
                            <button type="submit" disabled={busy || !clientIdInput.trim()} className="gw-copy-btn forma-press forma-focus-glow" data-testid="google-client-id-save">
                              {fr ? "Connecter" : "Connect"}
                            </button>
                          </div>
                          <div className="gw-uri-row">
                            <code className="gw-uri-code" title={redirectUri}>{redirectUri}</code>
                            <button type="button" className="gw-copy-btn forma-press forma-focus-glow" onClick={copyRedirectUri}
                              data-copied={copiedUri ? "true" : "false"}
                              aria-label={fr ? "Copier l'URI autorisée" : "Copy authorized URI"} data-testid="google-copy-redirect">
                              <span className="gw-copy-icon" aria-hidden="true">
                                <Copy size={12} className="gw-copy-glyph" aria-hidden="true" />
                                <Check size={12} strokeWidth={2.2} className="gw-check-glyph" aria-hidden="true" />
                              </span>
                              <span className="gw-copy-labels">
                                <span className="gw-copy-label-idle" aria-hidden={copiedUri || undefined}>{fr ? "Copier" : "Copy"}</span>
                                <span className="gw-copy-label-done" aria-hidden={!copiedUri || undefined}>{fr ? "Copié" : "Copied"}</span>
                              </span>
                            </button>
                          </div>
                          <a href={CONSOLE_URL} target="_blank" rel="noopener noreferrer" onClick={handleOpenConsole}
                            data-testid="google-cloud-console-link" className="gw-setup-link forma-focus-glow">
                            <span>Google Cloud Console</span><ExternalLink size={11} strokeWidth={2} aria-hidden="true" />
                          </a>
                        </form>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <GridRevealRow open={Boolean(error)} innerClassName="pt-2">
                <span role={error ? "alert" : undefined} className="gw-alert-note block">{error ?? lastErrorRef.current}</span>
              </GridRevealRow>
            </div>

            {GOOGLE_TOOLS.map((tool) => {
              const on = isServiceOn(tool.id);
              const subLabel = connected && on ? (fr ? "Connecté" : "Connected") : demoOn ? (fr ? "Démo" : "Demo") : configured ? (fr ? "Connecter" : "Connect") : (fr ? "Démo" : "Demo");
              return (
                <button key={tool.id} type="button" role="menuitem" className="fs-item gw-item forma-press forma-focus-glow text-[14px]"
                  data-testid={`google-workspace-${tool.id}`} disabled={busy} onClick={(e) => handleServiceClick(tool.id, e.currentTarget)}>
                  <span className="gw-item-icon"><tool.Icon size={20} /></span>
                  <span>{tool.label}</span>
                  <span className="cc-item-sub gw-item-sub" data-on={on ? "" : undefined}>{subLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </Popup>
    </div>
  );
}
