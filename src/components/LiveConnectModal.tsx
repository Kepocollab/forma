import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, Copy, X } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useTravelLens } from "@/hooks/useTravelLens";
import { useWidthMorph } from "@/hooks/useWidthMorph";
import { DEFAULT_GATEWAY_MODELS, PROVIDER_PRESETS, presetById, presetForBaseUrl, presetForModels, type ProviderPreset } from "@/engine/providerCatalog";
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
const FIELD = "forma-focus-glow min-h-11 w-full rounded-[14px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:border-[var(--signal)]";
const MODE_BUTTON = "forma-press me-auto inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)]";
const LABEL = "mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]";
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const PILL = "forma-press relative z-10 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[12px] font-medium";
const ROW = "grid transition-[grid-template-rows] duration-300 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none";

function isInsecureRemoteHttp(value: string): boolean {
  try { const url = new URL(value.trim()); return url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1"; } catch { return false; }
}

function resolveInitialPreset(baseUrl?: string, provider?: LiveProviderId, model?: string, models?: readonly string[]): ProviderPreset {
  if (baseUrl?.trim()) return presetForBaseUrl(baseUrl, provider);
  if (provider === "openui-gateway") return presetById("openui-gateway");
  const curated = presetForModels(models);
  if (curated) return curated;
  const match = model?.trim() ? PROVIDER_PRESETS.find((preset) =>
    preset.id !== "custom" && preset.id !== "openui-gateway" && preset.defaultModel === model.trim()) : undefined;
  return match ?? presetById("custom");
}

/** 0fr ↔ 1fr grid rows keep every view mounted while its height glides. */
function Row({ open, children }: { open: boolean; children: ReactNode }) {
  return <div aria-hidden={!open || undefined} className={`${ROW} ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
    <div inert={!open} className="min-h-0 overflow-hidden"><div className="pb-3.5">{children}</div></div>
  </div>;
}

export function LiveConnectModal({
  open, lang, connected, onClose, onConnect, onDisconnect, isLiveMode = false, liveAvailable = false,
  startWithKeyForm = false, onUseOfflineInstant, onSwitchToLive, defaultProvider, defaultModel, defaultBaseUrl, models, onSelectModel,
}: LiveConnectModalProps) {
  const fr = lang === "fr";
  const started = resolveInitialPreset(defaultBaseUrl, defaultProvider, defaultModel, models);
  const [custom, setCustom] = useState(startWithKeyForm);
  const editKey = !liveAvailable || custom;
  const [presetId, setPresetId] = useState(started.id);
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl ?? started.baseUrl);
  const [model, setModel] = useState(defaultModel ?? started.defaultModel);
  const [advancedEndpoint, setAdvancedEndpoint] = useState(started.id === "custom");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [mounted, setMounted] = useState(open);
  const preset = presetById(presetId);
  const editableEndpoint = preset.id === "custom" || advancedEndpoint;
  const copyTimer = useRef<number | null>(null);
  const dialogRef = useRef<HTMLFormElement | null>(null);
  const lens = useTravelLens(preset.id, String(open && editKey));
  const copyWave = useOpticalWave("positive");
  const submittingRef = useRef(false);
  const wasOpenRef = useRef(open);
  const copyRef = useRef<HTMLButtonElement | null>(null);
  const customDraft = useRef({ base: started.id === "custom" ? (defaultBaseUrl ?? "") : "", model: started.id === "custom" ? (defaultModel ?? "") : "" });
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
    const next = resolveInitialPreset(defaultBaseUrl, defaultProvider, defaultModel, models);
    setCustom(Boolean(startWithKeyForm));
    setPresetId(next.id);
    setBaseUrl(defaultBaseUrl ?? next.baseUrl);
    setModel(defaultModel ?? next.defaultModel);
    setAdvancedEndpoint(next.id === "custom");
    customDraft.current = next.id === "custom" ? { base: defaultBaseUrl ?? "", model: defaultModel ?? next.defaultModel } : { base: "", model: "" };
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
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && !el.closest("[inert]"));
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

  const overviewModels = models?.length ? models : preset.models.length > 0 ? preset.models : DEFAULT_GATEWAY_MODELS;
  const modelChoices = preset.id === "openui-gateway" ? overviewModels : preset.models.length > 0 ? preset.models : [model];
  const requestBase = editableEndpoint ? baseUrl.trim() : preset.baseUrl;
  function choosePreset(next: ProviderPreset): void {
    setPresetId(next.id); setError(null);
    setAdvancedEndpoint(next.id === "custom");
    if (next.id === "custom") { setBaseUrl(customDraft.current.base); setModel(customDraft.current.model || next.defaultModel); return; }
    setBaseUrl(next.baseUrl); setModel(next.defaultModel);
  }
  function changeBase(next: string): void { setBaseUrl(next); if (preset.id === "custom") customDraft.current.base = next; }
  function changeModel(next: string): void { setModel(next); if (preset.id === "custom") customDraft.current.model = next; }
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
    if (editableEndpoint) {
      if (!/^https?:\/\/\S+$/i.test(requestBase)) { setError(fr ? "Vérifie l’adresse du fournisseur." : "Enter a valid base URL."); return; }
      if (isInsecureRemoteHttp(requestBase)) { setError(fr ? "Utilise une adresse HTTPS." : "Use an HTTPS address."); return; }
    }
    if (!model.trim()) { setError(fr ? "Renseigne le modèle." : "Enter a model id to continue."); return; }
    if (!onConnect) { setError(fr ? "Connexion indisponible." : "Connection unavailable."); return; }
    setSubmitting(true); submittingRef.current = true; setError(null);
    try {
      await onConnect({ provider: preset.wireProvider, baseUrl: requestBase, model: model.trim(), apiKey: key });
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
        className={`forma-modal-sheet forma-glass-modal relative flex max-h-[calc(100dvh-24px)] w-full max-w-[460px] flex-col overflow-y-auto overscroll-contain rounded-[24px] border border-[var(--line-strong)] p-5 ${closing ? "pointer-events-none" : ""}`}>
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <h2 id="live-connect-title" className="min-w-0 text-[15px] font-semibold tracking-[-0.01em] text-[var(--fg)]">{fr ? "Connexion IA" : "Connect live OpenUI"}</h2>
          <button type="button" onClick={requestClose} aria-label={fr ? "Fermer la connexion IA" : "Close connection settings"} className="forma-press forma-ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <Row open={!editKey}>
          <p className="truncate text-[13px] font-medium text-[var(--fg)]">{fr ? preset.labelFr : preset.label}</p>
          <p className="mt-1 truncate text-[12px] text-[var(--fg-muted)]">{preset.baseUrl || (fr ? "Endpoint personnalisé" : "Custom endpoint")}</p>
        </Row>
        <Row open={editKey}>
          <div ref={lens.containerRef} role="group" aria-label={fr ? "Fournisseur" : "Live provider"} className="forma-lens-group relative grid grid-cols-2 gap-1 rounded-[18px] bg-[var(--surface-alt)] p-1 sm:grid-cols-3">
            {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
            {PROVIDER_PRESETS.map((option) => (
              <button key={option.id} ref={lens.setItemRef(option.id)} type="button" onClick={() => choosePreset(option)} aria-pressed={preset.id === option.id}
                className={`${PILL} ${preset.id === option.id ? (lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]") : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
                {fr ? option.labelFr : option.label}
              </button>
            ))}
          </div>
          {preset.id === "custom" ? null : <button type="button" aria-expanded={advancedEndpoint} aria-controls="live-base-url" onClick={() => setAdvancedEndpoint((value) => !value)}
            className="forma-press mt-1 inline-flex min-h-11 items-center text-[12px] text-[var(--fg-muted)] underline underline-offset-4 hover:text-[var(--fg)]">
            {fr ? "Endpoint avancé" : "Custom endpoint"}
          </button>}
          {editableEndpoint ? <div className="mt-1">
            <label className={LABEL} htmlFor="live-base-url">{fr ? "Adresse du fournisseur" : "Base URL"}</label>
            <input id="live-base-url" value={baseUrl} onChange={(event) => changeBase(event.target.value)} placeholder={preset.baseUrl || "https://api.example.com/v1"} autoComplete="off" spellCheck={false} className={FIELD} />
          </div> : null}
        </Row>
        <div className="pb-3.5">
          <span className={LABEL}>{fr ? "Modèle" : "Model"}</span>
          {preset.id === "custom" && editKey ? (
            <input id="live-model" value={model} onChange={(event) => changeModel(event.target.value)} placeholder={preset.defaultModel} autoComplete="off" spellCheck={false} className={FIELD} />
          ) : (
            <FormaModelPicker id={editKey ? "live-key-model" : "live-connected-model"} testId="live-model-select" ariaLabel={fr ? "Modèle" : "Model"}
              value={model} options={editKey ? modelChoices : overviewModels} lang={lang}
              onChange={(nextModel) => { changeModel(nextModel); if (!editKey) onSelectModel?.(nextModel); }} />
          )}
        </div>
        <Row open={editKey}>
          <div>
            <label className={LABEL} htmlFor="live-api-key">{fr ? "Clé API" : "API key"}</label>
            <input id="live-api-key" autoFocus type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={fr ? "Colle ta clé" : preset.keyPlaceholder} autoComplete="off" spellCheck={false} aria-describedby="live-key-note" className={FIELD} />
            {preset.id === "openui-gateway" && <details className="group mt-2 text-[12px] text-[var(--fg-muted)]">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium hover:text-[var(--fg)] [&::-webkit-details-marker]:hidden">
                <span>{fr ? "Obtenir une clé" : "Get a key"}</span>
                <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180" />
              </summary>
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
        </Row>
        <Row open={!editKey}>
          <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">{isLiveMode
            ? (fr ? "L’IA recevra ta demande libre. Tu choisis les extraits à joindre." : "Free-form prompts go to AI. You choose which excerpts to include.")
            : (fr ? "Sur cet appareil. Tes demandes restent locales tant que tu n’actives pas l’IA." : "On this device. Requests stay local until you turn on AI.")}</p>
          <button type="button" className="forma-press inline-flex min-h-11 items-center underline underline-offset-4" onClick={() => setCustom(true)}>
            {connected ? (fr ? "Changer ma clé" : "Change my key") : (fr ? "Utiliser ma clé" : "Use my key")}
          </button>
        </Row>
        {error ? <p role="alert" className="mb-3.5 rounded-[12px] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[12px] leading-snug text-[var(--warning)]">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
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
