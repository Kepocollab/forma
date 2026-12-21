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

function collectScopedState(code: string, state: Readonly<Record<string, unknown>>, scopeByCode: boolean): Record<string, unknown> {
  if (!scopeByCode) {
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

function resolveCreationTarget(creation: SavedCreation): { readonly compName?: string; readonly prefStateVar?: string } {
  if (creation.toolId) return { compName: componentNameForToolId(creation.toolId) };
  if (creation.kind !== "notebook") return {};
  const fromCode = /NotebookBoard\s*\([^\r\n]*(\$[A-Za-z_][A-Za-z0-9_]*)/.exec(creation.code)?.[1]
    ?? /^\s*(\$notebook\w*)\s*=/im.exec(creation.code)?.[1];
  if (fromCode) return { compName: "NotebookBoard", prefStateVar: fromCode };
  const fromState = Object.keys(creation.state).find((k) => /^\$?notebook\w*$/i.test(k));
  return { compName: "NotebookBoard", prefStateVar: fromState ? (fromState.startsWith("$") ? fromState : `$${fromState}`) : undefined };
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
  const { compName, prefStateVar } = resolveCreationTarget(existing);
  const isolatedCode = compName ? extractSingleToolProgram(trimmed, compName, prefStateVar) : trimmed;
  if (compName && !isolatedCode.includes(`${compName}(`)) return null;
  const scopedState = collectScopedState(isolatedCode, state, Boolean(existing.toolId || compName));
  const toolStateSnapshot = existing.toolId ? (loadLastToolState(existing.toolId) ?? existing.toolStateSnapshot) : undefined;
  const preview = buildCreationPreview({
    kind: existing.kind,
    ...(existing.toolId ? { toolId: existing.toolId } : {}),
    title: existing.title,
    code: isolatedCode,
    state: scopedState,
    ...(toolStateSnapshot !== undefined ? { toolStateSnapshot } : {}),
  });
  const saved = saveCreation({
    id: existing.id,
    kind: existing.kind,
    ...(existing.toolId ? { toolId: existing.toolId } : {}),
    title: existing.title,
    ink: existing.ink,
    code: isolatedCode,
    state: scopedState,
    ...(toolStateSnapshot !== undefined ? { toolStateSnapshot } : {}),
    preview,
  });
  return saved.refused ? null : saved.item;
}

function computeAutosaveSig(creation: SavedCreation, code: string, state: Readonly<Record<string, unknown>>): string {
  const trimmed = code.trim();
  const { compName, prefStateVar } = resolveCreationTarget(creation);
  const isolatedCode = compName ? extractSingleToolProgram(trimmed, compName, prefStateVar) : trimmed;
  const scopedState = collectScopedState(isolatedCode, state, Boolean(creation.toolId || compName));
  const snap = creation.toolId ? (loadLastToolState(creation.toolId) ?? creation.toolStateSnapshot) : undefined;
  return snapshotSignature(isolatedCode, scopedState, snap);
}

export interface PendingAutosaveSnapshot {
  readonly creation: SavedCreation;
  readonly code: string;
  readonly state: Readonly<Record<string, unknown>>;
}

export interface ReopenedAutosaveController {
  readonly getPending: () => PendingAutosaveSnapshot | null;
  readonly sync: (opts: { creation: SavedCreation | undefined; code: string; state: Readonly<Record<string, unknown>>; streaming: boolean }) => void;
  readonly flushNow: () => SavedCreation | null;
  readonly dispose: () => void;
}

/** Pure atomic autosave controller that captures immutable snapshots to avoid A→B and unmount ref races. */
export function createReopenedAutosaveController(
  persist: (input: AutosaveReopenedInput) => SavedCreation | null = autosaveReopenedCreation,
): ReopenedAutosaveController {
  let baselineId: string | null = null;
  let lastSavedSig = "";
  let pendingSnapshot: PendingAutosaveSnapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (timer !== null) { globalThis.clearTimeout(timer); timer = null; }
  };

  const flushNow = (): SavedCreation | null => {
    clearTimer();
    const snapshot = pendingSnapshot;
    if (!snapshot) return null;
    pendingSnapshot = null;
    const saved = persist({ creation: snapshot.creation, code: snapshot.code, state: snapshot.state });
    if (saved && baselineId === saved.id) {
      lastSavedSig = snapshotSignature(saved.code, { ...saved.state }, saved.toolStateSnapshot);
    }
    return saved;
  };

  const sync: ReopenedAutosaveController["sync"] = ({ creation, code, state, streaming }) => {
    if (!creation) {
      flushNow();
      baselineId = null;
      lastSavedSig = "";
      return;
    }
    if (baselineId !== creation.id) {
      flushNow();
      if (!streaming && code.trim()) {
        baselineId = creation.id;
        lastSavedSig = computeAutosaveSig(creation, code, state);
        pendingSnapshot = null;
      }
      return;
    }
    if (streaming || !code.trim()) return;
    const sig = computeAutosaveSig(creation, code, state);
    if (sig === lastSavedSig) { clearTimer(); pendingSnapshot = null; return; }
    pendingSnapshot = { creation, code, state: { ...state } };
    clearTimer();
    timer = globalThis.setTimeout(() => { timer = null; flushNow(); }, REOPENED_AUTOSAVE_DEBOUNCE_MS);
  };

  return { getPending: () => pendingSnapshot, sync, flushNow, dispose: () => { flushNow(); } };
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
export function useReopenedCreationAutosave({ creation, code, state, streaming }: UseReopenedCreationAutosaveOpts): void {
  const controllerRef = useRef<ReopenedAutosaveController | null>(null);
  if (controllerRef.current === null) controllerRef.current = createReopenedAutosaveController();

  useEffect(() => {
    const controller = controllerRef.current!;
    const onHide = () => { controller.flushNow(); };
    const onVis = () => { if (typeof document !== "undefined" && document.hidden) controller.flushNow(); };
    if (typeof window !== "undefined") window.addEventListener("pagehide", onHide);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("pagehide", onHide);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
      controller.flushNow();
    };
  }, [creation?.id]);

  useEffect(() => {
    controllerRef.current!.sync({ creation, code, state, streaming });
  }, [creation, code, state, streaming]);
}
