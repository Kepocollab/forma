import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, X } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useTravelLens } from "@/hooks/useTravelLens";
import { useWidthMorph } from "@/hooks/useWidthMorph";
import { DEFAULT_GATEWAY_MODELS, GATEWAY_BASE_URL, GATEWAY_DEFAULT_MODEL as GATEWAY_MODEL, OPENAI_DEFAULT_MODEL as BYOK_MODEL } from "@/engine/liveShared";
import { FormaModelPicker } from "./studio/FormaModelPicker";

export type LiveProviderId = "openui-gateway" | "openai-compatible";
export interface LiveConnectRequest {
  provider: LiveProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
}
export interface LiveConnectModalProps {
  open: boolean;
  lang?: "en" | "fr";
  connected: boolean;
  onClose: () => void;
  onConnect?: (request: LiveConnectRequest) => Promise<void> | void;
  onDisconnect?: () => void;
  isLiveMode?: boolean;
  liveAvailable?: boolean;
  startWithKeyForm?: boolean;
  onUseOfflineInstant?: () => void;
  onSwitchToLive?: () => void;
  defaultProvider?: LiveProviderId;
  defaultModel?: string;
  defaultBaseUrl?: string;
  models?: readonly string[];
  onSelectModel?: (model: string) => void;
}

const KEY_COMMAND = "npx @openuidev/cli@latest generate-api-key";
const PROVIDERS: ReadonlyArray<{ id: LiveProviderId; label: string }> = [
  { id: "openui-gateway", label: "OpenUI Gateway" },
  { id: "openai-compatible", label: "Other provider" },
];
const FIELD = "forma-focus-glow min-h-11 w-full rounded-[14px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:border-[var(--signal)]";
const MODE_BUTTON = "forma-press me-auto inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)]";
const LABEL = "mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]";
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function isInsecureRemoteHttp(value: string): boolean {
  try { const url = new URL(value.trim()); return url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1"; } catch { return false; }
}

export function LiveConnectModal({
  open, lang, connected, onClose, onConnect, onDisconnect, isLiveMode = false, liveAvailable = false,
  startWithKeyForm = false, onUseOfflineInstant, onSwitchToLive, defaultProvider, defaultModel, defaultBaseUrl, models, onSelectModel,
}: LiveConnectModalProps) {
  const fr = lang === "fr";
  const [custom, setCustom] = useState(startWithKeyForm);
  const editKey = !liveAvailable || custom;
  const [provider, setProvider] = useState<LiveProviderId>(defaultProvider ?? "openui-gateway");
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl ?? GATEWAY_BASE_URL);
  const [model, setModel] = useState(defaultModel ?? GATEWAY_MODEL);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [mounted, setMounted] = useState(open);
  const copyTimer = useRef<number | null>(null);
  const dialogRef = useRef<HTMLFormElement | null>(null);
  const lens = useTravelLens(provider, String(open && editKey));
  const copyWave = useOpticalWave("positive");
  const submittingRef = useRef(false);
  const wasOpenRef = useRef(open);
  const copyRef = useRef<HTMLButtonElement | null>(null);
  const closeEvent = useEffectEvent(onClose);
  useWidthMorph(copyRef, copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy"));

  const requestClose = useEffectEvent(() => {
    const el = dialogRef.current;
    if (submittingRef.current) {
      if (el && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && typeof el.animate === "function") {
        el.animate([{ transform: "scale(1)" }, { transform: "scale(1.012)" }, { transform: "scale(1)" }], { duration: 240, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
      }
      return;
    }
    closeEvent();
  });

  useLayoutEffect(() => {
    if (open) { wasOpenRef.current = true; setMounted(true); setClosing(false); return; }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setMounted(false); return; }
    setClosing(true);
    const timer = window.setTimeout(() => { setMounted(false); setClosing(false); }, 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) { setApiKey(""); return; }
    setCustom(Boolean(startWithKeyForm));
    setProvider(defaultProvider ?? "openui-gateway");
    setBaseUrl(defaultBaseUrl ?? (defaultProvider === "openai-compatible" ? "" : GATEWAY_BASE_URL));
    setModel(defaultModel ?? GATEWAY_MODEL);
    setApiKey(""); setError(null); setSubmitting(false); submittingRef.current = false;
  }, [open, startWithKeyForm, defaultProvider, defaultModel, defaultBaseUrl]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (liveAvailable && !startWithKeyForm) dialogRef.current?.querySelector("button")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); requestClose(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus({ preventScroll: true }); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus({ preventScroll: true }); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus({ preventScroll: true }); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previouslyFocused?.focus({ preventScroll: true }); };
  }, [open, liveAvailable, startWithKeyForm]);

  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);
  if (!mounted) return null;

  const modelChoices = models?.length ? models : DEFAULT_GATEWAY_MODELS;
  function chooseProvider(next: LiveProviderId): void {
    setProvider(next); setError(null);
    if (next === "openui-gateway") { setBaseUrl(GATEWAY_BASE_URL); setModel(GATEWAY_MODEL); }
    else { setBaseUrl(defaultBaseUrl ?? ""); setModel(defaultProvider === next ? defaultModel ?? BYOK_MODEL : BYOK_MODEL); }
  }
  async function copyCommand(): Promise<void> {
    try {
      await navigator.clipboard.writeText(KEY_COMMAND);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch { setCopied(false); }
  }
  async function handleConnect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!editKey) return;
    const key = apiKey.trim();
    if (!key) { setError(fr ? "Colle ta clé API." : "Paste an API key to continue."); return; }
    if (provider === "openai-compatible") {
      const trimmedBase = baseUrl.trim();
      if (!/^https?:\/\/\S+$/i.test(trimmedBase)) { setError(fr ? "Vérifie l’adresse du fournisseur." : "Enter a valid base URL."); return; }
      if (isInsecureRemoteHttp(trimmedBase)) { setError(fr ? "Utilise une adresse HTTPS." : "Use an HTTPS address."); return; }
    }
    if (!model.trim()) { setError(fr ? "Renseigne le modèle." : "Enter a model id to continue."); return; }
    if (!onConnect) { setError(fr ? "Connexion indisponible." : "Connection unavailable."); return; }
    setSubmitting(true); submittingRef.current = true; setError(null);
    try {
      await onConnect({ provider, baseUrl: provider === "openui-gateway" ? GATEWAY_BASE_URL : baseUrl.trim(), model: model.trim(), apiKey: key });
      setApiKey(""); onClose();
    } catch (err) {
      setError(fr ? "Connexion impossible. Vérifie ta clé." : err instanceof Error ? err.message : "Could not connect. Check the key and retry.");
    } finally { setSubmitting(false); submittingRef.current = false; }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={requestClose} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <form ref={dialogRef} onSubmit={(event) => void handleConnect(event)} role="dialog" aria-modal="true" aria-labelledby="live-connect-title"
        data-closing={closing ? "true" : "false"} data-modal-panel="live" style={{ backgroundColor: "var(--glass-modal, var(--glass-surface))" }}
        className={`forma-modal-sheet forma-glass-modal relative flex max-h-[calc(100dvh-24px)] w-full max-w-[460px] flex-col overflow-y-auto overscroll-contain gap-3.5 rounded-[24px] border border-[var(--line-strong)] p-5 ${closing ? "pointer-events-none" : ""}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="live-connect-title" className="min-w-0 text-[15px] font-semibold tracking-[-0.01em] text-[var(--fg)]">{fr ? "Connexion IA" : "Connect live OpenUI"}</h2>
          <button type="button" onClick={requestClose} aria-label={fr ? "Fermer la connexion IA" : "Close connection settings"} className="forma-press forma-ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        {!editKey && <div className="space-y-2.5 text-[13px] leading-relaxed">
          <p className="font-medium text-[var(--fg)]">{defaultProvider === "openai-compatible" ? "OpenAI compatible" : "OpenUI Gateway"}</p>
          <div>
            <span className={LABEL}>{fr ? "Modèle" : "Model"}</span>
            <FormaModelPicker id="live-connected-model" testId="live-model-select" ariaLabel={fr ? "Modèle" : "Model"} value={model} options={modelChoices} lang={lang}
              onChange={(nextModel) => { setModel(nextModel); onSelectModel?.(nextModel); }} />
          </div>
          <p className="text-[var(--fg-muted)]">{isLiveMode
            ? (fr ? "L’IA recevra ta demande libre. Tu choisis les extraits à joindre." : "Free-form prompts go to AI. You choose which excerpts to include.")
            : (fr ? "Sur cet appareil. Tes demandes restent locales tant que tu n’actives pas l’IA." : "On this device. Requests stay local until you turn on AI.")}</p>
          <button type="button" className="forma-press inline-flex min-h-11 items-center underline underline-offset-4" onClick={() => setCustom(true)}>
            {connected ? (fr ? "Changer ma clé" : "Change my key") : (fr ? "Utiliser ma clé" : "Use my key")}
          </button>
        </div>}
        {editKey && <>
          <div ref={lens.containerRef} role="group" aria-label={fr ? "Fournisseur" : "Live provider"} className="forma-lens-group relative grid grid-cols-2 gap-1 rounded-full bg-[var(--surface-alt)] p-1">
            {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
            {PROVIDERS.map((option) => (
              <button key={option.id} ref={lens.setItemRef(option.id)} type="button" onClick={() => chooseProvider(option.id)} aria-pressed={provider === option.id}
                className={`forma-press relative z-10 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[12px] font-medium ${provider === option.id ? (lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]") : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
                {fr && option.id === "openai-compatible" ? "Autre fournisseur" : option.label}
              </button>
            ))}
          </div>
          {provider === "openai-compatible" ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="live-base-url">{fr ? "Adresse du fournisseur" : "Base URL"}</label>
                <input id="live-base-url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.openai.com/v1" autoComplete="off" spellCheck={false} className={FIELD} />
              </div>
              <div>
                <label className={LABEL} htmlFor="live-model">{fr ? "Modèle" : "Model"}</label>
                <input id="live-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder={BYOK_MODEL} autoComplete="off" spellCheck={false} className={FIELD} />
              </div>
            </div>
          ) : (
            <div>
              <span className={LABEL}>{fr ? "Modèle" : "Model"}</span>
              <FormaModelPicker id="live-gateway-model" testId="live-model-select" ariaLabel={fr ? "Modèle" : "Model"} value={model} options={modelChoices} lang={lang} onChange={setModel} />
              <p className="mt-1.5 truncate text-[12px] text-[var(--fg-muted)]">{GATEWAY_BASE_URL}</p>
            </div>
          )}
          <div>
            <label className={LABEL} htmlFor="live-api-key">{fr ? "Clé API" : "API key"}</label>
            <input id="live-api-key" autoFocus type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={fr ? "Colle ta clé" : "Paste your key"} autoComplete="off" spellCheck={false} aria-describedby="live-key-note" className={FIELD} />
            {provider === "openui-gateway" && <details className="mt-2 text-[12px] text-[var(--fg-muted)]">
              <summary className="inline-flex min-h-11 cursor-pointer items-center">{fr ? "Obtenir une clé" : "Get a key"}</summary>
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[12px] bg-[var(--surface-alt)] px-3 py-1">
                <code className="forma-mono min-w-0 truncate text-[12px] text-[var(--fg-muted)]">{KEY_COMMAND}</code>
                <button ref={copyRef} type="button" onPointerDown={copyWave.onPointerDown} onClick={(event) => { copyWave.trigger(event, "positive"); void copyCommand(); }}
                  aria-label={fr ? "Copier la commande" : "Copy API key command"}
                  className={`forma-press forma-wave-host inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-medium ${copied ? "text-[var(--positive)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
                  {copied ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.8} aria-hidden="true" />}
                  {copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy")}
                </button>
              </div>
              <a href="https://console.thesys.dev/keys" target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center whitespace-nowrap text-[12px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">{fr ? "Ouvrir la console" : "Open console"} →</a>
            </details>}
            <p id="live-key-note" className="mt-1.5 text-[12px] leading-snug text-[var(--fg-muted)]">{fr ? "Clé en mémoire pour cette session. Lors de l’envoi, elle passe par le relais de Forma vers le fournisseur choisi." : "Your key stays in session memory. When you send a request, it can pass through Forma’s proxy to your provider."}</p>
          </div>
        </>}
        {error ? <p role="alert" className="rounded-[12px] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[12px] leading-snug text-[var(--warning)]">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
          {!editKey && isLiveMode && onUseOfflineInstant ? (
            <button type="button" onClick={() => { onUseOfflineInstant(); onClose(); }} className={MODE_BUTTON}>{fr ? "Sur cet appareil" : "On this device"}</button>
          ) : !editKey && !isLiveMode && liveAvailable && onSwitchToLive ? (
            <button type="button" onClick={() => { onSwitchToLive(); onClose(); }} className={MODE_BUTTON}>{fr ? "Utiliser l’IA" : "Use AI"}</button>
          ) : null}
          {!editKey && connected && onDisconnect ? (
            <button type="button" onClick={() => { onDisconnect(); onClose(); }} className="forma-press forma-ghost me-auto inline-flex min-h-11 items-center rounded-full px-3 text-[12px] font-medium text-[var(--fg-muted)]">{fr ? "Déconnecter ma clé" : "Disconnect key"}</button>
          ) : null}
          <button type="button" onClick={requestClose} className="forma-press forma-ghost inline-flex min-h-11 items-center rounded-full px-3.5 text-[12px] font-medium text-[var(--fg-muted)]">{fr ? "Annuler" : "Cancel"}</button>
          {editKey && <button type="submit" disabled={submitting} className="forma-press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12px] font-medium text-[var(--accent-fg)] disabled:opacity-60">
            {submitting ? (fr ? "Connexion…" : "Connecting…") : (fr ? "Utiliser cette clé" : "Use this key")}
          </button>}
        </div>
      </form>
    </div>
  );
}
