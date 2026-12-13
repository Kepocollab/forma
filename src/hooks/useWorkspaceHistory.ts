import { useEffect, useRef, useState } from "react";

/** One restorable workspace moment: program, live `$state` and patch count. */
export interface HistorySnapshot {
  title?: string;
  code: string;
  state: Record<string, unknown>;
  patchCount: number;
  contextRevision?: number;
}

interface WorkspaceHistory {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
}

interface PendingDrag {
  workspaceId: string;
  snapshot: HistorySnapshot;
  timer: number;
}

const MAX_ENTRIES = 30;
const MAX_WORKSPACES = 10;
const DRAG_SETTLE_MS = 350;

function cloneSnapshot(snapshot: HistorySnapshot): HistorySnapshot {
  return {
    ...(snapshot.title !== undefined ? { title:snapshot.title } : {}),
    code: snapshot.code,
    state: { ...snapshot.state },
    patchCount: snapshot.patchCount,
    ...(snapshot.contextRevision !== undefined ? { contextRevision: snapshot.contextRevision } : {}),
  };
}

function sameState(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a === b) return true;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    const av = a[key], bv = b[key];
    if (av !== bv) {
      if (typeof av !== "object" || av === null || typeof bv !== "object" || bv === null) return false;
      if (JSON.stringify(av) !== JSON.stringify(bv)) return false;
    }
  }
  return true;
}

function sameSnapshot(a: HistorySnapshot, b: HistorySnapshot): boolean {
  return a.title === b.title && a.code === b.code && a.patchCount === b.patchCount && a.contextRevision === b.contextRevision && sameState(a.state, b.state);
}

function pushCapped(stack: HistorySnapshot[], snapshot: HistorySnapshot): void {
  const top = stack[stack.length - 1];
  if (top && sameSnapshot(top, snapshot)) return;
  stack.push(cloneSnapshot(snapshot));
  if (stack.length > MAX_ENTRIES) stack.splice(0, stack.length - MAX_ENTRIES);
}

/**
 * Per-workspace undo/redo stacks kept strictly in refs so a 120 Hz slider
 * drag never re-renders React. Drag bursts are captured BEFORE the first
 * tick and pushed once, ~350 ms after the burst settles, as a single clean
 * undo step. Discrete patches record immediately. A tiny version counter
 * (bumped only on push/pop/flush, never per tick) keeps canUndo/canRedo
 * reactive for the shell.
 */
export function useWorkspaceHistory() {
  const stacksRef = useRef(new Map<string, WorkspaceHistory>());
  const pendingRef = useRef<PendingDrag | null>(null);
  const [, setVersion] = useState(0);
  const bump = (): void => setVersion((value) => value + 1);

  function stackFor(workspaceId: string): WorkspaceHistory {
    let stack = stacksRef.current.get(workspaceId);
    if (stack) {
      // Refresh LRU insertion order on access.
      stacksRef.current.delete(workspaceId);
      stacksRef.current.set(workspaceId, stack);
      return stack;
    }
    stack = { past: [], future: [] };
    stacksRef.current.set(workspaceId, stack);
    while (stacksRef.current.size > MAX_WORKSPACES) {
      const oldest = stacksRef.current.keys().next().value;
      if (oldest === undefined || oldest === workspaceId) break;
      stacksRef.current.delete(oldest);
    }
    return stack;
  }

  function cancelPending(): void {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingRef.current = null;
  }

  /** Pushes a settled drag burst onto its workspace past stack (one step). */
  function flushPending(): void {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    window.clearTimeout(pending.timer);
    const stack = stackFor(pending.workspaceId);
    pushCapped(stack.past, pending.snapshot);
    stack.future = [];
    bump();
  }

  /** Records the pre-change moment for a discrete patch (`mergeStatements`). */
  function recordBeforeChange(workspaceId: string, snapshot: HistorySnapshot): void {
    if (!workspaceId || snapshot.code.length === 0) return;
    flushPending();
    const stack = stackFor(workspaceId);
    pushCapped(stack.past, snapshot);
    stack.future = [];
    bump();
  }

  /**
   * Schedules a `$state` drag burst: `snapshot` is the moment BEFORE the
   * burst. Repeat ticks only reset the settle timer and keep the original
   * pre-drag snapshot, so one drag creates exactly one undo step.
   */
  function scheduleDragSnapshot(workspaceId: string, snapshot: HistorySnapshot): void {
    if (!workspaceId || snapshot.code.length === 0) return;
    if (pendingRef.current && pendingRef.current.workspaceId !== workspaceId) flushPending();
    const pending = pendingRef.current;
    const stack = stackFor(workspaceId);
    const invalidatedRedo = stack.future.length > 0;
    if (invalidatedRedo) stack.future = [];
    const firstSnapshot = pending ? pending.snapshot : cloneSnapshot(snapshot);
    if (pending) window.clearTimeout(pending.timer);
    const timer = window.setTimeout(() => flushPending(), DRAG_SETTLE_MS);
    pendingRef.current = { workspaceId, snapshot: firstSnapshot, timer };
    if (invalidatedRedo) bump();
  }

  function undo(workspaceId: string, current: HistorySnapshot): HistorySnapshot | null {
    if (!workspaceId) return null;
    flushPending();
    const stack = stackFor(workspaceId);
    const target = stack.past.pop();
    if (!target) return null;
    pushCapped(stack.future, current);
    bump();
    return target;
  }

  function redo(workspaceId: string, current: HistorySnapshot): HistorySnapshot | null {
    if (!workspaceId || pendingRef.current?.workspaceId === workspaceId) return null;
    const stack = stackFor(workspaceId);
    const target = stack.future.pop();
    if (!target) return null;
    pushCapped(stack.past, current);
    bump();
    return target;
  }

  function canUndo(workspaceId: string): boolean {
    if (pendingRef.current?.workspaceId === workspaceId) return true;
    return (stacksRef.current.get(workspaceId)?.past.length ?? 0) > 0;
  }

  function canRedo(workspaceId: string): boolean {
    return (stacksRef.current.get(workspaceId)?.future.length ?? 0) > 0;
  }

  function clear(workspaceId: string): void {
    if (pendingRef.current?.workspaceId === workspaceId) cancelPending();
    if (stacksRef.current.delete(workspaceId)) bump();
  }

  function peekPrevious(workspaceId: string): HistorySnapshot | null {
    if (!workspaceId) return null;
    if (pendingRef.current?.workspaceId === workspaceId) return pendingRef.current.snapshot;
    const past = stacksRef.current.get(workspaceId)?.past;
    return past && past.length > 0 ? past[past.length - 1] ?? null : null;
  }

  useEffect(() => cancelPending, []);

  return { recordBeforeChange, scheduleDragSnapshot, flushPending, undo, redo, canUndo, canRedo, peekPrevious, clear };
}
