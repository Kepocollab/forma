/**
 * Trait-drawn guided 5-step Google setup tutorial (progressive disclosure, 1-click deep links,
 * inline Step 5 paste & connect). Strictly singleton & strictly non-saveable (allowSave={false}).
 */
import { X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from "react";
import { createPortal } from "react-dom";
import type { ContextLang } from "@/context/types";
import { openExternalUrl } from "@/engine/externalUrl";
import { ALL_GOOGLE_SERVICES, announceGoogleStatus, startNativeGoogleAuth } from "@/engine/googleBridgeClient";
import { getSavedGoogleClientId, isValidGoogleClientId, saveGoogleClientId, startBrowserGoogleAuth } from "@/engine/googleBrowserAuth";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "@/openui/components/outils/cadre/OutilFrame";
import { playOutilExit } from "@/openui/components/outils/cadre/outilExitMotion";
import { clearOutilDragPosition } from "@/openui/components/outils/cadre/useOutilDrag";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { isNativeWebview } from "@/utils/nativeFetch";
import { GOOGLE_API_LINKS, GOOGLE_GUIDED_STEPS, type GoogleApiKey, type GuidedStepCopy } from "./googleChecklistData";
import { closeGoogleChecklist, useGoogleChecklistState } from "./googleChecklistStore";
import { GoogleChecklistStep } from "./GoogleChecklistStep";
import { usePanelPresence } from "./Popup";
import "@/styles/googleChecklist.css";

export const GOOGLE_CHECKLIST_TOOL_ID = "google-cloud-checklist";

function GoogleMark(): JSX.Element {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54v-3.1H1.25a12 12 0 0 0 0 10.74l4-3.1z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z" />
    </svg>
  );
}

interface GoogleChecklistBodyProps {
  readonly lang: "fr" | "en";
  readonly redirectUri: string;
  readonly focusPulse: number;
  readonly onClose: () => void;
}

