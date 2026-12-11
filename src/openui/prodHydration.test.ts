import { describe, expect, it } from "vitest";
import { createStore } from "@openuidev/lang-core";
import { parseChecklistStored } from "./components/interactive/checklistContext";
import { parseTimelineStored } from "./components/interactive/timelineContext";
import { parseStoredCandidates } from "./components/interactive/WeightedMatrix";

type Store = ReturnType<typeof createStore>;

/**
 * Production single-mount hydration regression (lot13-w7-prod-hydrate).
 *
 * Root cause: <Renderer> populates non-$ initialState keys in its own parent
 * useEffect (see useOpenUIState in @openuidev/react-lang), while child
 * effects run first and useGetFieldValue's callback never changes identity.
 * The old [getField] hydration effects therefore read `undefined` once and
 * never re-ran. The fix reads the field during render (`storedRaw`) and
 * keys hydration on [storedRaw], whose identity changes when the parent
 * effect populates the store.
 *
 * This suite runs in vitest's node environment (no DOM renderer without a
 * new dependency, and server rendering never flushes effects), so it
 * reproduces the exact production sequence against the real lang-core
 * store <Renderer> uses, the library's own unwrap semantics, and the
 * components' real parsers. Live single-mount proof is scripts/verify-live.py.
 */
function unwrapFieldValue(value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value) && "value" in value) {
    return (value as { value: unknown }).value;
  }
  return value;
}

function getField(store: Store, name: string): unknown {
  return unwrapFieldValue(store.get(name));
}

/** Mirrors <Renderer>'s parent-effect hydration of initialState. */
function hydrateLikeRenderer(store: Store, initialState: Record<string, unknown>): void {
  const bindingDefaults: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(initialState)) {
    if (key.startsWith("$")) bindingDefaults[key] = value;
    else store.set(key, value);
  }
  store.initialize({}, bindingDefaults);
}

/** Mirrors a write-back: setFieldValue stores a { value, componentType } wrap. */
function wrapWriteBack(store: Store, key: string, componentType: string, value: unknown): void {
  store.set(key, { value, componentType });
}

/**
 * Child renders (and its first effect) run BEFORE the parent hydration:
 * the field reads `undefined`, then the parent populates the store and the
 * render-time read returns a new identity — exactly what [storedRaw] keys on.
 * Also pins identity stability so hydration never re-fires spuriously.
 */
function hydrateAfterFirstRead(
  store: Store,
  initialState: Record<string, unknown>,
  key: string,
): unknown {
  const before = getField(store, key);
  expect(before).toBeUndefined();
  hydrateLikeRenderer(store, initialState);
  const after = getField(store, key);
  expect(after).not.toBe(before);
  expect(getField(store, key)).toBe(after);
  return after;
}

describe("production single-mount hydration (non-$ initialState keys)", () => {
  it("recovers persisted weightedMatrix.customCandidates after the parent effect", () => {
    const store = createStore();
    const key = "weightedMatrix.customCandidates";
    const persisted: unknown[] = [
      { id: "custom-1", name: "Persisted Pick", meta: "you", scores: [80, 60], highlight: "", tradeoff: "", tag: "Mine" },
      { id: 42, name: "broken entry without string id" },
    ];
    const after = hydrateAfterFirstRead(store, { [key]: persisted }, key);
    expect(after).toBe(persisted);
    const parsed = parseStoredCandidates(after);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: "custom-1",
      name: "Persisted Pick",
      scores: [80, 60],
      tag: "Mine",
      isCustom: true,
    });
    wrapWriteBack(store, key, "WeightedMatrix", after);
    expect(getField(store, key)).toBe(after);
  });

  it("recovers persisted checklist custom items and renames after the parent effect", () => {
    const store = createStore();
    const key = "checklist:Launch plan";
    const persisted = {
      customItems: [{ id: "custom-a", label: "Persisted task", meta: "you", checked: true }],
      renamed: { t1: "Renamed task" },
    };
    const after = hydrateAfterFirstRead(store, { [key]: persisted }, key);
    expect(after).toBe(persisted);
    expect(parseChecklistStored(after)).toEqual(persisted);
    wrapWriteBack(store, key, "ChecklistBoard", after);
    expect(getField(store, key)).toBe(after);
  });

  it("recovers persisted timeline custom items and renames after the parent effect", () => {
    const store = createStore();
    const key = "timeline:Milestones";
    const persisted = {
      customItems: [
        { id: "custom-t", phase: "Phase 9", title: "Persisted milestone", window: "Fri", note: "Added by you", done: false },
      ],
      renamed: { ti1: "Renamed milestone" },
    };
    const after = hydrateAfterFirstRead(store, { [key]: persisted }, key);
    expect(after).toBe(persisted);
    expect(parseTimelineStored(after)).toEqual(persisted);
    wrapWriteBack(store, key, "TimelineBoard", after);
    expect(getField(store, key)).toBe(after);
  });
});
