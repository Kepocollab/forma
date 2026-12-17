/* Shared React hooks & roll animation helper for the 5 Argent OpenUI tools. */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { saveLastToolState } from "../cadre/outilBudgetStore";
import type { OutilFrameProps } from "../cadre/OutilFrame";
import { EASE, anim } from "../cadre/outilKit";
import { resolveArgentState } from "./argentParsers";

export type OutlinedFrameProps = Omit<OutilFrameProps, "children">;

/** Plays the GPU vertical roll transition whenever a displayed numeric value changes. */
export function useAnimatedRoll(
  ref: RefObject<HTMLElement | null>,
  displayText: string,
  numericVal: number,
): void {
  const prevRef = useRef<{ text: string; val: number } | null>(null);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { text: displayText, val: numericVal };
    if (!prev || prev.text === displayText) return;
    const up = Number.isFinite(prev.val) && Number.isFinite(numericVal) ? numericVal >= prev.val : true;
    anim(
      ref.current,
      [
        { transform: `translateY(${up ? 42 : -42}%)`, opacity: 0 },
        { transform: "translateY(0)", opacity: 1 },
      ],
      { duration: 240, easing: EASE.tactile },
    );
  }, [ref, displayText, numericVal]);
}

interface StateFieldHandle {
  readonly value: unknown;
  readonly setValue: (next: string) => void;
}

/**
 * Shared state hook for Argent tools:
 * - Hydrates from `$state` JSON (surviving reload & post-mount Renderer hydration)
 * - Falls back to matching `loadLastToolState(toolId)`
 * - Updates cleanly during progressive OpenUI streaming when `$state` is still blank.
 */
export function useArgentToolState<T>(
  toolId: string,
  propsSig: string,
  field: StateFieldHandle,
  readOnly: boolean,
  validate: (raw: unknown) => T | null,
  fallback: () => T,
  persistSig: string = propsSig,
): readonly [T, (next: T) => void] {
  const [model, setModel] = useState<T>(() =>
    resolveArgentState(field.value, propsSig, toolId, validate, fallback),
  );
  const lastJsonRef = useRef<string>("");
  const lastSigRef = useRef<string>(propsSig);

  useEffect(() => {
    const raw = field.value;
    if (typeof raw === "string" && raw.trim().startsWith("{")) {
      if (raw !== lastJsonRef.current) {
        try {
          const parsed = validate(JSON.parse(raw));
          if (parsed) {
            lastJsonRef.current = raw;
            setModel(parsed);
          }
        } catch { /* ignore invalid JSON */ }
      }
      lastSigRef.current = propsSig;
      return;
    }
    if (propsSig !== lastSigRef.current) {
      lastSigRef.current = propsSig;
      setModel(resolveArgentState(raw, propsSig, toolId, validate, fallback));
    }
  }, [field.value, propsSig, toolId, validate, fallback]);

  const commit = useCallback(
    (next: T) => {
      if (readOnly) return;
      const json = JSON.stringify(next);
      lastJsonRef.current = json;
      setModel(next);
      field.setValue(json);
      saveLastToolState(toolId, { sig: persistSig, data: next });
    },
    [readOnly, field, toolId, persistSig],
  );

  return [model, commit] as const;
}