function GoogleChecklistBody({ lang, redirectUri, focusPulse, onClose }: GoogleChecklistBodyProps): JSX.Element {
  const fr = lang === "fr";
  const steps = GOOGLE_GUIDED_STEPS[lang];
  const [activeIdx, setActiveIdx] = useState(0);
  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(() => new Set());
  const [openedApis, setOpenedApis] = useState<ReadonlySet<GoogleApiKey>>(() => new Set());
  const [copied, setCopied] = useState(false);
  const [clientId, setClientId] = useState(() => getSavedGoogleClientId());
  const [busy, setBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [pulsing, setPulsing] = useState(false);
  const closingRef = useRef(false);
  const authAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const listRoving = useRovingHighlight(".gcl-step-row");

  useEffect(() => () => {
    authAbortRef.current?.abort();
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
  }, []);

  const doneCount = doneIds.size;
  const allDone = doneCount === steps.length;
  const progress = steps.length > 0 ? doneCount / steps.length : 0;

  useEffect(() => {
    if (focusPulse <= 0) return;
    setPulsing(true);
    const id = window.setTimeout(() => setPulsing(false), 360);
    return () => window.clearTimeout(id);
  }, [focusPulse]);

  const dismiss = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const frameEl = hostRef.current?.querySelector<HTMLElement>(".outil-frame") ?? null;
    playOutilExit(GOOGLE_CHECKLIST_TOOL_ID, frameEl, () => {
      clearOutilDragPosition(GOOGLE_CHECKLIST_TOOL_ID);
      onClose();
    });
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || document.querySelector(".outil-ctx-menu, .fs-pop")) return;
      e.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dismiss]);

  const advanceFrom = useCallback((idx: number, nextDone: ReadonlySet<string>) => {
    const nextOpen = steps.findIndex((s, i) => i > idx && !nextDone.has(s.id));
    if (nextOpen >= 0) setActiveIdx(nextOpen);
  }, [steps]);

  const toggleDone = useCallback((step: GuidedStepCopy, idx: number) => {
    setDoneIds((prev) => {
      const n = new Set(prev);
      if (n.has(step.id)) n.delete(step.id);
      else { n.add(step.id); advanceFrom(idx, n); }
      return n;
    });
  }, [advanceFrom]);

  const markDoneAndNext = useCallback((step: GuidedStepCopy, idx: number) => {
    setDoneIds((prev) => { const n = new Set(prev); n.add(step.id); advanceFrom(idx, n); return n; });
  }, [advanceFrom]);

  const clickApi = useCallback((id: GoogleApiKey, url: string) => {
    void openExternalUrl(url);
    setOpenedApis((prev) => {
      const next = new Set(prev); next.add(id);
      if (next.size >= GOOGLE_API_LINKS.length) setDoneIds((d) => { const nd = new Set(d); nd.add("apis"); advanceFrom(1, nd); return nd; });
      return next;
    });
  }, [advanceFrom]);

  const copyUri = useCallback(() => {
    void navigator.clipboard?.writeText(redirectUri).then(() => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => { copyTimerRef.current = null; setCopied(false); }, 1800);
    }).catch(() => {});
  }, [redirectUri]);

  const pasteClientId = useCallback(async () => {
    setConnectError(null);
    try { const raw = (await navigator.clipboard?.readText())?.trim() ?? ""; if (raw) setClientId(raw); } catch { /* Cmd+V fallback */ }
  }, []);

  const handleOpenExternal = useCallback((url: string) => { void openExternalUrl(url); }, []);
  const handleClientIdChange = useCallback((value: string) => { setClientId(value); setConnectError(null); }, []);

  const handleConnect = useCallback(async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const clean = clientId.trim();
    if (!isValidGoogleClientId(clean)) { setConnectError(fr ? "L’ID doit finir par .apps.googleusercontent.com" : "ID must end with .apps.googleusercontent.com"); return; }
    setBusy(true); setConnectError(null); saveGoogleClientId(clean);
    authAbortRef.current?.abort();
    const ac = new AbortController();
    authAbortRef.current = ac;
    try {
      const res = isNativeWebview()
        ? await startNativeGoogleAuth(clean, ALL_GOOGLE_SERVICES, ac.signal)
        : await startBrowserGoogleAuth(clean, ALL_GOOGLE_SERVICES);
      if (ac.signal.aborted) return;
      if (res.ok && res.status) {
        announceGoogleStatus(res.status);
        setDoneIds((p) => new Set([...p, "connect"]));
        if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = window.setTimeout(() => { dismissTimerRef.current = null; dismiss(); }, 420);
        return;
      }
      setConnectError(res.error === "popup_blocked" ? (fr ? "Impossible d’ouvrir le navigateur." : "Could not open browser.") : (fr ? "Connexion annulée." : "Sign-in cancelled."));
    } finally { if (authAbortRef.current === ac) authAbortRef.current = null; setBusy(false); }
  }, [busy, clientId, dismiss, fr]);

  const selectedText = useMemo(
    () => steps.map((s, i) => `${doneIds.has(s.id) ? "[x]" : "[ ]"} ${i + 1}. ${s.title} — ${s.hint}`).join("\n"),
    [doneIds, steps],
  );

  return (
    <div ref={hostRef} className="gcl-anchor" data-pulsing={pulsing ? "true" : undefined}>
      <OutilFrame
        toolId={GOOGLE_CHECKLIST_TOOL_ID}
        title={fr ? "Connecter Google" : "Connect Google"}
        ink="prussian"
        allowSave={false}
        selectedText={selectedText}
        onClose={onClose}
      >
        <div className="obj gcl-card" data-sk="" data-testid="google-cloud-checklist" role="region" aria-label={fr ? "Guide Google Cloud" : "Google Cloud Guide"}>
          <div className="gcl-head">
            <div className="gcl-head-title" data-ink=""><GoogleMark /><h3>{fr ? "Connecter Google" : "Connect Google"}</h3></div>
            <div className="gcl-head-right">
              <span className="gcl-count" data-done={allDone ? "true" : undefined}>
                <LiquidTime text={`${doneCount} / ${steps.length}`} running={false} done={false} />
              </span>
              <button type="button" className="gcl-close forma-close-x forma-press" data-no-drag="" data-testid="google-cloud-checklist-close"
                aria-label={fr ? "Fermer le guide" : "Close guide"} onClick={dismiss}>
                <X size={13} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="gcl-rule" aria-hidden="true">
            <span className="gcl-rule-fill" style={{ transform: `scaleX(${progress.toFixed(4)})` }} />
          </div>

          <div
            ref={listRoving.containerRef}
            className="gcl-list forma-roving-host"
            onPointerMove={listRoving.onPointerMove}
            onPointerLeave={listRoving.onPointerLeave}
            onFocusCapture={listRoving.onFocusCapture}
            onBlurCapture={listRoving.onBlurCapture}
          >
            <RovingPill style={listRoving.pillStyle} className="gcl-roving-pill" />
            {steps.map((step, idx) => (
              <GoogleChecklistStep
                key={step.id}
                step={step}
                idx={idx}
                fr={fr}
                checked={doneIds.has(step.id)}
                expanded={activeIdx === idx}
                openedApis={openedApis}
                copied={copied}
                clientId={clientId}
                busy={busy}
                connectError={connectError}
                onExpand={setActiveIdx}
                onToggleDone={toggleDone}
                onMarkDoneAndNext={markDoneAndNext}
                onClickApi={clickApi}
                onCopyUri={copyUri}
                onOpenExternal={handleOpenExternal}
                onClientIdChange={handleClientIdChange}
                onPasteClientId={() => void pasteClientId()}
                onConnectSubmit={(e) => void handleConnect(e)}
              />
            ))}
          </div>
        </div>
      </OutilFrame>
    </div>
  );
}

export function GoogleCloudChecklistHost({ lang = "fr" }: { readonly lang?: ContextLang }): JSX.Element | null {
  const state = useGoogleChecklistState();
  const present = usePanelPresence(state.open, 220);
  if (!present || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="gcl-host"
      data-closing={!state.open ? "true" : undefined}
      inert={!state.open || undefined}
      data-testid="google-cloud-checklist-host"
    >
      <GoogleChecklistBody
        key={state.seq}
        lang={lang === "en" ? "en" : "fr"}
        redirectUri={state.redirectUri}
        focusPulse={state.focusPulse}
        onClose={closeGoogleChecklist}
      />
    </div>,
    document.body,
  );
}
