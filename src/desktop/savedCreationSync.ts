/* Debounced silent autosave for reopened SavedCreations so Slow Burn edits survive a 2nd reload. */
import { useEffect, useRef } from "react";
import { loadLastToolState } from "@/openui/components/outils/cadre/outilBudgetStore";
import { buildCreationPreview, extractSingleToolProgram } from "@/storage/creationPreview";
import { getSavedCreationById, saveCreation, type SavedCreation } from "@/storage/savedCreations";
import { componentNameForToolId } from "./creationsBridge";

export const REOPENED_AUTOSAVE_DEBOUNCE_MS = 600;

function unwrapStateVal(raw: unknown): unknown {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw
    ? (raw as { value: unknown }).value
    : raw;
}

function hasNonEmptyState(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  return value !== undefined && value !== null;
}

function collectScopedState(code: string, state: Readonly<Record<string, unknown>>, toolId?: string): Record<string, unknown> {
  if (!toolId) {
    const next: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(state)) next[key] = unwrapStateVal(raw);
    return next;
  }
  const scoped: Record<string, unknown> = {};
  const seen = new Set<string>();
  const re = /\$([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null = re.exec(code);
  while (match) {
    const name = match[1]!;
    if (!seen.has(name)) {
      seen.add(name);
      const bare = unwrapStateVal(state[name]), dollar = unwrapStateVal(state[`$${name}`]);
      if (hasNonEmptyState(dollar)) scoped[`$${name}`] = dollar;
      else if (hasNonEmptyState(bare)) scoped[`$${name}`] = bare;
      else if (dollar !== undefined) scoped[`$${name}`] = dollar;
      else if (bare !== undefined) scoped[`$${name}`] = bare;
    }
    match = re.exec(code);
  }
  return scoped;
}

function snapshotSignature(code: string, state: Record<string, unknown>, toolSnapshot: unknown): string {
  try {
    return JSON.stringify({ code, state, toolSnapshot });
  } catch {
    return `${code.length}:${Object.keys(state).length}`;
  }
}

export interface AutosaveReopenedInput {
  readonly creation: SavedCreation;
  readonly code: string;
  readonly state: Readonly<Record<string, unknown>>;
}

/** Persists live edits on an already-saved creation into the same SavedCreation.id without toast/fly noise. */
export function autosaveReopenedCreation({ creation, code, state }: AutosaveReopenedInput): SavedCreation | null {
  const existing = getSavedCreationById(creation.id);
  if (!existing) return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  const compName = existing.toolId ? componentNameForToolId(existing.toolId) : undefined;
  const isolatedCode = compName ? extractSingleToolProgram(trimmed, compName) : trimmed;
  if (compName && !isolatedCode.includes(`${compName}(`)) return null;
  const scopedState = collectScopedState(isolatedCode, state, existing.toolId);
  const toolStateSnapshot = existing.toolId ? (loadLastToolState(existing.toolId) ?? existing.toolStateSnapshot) : undefined;
  const preview = buildCreationPreview({
    kind: existing.kind,
    ...(existing.toolId ? { toolId: existing.toolId } : {}),
    title: existing.title,
    code: isolatedCode,
    state: scopedState,
    ...(toolStateSnapshot !== undefined ? { toolStateSnapshot } : {}),
  });
  return saveCreation({
    id: existing.id,
    kind: existing.kind,
    ...(existing.toolId ? { toolId: existing.toolId } : {}),
    title: existing.title,
    ink: existing.ink,
    code: isolatedCode,
    state: scopedState,
    ...(toolStateSnapshot !== undefined ? { toolStateSnapshot } : {}),
    preview,
  }).item;
}

export interface UseReopenedCreationAutosaveOpts {
  readonly creation: SavedCreation | undefined;
  readonly code: string;
  readonly state: Readonly<Record<string, unknown>>;
  readonly streaming: boolean;
  readonly codeRef: { current: string };
  readonly stateRef: { current: Record<string, unknown> };
}

/** Debounces autosave (~600 ms) while a reopened SavedCreation is edited and flushes pending edits on unload/close. */
export function useReopenedCreationAutosave({
  creation, code, state, streaming, codeRef, stateRef,
}: UseReopenedCreationAutosaveOpts): void {
  const creationRef = useRef<SavedCreation | undefined>(creation);
  creationRef.current = creation;
  const baselineIdRef = useRef<string | null>(null);
  const lastSavedSigRef = useRef<string>("");
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current !== null) { globalThis.clearTimeout(timerRef.current); timerRef.current = null; }
    };
    const flushNow = () => {
      clearPending();
      const target = creationRef.current;
      if (!pendingRef.current || !target) return;
      pendingRef.current = false;
      const curCode = codeRef.current;
      const curState = stateRef.current;
      const saved = autosaveReopenedCreation({ creation: target, code: curCode, state: curState });
      if (saved) {
        lastSavedSigRef.current = snapshotSignature(saved.code, { ...saved.state }, saved.toolStateSnapshot);
      }
    };
    const onHide = () => flushNow();
    const onVis = () => { if (typeof document !== "undefined" && document.hidden) flushNow(); };
    if (typeof window !== "undefined") window.addEventListener("pagehide", onHide);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("pagehide", onHide);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
      flushNow();
    };
  }, [creation?.id, codeRef, stateRef]);

  useEffect(() => {
    if (!creation || streaming || !code.trim()) return;
    const compName = creation.toolId ? componentNameForToolId(creation.toolId) : undefined;
    const isolatedCode = compName ? extractSingleToolProgram(code.trim(), compName) : code.trim();
    const scopedState = collectScopedState(isolatedCode, state, creation.toolId);
    const snap = creation.toolId ? (loadLastToolState(creation.toolId) ?? creation.toolStateSnapshot) : undefined;
    const sig = snapshotSignature(isolatedCode, scopedState, snap);
    if (baselineIdRef.current !== creation.id) {
      baselineIdRef.current = creation.id;
      lastSavedSigRef.current = sig;
      pendingRef.current = false;
      return;
    }
    if (sig === lastSavedSigRef.current) return;
    pendingRef.current = true;
    if (timerRef.current !== null) globalThis.clearTimeout(timerRef.current);
    timerRef.current = globalThis.setTimeout(() => {
      timerRef.current = null;
      if (!pendingRef.current) return;
      pendingRef.current = false;
      const saved = autosaveReopenedCreation({ creation, code: codeRef.current, state: stateRef.current });
      if (saved) {
        lastSavedSigRef.current = snapshotSignature(saved.code, { ...saved.state }, saved.toolStateSnapshot);
      }
    }, REOPENED_AUTOSAVE_DEBOUNCE_MS);
  }, [creation, code, state, streaming, codeRef, stateRef]);
}
