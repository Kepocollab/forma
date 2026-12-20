/* Shared Copy -> Check GPU icon morph helper for Maison tools (1200ms feedback with cleanup). */
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { Check, Copy } from "lucide-react";

export interface CopyFeedbackState {
  readonly copied: boolean;
  readonly triggerCopy: () => void;
  readonly resetCopy: () => void;
}

export function useCopyFeedback(durationMs = 1200): CopyFeedbackState {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);

  const resetCopy = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
    setCopied(false);
  }, []);

  const triggerCopy = useCallback(() => {
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0;
      setCopied(false);
    }, durationMs);
  }, [durationMs]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  return { copied, triggerCopy, resetCopy };
}

export function CopyMorphIcon(): JSX.Element {
  return (
    <span className="forma-copy-icon" aria-hidden="true">
      <Copy size={12} strokeWidth={1.85} className="forma-copy-glyph" aria-hidden="true" />
      <Check size={12} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
    </span>
  );
}
