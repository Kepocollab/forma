import { useEffect, useId, useRef, useState, type JSX } from "react";
import type { FormEvent, ClipboardEvent as ReactClipboardEvent, RefObject } from "react";
import { ArrowUp } from "lucide-react";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import { SourceAttachButton, SourceComposerBar } from "@/components/context";
import "@/styles/companion.css";

export interface LiquidPromptMorphProps {
  open: boolean;
  onClose: () => void;
  prompt: string;
  onPromptChange: (next: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onPaste: (event: ReactClipboardEvent<HTMLTextAreaElement>) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  isStreaming: boolean;
  canSend: boolean;
  lang: "fr" | "en";
  sourceSlot?: HomeSourceProps;
  showApiPrompt: boolean;
  onOpenConnectModal: () => void;
  onDismissApiPrompt: () => void;
  onQuickApiKey?: (apiKey: string) => Promise<void> | void;
}

type MorphPhase = "closed" | "opening" | "open" | "closing";

const OPEN_MS = 340;
const CLOSE_MS = 220;
const FOCUS_DELAY_MS = 120;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function LiquidPromptMorph({
  open,
  onClose,
  prompt,
  onPromptChange,
  onSubmit,
  onPaste,
  inputRef,
  isStreaming,
  canSend,
  lang,
  sourceSlot,
  showApiPrompt,
  onOpenConnectModal,
  onDismissApiPrompt,
  onQuickApiKey,
}: LiquidPromptMorphProps): JSX.Element {
  const fr = lang === "fr";
  const [phase, setPhase] = useState<MorphPhase>(open ? "open" : "closed");
  const [multiline, setMultiline] = useState(false);
  const [bubbleReady, setBubbleReady] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bubbleTitle = useId();
  const keyInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-testid="forma-companion-orb"], [data-testid="desktop-companion-orb"], [data-testid="source-attach-menu"], [data-testid="source-bubble-preview"], [data-testid="native-paste-layer"]')) return;
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  // Keep the bar mounted through the closing fade, then unmount/inert.
  useEffect(() => {
    const calm = reducedMotion();
    if (open) {
      setPhase((prev) => (prev === "open" ? "open" : "opening"));
      const focusTimer = window.setTimeout(
        () => inputRef.current?.focus({ preventScroll: true }),
        calm ? 0 : FOCUS_DELAY_MS,
      );
      const settleTimer = window.setTimeout(() => setPhase("open"), calm ? 0 : OPEN_MS);
      return () => {
        window.clearTimeout(focusTimer);
        window.clearTimeout(settleTimer);
      };
    }
    setPhase((prev) => (prev === "closed" ? "closed" : "closing"));
    inputRef.current?.blur();
    const closeTimer = window.setTimeout(() => setPhase("closed"), calm ? 0 : CLOSE_MS);
    return () => window.clearTimeout(closeTimer);
  }, [open, inputRef]);

