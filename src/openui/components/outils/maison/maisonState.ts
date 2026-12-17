/* Shared state hydration & persistence hook for the 5 Maison OpenUI tools. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useIsStreaming } from "@openuidev/react-lang";
import { loadLastToolState, saveLastToolState } from "../cadre";

export interface StateFieldHandle<T = string> {
  readonly value: T | undefined;
  readonly setValue: (next: T) => void;
}

interface PersistedEnvelope<T> {
  readonly v: 1;
  readonly seedKey: string;
  readonly data: T;
}

function parseEnvelope<T>(raw: unknown): PersistedEnvelope<T> | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<PersistedEnvelope<T>>;
    if (parsed && parsed.v === 1 && "data" in parsed && parsed.data !== undefined) {
      return { v: 1, seedKey: typeof parsed.seedKey === "string" ? parsed.seedKey : "", data: parsed.data as T };
    }
  } catch {
    /* ignore malformed $state JSON */
  }
  return null;
}

export function useMaisonState<T>(opts: {
  readonly toolId: string;
  readonly field: StateFieldHandle<string>;
  readonly seedKey: string;
  readonly hasExplicitSeed: boolean;
  readonly buildFromProps: () => T;
}): readonly [T, (next: T) => void] {
  const { toolId, field, seedKey, hasExplicitSeed, buildFromProps } = opts;
  const streaming = useIsStreaming();
  const editedRef = useRef(false);
  const lastWrittenRef = useRef<string | null>(null);
  const hydratedStorageRef = useRef(!streaming);

  const loadSaved = useCallback((): T | null => {
    const saved = loadLastToolState<PersistedEnvelope<T>>(toolId);
    if (!saved || saved.v !== 1 || saved.data === undefined) return null;
    if (!hasExplicitSeed || saved.seedKey === seedKey) return saved.data;
    return null;
  }, [toolId, hasExplicitSeed, seedKey]);

  const resolveInitial = (): T => {
    const fromField = parseEnvelope<T>(field.value);
    if (fromField) return fromField.data;
    if (!streaming) {
      const restored = loadSaved();
      if (restored !== null) return restored;
    }
    return buildFromProps();
  };

  const [state, setState] = useState<T>(resolveInitial);
  const prevSeedRef = useRef(seedKey);

  useEffect(() => {
    const fromField = parseEnvelope<T>(field.value);
    if (fromField && field.value !== lastWrittenRef.current) {
      lastWrittenRef.current = field.value ?? null;
      editedRef.current = true;
      setState(fromField.data);
      return;
    }
    if (!streaming && !hydratedStorageRef.current) {
      hydratedStorageRef.current = true;
      if (!editedRef.current && !fromField) {
        const restored = loadSaved();
        if (restored !== null) {
          prevSeedRef.current = seedKey;
          setState(restored);
          return;
        }
      }
    }
    if (!editedRef.current && prevSeedRef.current !== seedKey) {
      prevSeedRef.current = seedKey;
      const restored = !streaming ? loadSaved() : null;
      setState(restored !== null ? restored : buildFromProps());
    }
  }, [field.value, seedKey, streaming, loadSaved, buildFromProps]);

  const commit = useCallback(
    (next: T) => {
      editedRef.current = true;
      setState(next);
      const envelope: PersistedEnvelope<T> = { v: 1, seedKey, data: next };
      const json = JSON.stringify(envelope);
      lastWrittenRef.current = json;
      field.setValue(json);
      saveLastToolState(toolId, envelope);
    },
    [field, seedKey, toolId],
  );

  return [state, commit] as const;
}
