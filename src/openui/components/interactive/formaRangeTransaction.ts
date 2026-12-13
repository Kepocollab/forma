type Snapshot = Record<string, unknown>;
type Publish = (snapshot: Snapshot) => void;

export interface RangeTransaction {
  preview: (value: number) => void;
  commit: () => void;
  cancel: () => void;
  abandon: () => void;
}

export interface RangeTransactionOptions {
  owner: string;
  key: string;
  startValue: number;
  write: (value: number) => void;
  invalidate: (value: number | null) => void;
}

interface Gesture {
  readonly options: RangeTransactionOptions;
  phase: "idle" | "preview" | "cancel";
  value: number;
  pending: Set<number>;
  latest?: { snapshot: Snapshot; publish: Publish };
}

const gestures = new Map<string, Gesture>();

function readNumericField(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (raw && typeof raw === "object" && "value" in raw) {
    const inner = (raw as { value?: unknown }).value;
    if (typeof inner === "number" && Number.isFinite(inner)) return inner;
  }
  return null;
}

function consumePendingEcho(pending: Set<number>, num: number): void {
  for (const item of pending) {
    pending.delete(item);
    if (Object.is(item, num)) break;
  }
}

export function hasActiveRangeGesture(owner: string): boolean {
  return Boolean(owner && gestures.has(owner));
}

/** One active pointer gesture per real workspace; the SDK sees drafts, storage never does. */
export function beginRangeTransaction(options: RangeTransactionOptions): RangeTransaction | null {
  const { owner, key, startValue, write } = options;
  if (!owner || !/^\$[A-Za-z_]\w*$/u.test(key) || !Number.isFinite(startValue) || gestures.has(owner)) return null;
  const gesture: Gesture = { options, phase: "idle", value: startValue, pending: new Set() };
  gestures.set(owner, gesture);
  const owns = () => gestures.get(owner) === gesture;
  const remove = () => { if (owns()) gestures.delete(owner); };
  return {
    preview(value) {
      if (!owns() || Object.is(gesture.value, value) || !Number.isFinite(value)) return;
      gesture.pending.add(value);
      gesture.phase = "preview";
      try { write(value); }
      finally { gesture.phase = "idle"; }
    },
    commit() {
      if (!owns()) return;
      remove();
      if (gesture.latest && !Object.is(gesture.value, startValue)) {
        gesture.latest.publish(gesture.latest.snapshot);
      }
    },
    cancel() {
      if (!owns()) return;
      gesture.phase = "cancel";
      try { if (!Object.is(gesture.value, startValue)) write(startValue); }
      finally { remove(); }
    },
    abandon: remove,
  };
}

/**
 * Projection used only at the persistence boundary, after verifying the owning workspace.
 * Async React onStateUpdate echoes from our own preview() writes stay isolated in the active
 * gesture and never trigger invalidate().
 */
export function projectRangeSnapshot(owner: string, snapshot: Snapshot, committed: Snapshot, publish: Publish): Snapshot | null {
  const active = gestures.get(owner);
  if (!active) return snapshot;
  const { key, invalidate } = active.options;
  const raw = snapshot[key];
  const num = readNumericField(raw);
  if (active.phase === "cancel") return null;
  if (active.phase === "preview") {
    if (num !== null) {
      active.value = num;
      consumePendingEcho(active.pending, num);
      active.latest = { snapshot, publish };
    }
    return null;
  }
  if (num !== null && active.pending.has(num)) {
    active.value = num;
    consumePendingEcho(active.pending, num);
    active.latest = { snapshot, publish };
    return null;
  }
  if (!Object.is(num, active.value)) {
    // An actual update of the same binding outside this control invalidates the draft.
    active.pending.clear();
    gestures.delete(owner);
    invalidate(num);
    return snapshot;
  }
  if (!active.latest) return snapshot;
  active.latest = { snapshot, publish };
  const projected = { ...snapshot };
  if (Object.hasOwn(committed, key)) projected[key] = committed[key];
  else delete projected[key];
  return projected;
}