  // The onboarding droplet waits for the orb's entrance spin + wink to land.
  useEffect(() => {
    const timer = window.setTimeout(() => setBubbleReady(true), reducedMotion() ? 0 : 760);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!error) return;
    keyInputRef.current?.focus({ preventScroll: true });
  }, [error]);

  useEffect(() => {
    if (!open || !prompt) {
      setMultiline(false);
      return;
    }
    if (prompt.includes("\n")) {
      setMultiline(true);
      return;
    }
    if (prompt.length < 36) {
      setMultiline(false);
      return;
    }
    const field = inputRef.current;
    if (field) setMultiline(field.scrollHeight > 48);
  }, [open, prompt, inputRef]);

  const composer = sourceSlot?.composer;
  const hasSources = Boolean(
    composer && (composer.sources.length > 0 || composer.excerpts.length > 0),
  );
  const active = open || phase !== "closed";
  const visualPhase = open && phase === "closed" ? "opening" : phase;
  const bubble = showApiPrompt && !open && phase === "closed" && bubbleReady;
  const sending = isStreaming || !canSend;

  async function submitApiKey(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!onQuickApiKey || busy) return;
    const value = apiKey.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      await onQuickApiKey(value);
      setApiKey("");
    } catch {
      setError(fr ? "Clé refusée. Vérifie-la et réessaie." : "Key rejected. Check it and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className="forma-lq"
      data-phase={visualPhase}
      data-open={open ? "true" : "false"}
      data-has-sources={hasSources ? "true" : "false"}
    >
      {active && (
        <div className="forma-lq-dock">
          {hasSources && composer && (
            <div className="forma-lq-sources">
              <SourceComposerBar {...composer} isHome />
            </div>
          )}
          <div className="forma-lq-bar-wrap">
            <form
              className="forma-lq-bar"
              data-multiline={multiline ? "true" : "false"}
              onSubmit={onSubmit}
              aria-label={fr ? "Invite de Forma" : "Forma prompt"}
              aria-busy={isStreaming}
              inert={phase === "closing" || phase === "closed" ? true : undefined}
            >
              {sourceSlot && (
                <SourceAttachButton
                  lang={lang}
                  isHome
                  onAddFiles={sourceSlot.composer.onAddFiles}
                  onOpenPasteModal={sourceSlot.composer.onOpenPasteModal}
                  onOpenWorkspaceMention={sourceSlot.composer.onOpenWorkspaceMention}
                  onTrySampleBrief={sourceSlot.composer.onTrySampleBrief}
                />
              )}
              <textarea
                ref={inputRef} data-testid="forma-home-input" className="forma-lq-input" rows={1} maxLength={2000}
                value={prompt} disabled={isStreaming} enterKeyHint="send" autoComplete="off" spellCheck={false}
                placeholder={fr ? "Demander…" : "Ask…"} aria-label={fr ? "Demander à Forma" : "Ask Forma"}
                onChange={(event) => onPromptChange(event.target.value)} onPaste={onPaste}
                onKeyDown={(event) => {
                  if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit" data-testid="forma-home-send-orb" className="forma-lq-send"
                data-has-text={canSend ? "true" : "false"} disabled={sending}
                aria-label={fr ? "Envoyer l’invite" : "Send prompt"}
              >
                <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      )}

      {bubble && (
        <form
          className="forma-lq-bubble"
          data-testid="forma-api-bubble"
          onSubmit={onQuickApiKey ? submitApiKey : (event) => event.preventDefault()}
          aria-labelledby={bubbleTitle}
        >
          <p className="forma-lq-bubble-line" id={bubbleTitle}>
            {fr ? "Ajoute une clé API pour activer Forma." : "Add an API key to turn Forma on."}
          </p>
          {onQuickApiKey ? (
            <div className="forma-lq-bubble-row">
              <input
                ref={keyInputRef} className="forma-lq-key" data-testid="forma-api-key-input" type="password"
                value={apiKey} placeholder={fr ? "Clé API" : "API key"} aria-label={fr ? "Clé API" : "API key"}
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  if (error) setError(null);
                }}
              />
              <button
                type="submit" className="forma-lq-provider" data-testid="forma-api-key-submit"
                data-busy={busy ? "true" : "false"} disabled={busy || apiKey.trim().length === 0}
              >
                {fr ? "Activer" : "Wake"}
              </button>
            </div>
          ) : (
            <div className="forma-lq-bubble-row">
              <button type="button" className="forma-lq-provider" data-testid="forma-api-provider" onClick={onOpenConnectModal}>
                {fr ? "Choisir un fournisseur" : "Choose provider"}
              </button>
            </div>
          )}
          <div className="forma-lq-bubble-links">
            {onQuickApiKey && (
              <button type="button" className="forma-lq-ghost" onClick={onOpenConnectModal}>
                {fr ? "Choisir un fournisseur" : "Choose provider"}
              </button>
            )}
            <button type="button" className="forma-lq-ghost" data-testid="forma-api-local" onClick={onDismissApiPrompt}>
              {fr ? "Continuer sans clé" : "Continue without a key"}
            </button>
          </div>
          {error && <p className="forma-lq-error" role="alert">{error}</p>}
        </form>
      )}
    </div>
  );
}
