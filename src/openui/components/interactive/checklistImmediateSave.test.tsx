import { createStore } from "@openuidev/lang-core";
import { Children, isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { createSaveQueue } from "@/hooks/saveQueue";
import { ChecklistBoard } from "./ChecklistBlocks";
import { ChecklistContext, type ChecklistState, type ChecklistStored } from "./checklistContext";

type SetValue = (form: string | undefined, type: string, key: string, value: unknown, save?: boolean) => void;
interface Frame {
  index: number;
  state: unknown[];
  effects: (() => void)[];
  layout: (() => void)[];
  read: (form: string | undefined, key: string) => unknown;
  write: SetValue;
}
const hooks = vi.hoisted(() => ({ frame: null as Frame | null }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useCallback: <T,>(fn: T) => fn,
  useMemo: <T,>(fn: () => T) => fn(),
  useEffect: (fn: () => void) => { hooks.frame!.effects.push(fn); },
  useLayoutEffect: (fn: () => void) => { hooks.frame!.layout.push(fn); },
  useRef: <T,>(value: T) => {
    const frame = hooks.frame!, i = frame.index++;
    return frame.state[i] ?? (frame.state[i] = { current: value });
  },
  useState: <T,>(value: T | (() => T)) => {
    const frame = hooks.frame!, i = frame.index++;
    if (!(i in frame.state)) frame.state[i] = typeof value === "function" ? (value as () => T)() : value;
    return [frame.state[i], (next: T | ((before: T) => T)) => {
      frame.state[i] = typeof next === "function" ? (next as (before: T) => T)(frame.state[i] as T) : next;
    }];
  },
}));
vi.mock("@openuidev/react-lang", async (original) => ({
  ...await original<typeof import("@openuidev/react-lang")>(),
  useGetFieldValue: () => hooks.frame!.read,
  useSetFieldValue: () => hooks.frame!.write,
}));
vi.mock("../../hostContext", () => ({ useFormaHost: () => null }));
vi.mock("../../patchHighlight", async (original) => ({
  ...await original<typeof import("../../patchHighlight")>(),
  usePatchHighlight: () => ({ bind: {}, isPatched: false, pulseKey: 0 }),
}));

function readContext(tree: unknown): ChecklistState | undefined {
  if (!isValidElement<{ value?: ChecklistState; children?: ReactNode }>(tree)) return;
  if (tree.type === ChecklistContext.Provider) return tree.props.value;
  return Children.toArray(tree.props.children).map(readContext).find(Boolean);
}

const title = "Séances";
const key = "checklist:" + title;
const item = (label: string, checked = false) => ({
  id: "mine", label, meta: "you", checked,
});
const from = (label: string, checked = false): ChecklistStored => ({
  customItems: [item(label, checked)], renamed: { hidden: "Nom choisi" },
});

function workspace(id: string, initial?: ChecklistStored) {
  const store = createStore();
  const disk = new Map<string, SavedWorkspace>();
  const saved: SavedWorkspace = { id, title, scenarioId: "fixture", code: "root = Surface([])", patchCount: 0,
    localOnly: true, updatedAt: 1, state: initial ? { [key]: initial } : {} };
  disk.set(id, saved);
  if (initial) store.set(key, initial);
  let timer = 0;
  const queue = createSaveQueue({
    debounceMs: 220, setTimer: () => ++timer, clearTimer: () => undefined,
    mirror: (next) => { disk.set(next.id, next); return true; },
    save: () => Promise.resolve(), onCommit: () => undefined,
  });
  const frame: Frame = {
    index: 0, state: [], effects: [], layout: [],
    read: (_form, field) => {
      const value = store.get(field);
      return value && typeof value === "object" && "value" in value ? value.value : value;
    },
    write: (_form, componentType, field, value, save = true) => {
      store.set(field, { value, componentType });
      if (save) queue.schedule({ ...saved, state: store.getSnapshot() });
    },
  };
  const render = (passive = true) => {
    frame.index = 0;
    frame.effects = [];
    frame.layout = [];
    hooks.frame = frame;
    try {
      const tree = ChecklistBoard.component({ props: { title, items: [] }, renderNode: () => null });
      const value = readContext(tree);
      // A real DOM handler can run after layout commit but before parent hydration/passive effects.
      for (const effect of frame.layout) effect();
      if (passive) for (const effect of frame.effects) effect();
      if (!value) throw new Error("ChecklistBoard did not publish its real row actions");
      return value;
    } finally { hooks.frame = null; }
  };
  const inspect = () => {
    const stored = disk.get(id)?.state[key];
    return stored && typeof stored === "object" && "value" in stored ? stored.value : stored;
  };
  return { render, inspect, store, leave: () => queue.settle("flush", true), pending: queue.pendingIds };
}

describe("publish a personal checklist gesture even if that render never commits", () => {
  it("the pagehide flush can already see a checkbox gesture; reopening needs no passive effect", () => {
    const source = workspace("a", from("Mon ajout personnel"));
    source.render();
    const view = source.render();
    view.toggleCustom("mine");
    source.leave(); // Before giving React an opportunity to publish effects.
    expect(source.inspect()).toEqual(from("Mon ajout personnel", true));
    const reopened = workspace("a", source.inspect() as ChecklistStored);
    reopened.render();
    expect(reopened.render().customItems[0]?.checked).toBe(true);
  });

  it("merges repeated actions from the same render over the live stored snapshot", () => {
    const source = workspace("a", from("Existant"));
    source.render();
    const view = source.render();
    view.rename("mine","Mon geste");
    view.toggleCustom("mine");
    view.addItem("Une deuxième tâche");
    source.leave();
    expect(source.inspect()).toMatchObject({
      customItems: [item("Mon geste",true), { label: "Une deuxième tâche", checked: false }],
      renamed: { hidden: "Nom choisi", mine: "Mon geste" },
    });
  });

  it("does not write on mount or lose late hydration or mix two independent stores with identical titles", () => {
    const a = workspace("a");
    const early = a.render(false); // The parent renderer has not yet hydrated.
    a.store.set(key, from("État réouvert", true));
    const b = workspace("b", from("Seulement dans B"));
    b.render(); b.render();
    expect(a.pending()).toEqual([]);
    expect(b.pending()).toEqual([]);
    early.addItem("Seulement dans A");
    b.render().rename("mine","Autre nom B");
    a.leave(); b.leave();
    expect(a.inspect()).toMatchObject({ customItems: [item("État réouvert",true), { label: "Seulement dans A" }] });
    expect(b.inspect()).toMatchObject({ customItems: [item("Autre nom B")] });
  });
});
