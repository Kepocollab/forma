import { useEffect, useRef, useState, type JSX } from "react";
import type { FormEvent, ClipboardEvent as ReactClipboardEvent, RefObject } from "react";
import { ArrowUp } from "lucide-react";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import { SourceAttachButton, SourceComposerBar } from "@/components/context";
import { subscribeLassoEvents } from "@/desktop/lasso/lassoEvents";
import { ApiKeyOnboarding } from "./ApiKeyOnboarding";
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
  persistent?: boolean;
  placeholder?: string;
}

type MorphPhase = "closed" | "opening" | "open" | "closing";

const OPEN_MS = 340;
const CLOSE_MS = 220;
const FOCUS_DELAY_MS = 120;

function reducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  persistent = false,
  placeholder,
}: LiquidPromptMorphProps): JSX.Element {
  const fr = lang === "fr";
  const [phase, setPhase] = useState<MorphPhase>(open ? "open" : "closed");
  const [multiline, setMultiline] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open || persistent) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-testid="forma-companion-orb"], [data-testid="desktop-companion-orb"], [data-testid="source-attach-menu"], [data-testid="source-bubble-preview"], [data-testid="native-paste-layer"]')) return;
      closeRef.current();
    };
    const onBlur = () => {
      if (isStreaming || prompt.trim() || document.documentElement.dataset.formaFilePicker === "1") return;
      if (document.querySelector('[data-testid="source-attach-menu"], [data-testid="native-paste-layer"]')) return;
      closeRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (
        document.querySelector(
          '[data-testid="source-attach-menu"], [data-testid="native-paste-layer"], .fs-popup:not([data-closing="true"]), .av-size:not([data-closing="true"]), [role="dialog"]:not([data-closing="true"])',
        )
      ) {
        return;
      }
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, persistent, isStreaming, prompt]);

  useEffect(() => {
    if (!open) return;
    const dismissForLasso = () => {
      inputRef.current?.blur();
      if (!persistent) closeRef.current();
    };
    return subscribeLassoEvents({
      onArm: dismissForLasso,
      onArmedChange: (detail) => {
        if (detail.armed) dismissForLasso();
      },
    });
  }, [open, persistent, inputRef]);

  // Keep the bar mounted through the closing fade, then unmount/inert.
  useEffect(() => {
    const calm = reducedMotion();
    if (open) {
      if (calm) {
        setPhase("open");
        inputRef.current?.focus({ preventScroll: true });
        return;
      }
      setPhase((prev) => (prev === "open" ? "open" : "opening"));
      const focusTimer = window.setTimeout(
        () => inputRef.current?.focus({ preventScroll: true }),
        FOCUS_DELAY_MS,
      );
      const settleTimer = window.setTimeout(() => setPhase("open"), OPEN_MS);
      return () => {
        window.clearTimeout(focusTimer);
        window.clearTimeout(settleTimer);
      };
    }
    inputRef.current?.blur();
    if (calm) {
      setPhase("closed");
      return;
    }
    setPhase((prev) => (prev === "closed" ? "closed" : "closing"));
    const closeTimer = window.setTimeout(() => setPhase("closed"), CLOSE_MS);
    return () => window.clearTimeout(closeTimer);
  }, [open, inputRef]);

  const onboardingWanted = showApiPrompt && !open && phase === "closed";

  useEffect(() => {
    if (!open || !prompt) {
      setMultiline(false);
      return;
    }
    if (prompt.includes("\n")) {
      setMultiline(true);
      return;
    }
    const field = inputRef.current;
    if (!field) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      setMultiline(field.scrollHeight > 48);
    };
    const schedule = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(measure);
    };
    schedule();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(field);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [open, prompt, inputRef]);

  const composer = sourceSlot?.composer;
  const hasSources = Boolean(
    composer && (composer.sources.length > 0 || composer.excerpts.length > 0),
  );
  const active = open || phase !== "closed";
  const visualPhase = open && phase === "closed" ? "opening" : phase;
  const sending = isStreaming || !canSend;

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
          {composer && (
            <div className="forma-lq-sources">
              <SourceComposerBar {...composer} isHome />
            </div>
          )}
          <div className="forma-lq-bar-wrap">
            <form
              className="forma-lq-bar"
              data-multiline={multiline ? "true" : "false"}
              onSubmit={onSubmit}
              aria-label={fr ? "Invite de TRAIT" : "TRAIT prompt"}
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
                ref={inputRef} data-testid="forma-home-input" className="forma-lq-input forma-field-flat" rows={1} maxLength={2000}
                value={prompt} disabled={isStreaming} enterKeyHint="send" autoComplete="off" spellCheck={false}
                placeholder={placeholder ?? (fr ? "Demander…" : "Ask…")} aria-label={fr ? "Demander à TRAIT" : "Ask TRAIT"}
                onChange={(event) => onPromptChange(event.target.value)} onPaste={onPaste}
                onKeyDown={(event) => {
                  if (event.key === "Escape") { event.preventDefault(); if (persistent) event.currentTarget.blur(); else onClose(); return; }
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit" data-testid="forma-home-send-orb" className="forma-lq-send"
                data-has-text={canSend ? "true" : "false"} disabled={sending}
                aria-busy={isStreaming || undefined}
                aria-label={fr ? "Envoyer l’invite" : "Send prompt"}
              >
                <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      )}

      <ApiKeyOnboarding visible={onboardingWanted} lang={lang} onOpenConnect={onOpenConnectModal} />
    </div>
  );
}
