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
  latest?: { snapshot: Snapshot; publish: Publish };
}

const gestures = new Map<string, Gesture>();

/** One active pointer gesture per real workspace; the SDK sees drafts, storage never does. */
export function beginRangeTransaction(options: RangeTransactionOptions): RangeTransaction | null {
  const { owner, key, startValue, write } = options;
  if (!owner || !/^\$[A-Za-z_]\w*$/u.test(key) || !Number.isFinite(startValue) || gestures.has(owner)) return null;
  const gesture: Gesture = { options, phase: "idle", value: startValue };
  gestures.set(owner, gesture);
  const owns = () => gestures.get(owner) === gesture;
  const remove = () => { if (owns()) gestures.delete(owner); };
  return {
    preview(value) {
      if (!owns() || Object.is(gesture.value, value) || !Number.isFinite(value)) return;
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
 * Restoring a preview must not restore an entire old snapshot (which could erase other edits).
 */
export function projectRangeSnapshot(owner: string, snapshot: Snapshot, committed: Snapshot, publish: Publish): Snapshot | null {
  const active = gestures.get(owner);
  if (!active) return snapshot;
  const { key, invalidate } = active.options;
  const value = snapshot[key];
  if (active.phase === "cancel") return null;
  if (active.phase === "preview") {
    if (typeof value === "number" && Number.isFinite(value)) {
      active.value = value;
      active.latest = { snapshot, publish };
    }
    return null;
  }
  if (!Object.is(value, active.value)) {
    // An actual update of the same binding outside this control invalidates the draft.
    gestures.delete(owner);
    invalidate(typeof value === "number" && Number.isFinite(value) ? value : null);
    return snapshot;
  }
  if (!active.latest) return snapshot;
  active.latest = { snapshot, publish };
  const projected = { ...snapshot };
  if (Object.hasOwn(committed, key)) projected[key] = committed[key];
  else delete projected[key];
  return projected;
}

