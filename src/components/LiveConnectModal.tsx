import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useTravelLens } from "@/hooks/useTravelLens";
import { useWidthMorph } from "@/hooks/useWidthMorph";

export type LiveProviderId = "openui-gateway" | "openai-compatible";

export interface LiveConnectRequest {
  provider: LiveProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface LiveConnectModalProps {
  open: boolean;
  connected: boolean;
  onClose: () => void;
  onConnect?: (request: LiveConnectRequest) => Promise<void> | void;
  onDisconnect?: () => void;
  /** Current engine mode, so the modal offers the quiet one-click switch back. */
  isLiveMode?: boolean; liveAvailable?: boolean; onUseOfflineInstant?: () => void; onSwitchToLive?: () => void;
  defaultProvider?: LiveProviderId;
  defaultModel?: string;
  defaultBaseUrl?: string;
}

const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
const GATEWAY_MODEL = "google/gemini-4-neon-free";
const BYOK_MODEL = "gpt-4.1-mini";
const KEY_COMMAND = "npx @openuidev/cli@latest generate-api-key";

const PROVIDERS: ReadonlyArray<{ id: LiveProviderId; label: string }> = [
  { id: "openui-gateway", label: "OpenUI Gateway" },
  { id: "openai-compatible", label: "BYOK endpoint" },
];

const FIELD =
  "h-9 w-full rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[13px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-1";
const LABEL = "mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]";
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
function isInsecureRemoteHttp(value: string): boolean {
  try { const url = new URL(value.trim()); return url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1"; } catch { return false; }
}

export function LiveConnectModal({ open, connected, onClose, onConnect, onDisconnect, isLiveMode = false, liveAvailable = false, onUseOfflineInstant, onSwitchToLive, defaultProvider, defaultModel, defaultBaseUrl }: LiveConnectModalProps) {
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
  const lens = useTravelLens(provider, String(open));
  const copyWave = useOpticalWave("positive");
  const submittingRef = useRef(false);
  const wasOpenRef = useRef(open);
  const copyRef = useRef<HTMLButtonElement | null>(null);
  useWidthMorph(copyRef, copied ? "Copied" : "Copy");
  function nudgeDialog(): void {
    const el = dialogRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof el.animate !== "function") return;
    el.animate([{ transform: "scale(1)" }, { transform: "scale(1.012)" }, { transform: "scale(1)" }], { duration: 240, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
  }
  function requestClose(): void { if (submittingRef.current) nudgeDialog(); else onClose(); }
  // Sheet stays mounted for its 150ms ease-in exit after `open` flips false (0ms reduced motion).
  useLayoutEffect(() => {
    if (open) { wasOpenRef.current = true; setMounted(true); setClosing(false); return; }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setMounted(false); return; }
    setClosing(true);
    const timer = window.setTimeout(() => { setMounted(false); setClosing(false); }, 150);
    return () => window.clearTimeout(timer);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setProvider(defaultProvider ?? "openui-gateway"); setBaseUrl(defaultBaseUrl ?? GATEWAY_BASE_URL); setModel(defaultModel ?? GATEWAY_MODEL);
    setApiKey(""); setError(null); setSubmitting(false); submittingRef.current = false;
  }, [open, defaultProvider, defaultModel, defaultBaseUrl]);
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { requestClose(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((el) => el.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus({ preventScroll: true }); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus({ preventScroll: true }); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previouslyFocused?.focus({ preventScroll: true }); };
  }, [open, onClose]);

  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  if (!mounted) return null;

  function chooseProvider(next: LiveProviderId): void {
    setProvider(next); setError(null);
    if (next === "openui-gateway") { setBaseUrl(GATEWAY_BASE_URL); setModel(GATEWAY_MODEL); }
    else { setBaseUrl(defaultBaseUrl ?? ""); setModel(defaultModel ?? BYOK_MODEL); }
  }

  async function copyCommand(): Promise<void> {
    try {
      await navigator.clipboard.writeText(KEY_COMMAND);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  async function handleConnect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const key = apiKey.trim();
    if (!key) {
      setError("Paste an API key to continue.");
      return;
    }
    if (provider === "openai-compatible") {
      const trimmedBase = baseUrl.trim();
      if (!/^https?:\/\/\S+$/i.test(trimmedBase)) { setError("Enter a valid http(s) base URL for your endpoint."); return; }
      if (isInsecureRemoteHttp(trimmedBase)) { setError("Use an https:// endpoint URL."); return; }
    }
    if (!model.trim()) {
      setError("Enter a model id to continue.");
      return;
    }
    if (!onConnect) {
      setError("Could not save key. Check your connection and retry.");
      return;
    }
    setSubmitting(true); submittingRef.current = true;
    setError(null);
    try {
      await onConnect({
        provider,
        baseUrl: provider === "openui-gateway" ? GATEWAY_BASE_URL : baseUrl.trim(),
        model: model.trim(),
        apiKey: key,
      });
      setApiKey("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect. Check the key and retry.");
    } finally {
      setSubmitting(false); submittingRef.current = false;
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={requestClose}
        data-closing={closing ? "true" : "false"}
        className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default"
      />
      <form
        ref={dialogRef}
        onSubmit={(event) => void handleConnect(event)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-connect-title"
        data-closing={closing ? "true" : "false"}
        data-modal-panel="live"
        style={{ backgroundColor: "var(--glass-modal, var(--glass-surface))" }}
        className={`forma-modal-sheet forma-glass-modal relative flex w-full max-w-[460px] flex-col gap-3.5 rounded-[20px] border border-[var(--line-strong)] p-5 ${closing ? "pointer-events-none" : ""}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span aria-hidden="true" className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-alt)] text-[var(--fg)]">
              <KeyRound size={15} strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h2 id="live-connect-title" className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--fg)]">Connect live OpenUI</h2>
              <p className="mt-0.5 text-[12px] leading-snug text-[var(--fg-muted)]">One key, streamed straight into a live workspace.</p>
            </div>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close connect key dialog" className="forma-press forma-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]">
            <X size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        {connected ? (
          <p className="inline-flex items-center gap-1.5 text-[12px] text-[var(--positive)]"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />OpenUI Gateway ready (free model active) · Optional: use your own key</p>
        ) : null}
        <div ref={lens.containerRef} role="group" aria-label="Live provider" className="forma-lens-group relative grid grid-cols-2 gap-0.5 rounded-full bg-[var(--surface-alt)] p-0.5">
          {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
          {PROVIDERS.map((option) => (
            <button key={option.id} ref={lens.setItemRef(option.id)} type="button" onClick={() => chooseProvider(option.id)} aria-pressed={provider === option.id} className={`forma-press relative z-10 inline-flex h-7 items-center justify-center rounded-full text-[12px] font-medium ${provider === option.id ? (lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]") : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
              {option.label}
            </button>
          ))}
        </div>

        {provider === "openai-compatible" ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="live-base-url">Base URL</label>
              <input id="live-base-url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.openai.com/v1"
                autoComplete="off" spellCheck={false} className={`${FIELD} text-[13px]`} />
            </div>
            <div>
              <label className={LABEL} htmlFor="live-model">Model</label>
              <input id="live-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder={BYOK_MODEL}
                autoComplete="off" spellCheck={false} className={`${FIELD} text-[13px]`} />
            </div>
          </div>
        ) : (
          <div>
            <label className={LABEL} htmlFor="live-gateway-model">Model</label>
            <input id="live-gateway-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder={GATEWAY_MODEL}
              autoComplete="off" spellCheck={false} className={`${FIELD} text-[13px]`} />
            <p className="mt-1.5 truncate text-[12px] text-[var(--fg-muted)]">{GATEWAY_BASE_URL}</p>
          </div>
        )}

        <div>
          <label className={LABEL} htmlFor="live-api-key">API key</label>
          <input id="live-api-key" autoFocus type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)}
            placeholder="Paste your key" autoComplete="off" spellCheck={false} aria-describedby="live-key-note"
            className={`${FIELD} text-[13px]`} />
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-alt)] px-2 py-1">
            <code className="forma-mono min-w-0 truncate text-[12px] text-[var(--fg-muted)]">{KEY_COMMAND}</code>
            <button
              ref={copyRef}
              type="button"
              onPointerDown={copyWave.onPointerDown}
              onClick={(event) => { copyWave.trigger(event, "positive"); void copyCommand(); }}
              aria-label="Copy API key command"
              className={`forma-press forma-wave-host inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-medium ${
                copied ? "text-[var(--positive)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              {copied ? <Check size={11} strokeWidth={2} aria-hidden="true" /> : <Copy size={11} strokeWidth={1.8} aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <a href="https://console.thesys.dev/keys" target="_blank" rel="noopener noreferrer" className="mt-1 block whitespace-nowrap text-right text-[12px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">Get a free key →</a>
          <p id="live-key-note" className="mt-1.5 text-[12px] leading-snug text-[var(--fg-muted)]">
            Stored strictly in local session memory (RAM only) — never saved to disk or
            localStorage.
          </p>
        </div>

        {error ? (
          <p role="alert" className="rounded-[8px] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[12px] leading-snug text-[var(--warning)]">{error}</p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
          {isLiveMode && onUseOfflineInstant ? (
            <button type="button" onClick={() => { onUseOfflineInstant(); onClose(); }} className="forma-press forma-ghost me-auto inline-flex h-8 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]">Use offline instant demo</button>
          ) : !isLiveMode && liveAvailable && onSwitchToLive ? (
            <button type="button" onClick={() => { onSwitchToLive(); onClose(); }} className="forma-press forma-ghost me-auto inline-flex h-8 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]">Switch back to Live</button>
          ) : null}
          {connected && onDisconnect ? (
            <button type="button" onClick={() => { onDisconnect(); onClose(); }} className="forma-press forma-ghost me-auto inline-flex h-8 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)]">
              Disconnect key
            </button>
          ) : null}
          <button
            type="button"
            onClick={requestClose}
            className="forma-press forma-ghost inline-flex h-8 items-center rounded-full px-3 text-[12px] font-medium text-[var(--fg-muted)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="forma-press inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--accent-fg)] disabled:opacity-60"
          >
            {submitting ? "Connecting…" : "Connect & stream live"}
          </button>
        </div>
      </form>
    </div>
  );
}
