import { createStore } from "@openuidev/lang-core";
import { Children, isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { createSaveQueue } from "@/hooks/saveQueue";
import { addressReader } from "@/engine/instrumentOwnership";
import type { FormaHost } from "../../hostContext";
import { ChecklistBoard } from "./ChecklistBlocks";
import { ChecklistContext, type ChecklistState } from "./checklistContext";
import { TimelineBoard } from "./TimelineBoard";
import { CustomTimelineRow, TimelineAddForm } from "./TimelineEditor";
import { TimelineContext, type TimelineState } from "./timelineContext";
import { WeightedMatrix } from "./WeightedMatrix";
import { WeightedMatrixContext, type WeightedMatrixState } from "./weightedContext";

type Write = (form: string | undefined, type: string, key: string, value: unknown, save?: boolean) => void;
type Effect = () => void | (() => void);
interface Frame {
  index: number;
  state: unknown[];
  jobs: { i: number; effect: Effect; deps?: readonly unknown[] }[];
  installed: Map<number, { dispose?: () => void; deps?: readonly unknown[] }>;
  host: FormaHost;
  read: (form: string | undefined, key: string) => unknown;
  write: Write;
}
const hooks = vi.hoisted(() => ({ frame: null as Frame | null }));
vi.mock("react", async (original) => {
  const enqueue = (effect: Effect, deps?: readonly unknown[]) => {
    const frame = hooks.frame!;
    frame.jobs.push({ i: frame.index++, effect, deps });
  };
  return {
    ...await original<typeof import("react")>(),
    useCallback: <T,>(fn: T) => fn,
    useMemo: <T,>(fn: () => T) => fn(),
    useEffect: enqueue,
    useLayoutEffect: enqueue,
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
  };
});
vi.mock("@openuidev/react-lang", async (original) => ({
  ...await original<typeof import("@openuidev/react-lang")>(),
  useGetFieldValue: () => hooks.frame!.read,
  useSetFieldValue: () => hooks.frame!.write,
  useStateField: (name: string) => {
    const { read, write } = hooks.frame!;
    return {
      value: read(undefined, "$" + name),
      setValue: (value: string) => write(undefined, "", "$" + name, value, true),
    };
  },
  useTriggerAction: () => () => undefined,
  useFormName: () => undefined,
}));
vi.mock("@/hooks/useTravelLens", () => ({
  useTravelLens: () => ({ containerRef: { current: null }, setItemRef: () => undefined, lensStyle: null }),
}));
vi.mock("../../patchHighlight", async (original) => ({
  ...await original<typeof import("../../patchHighlight")>(),
  usePatchHighlight: (source?: () => object) => ({ bind: source?.() ?? {}, isPatched: false, pulseKey: 0 }),
}));
vi.mock("../../hostContext", async (original) => ({
  ...await original<typeof import("../../hostContext")>(),
  useFormaHost: () => hooks.frame?.host ?? null,
}));

function element<T>(tree: unknown, type: unknown): T | undefined {
  if (!isValidElement<{ children?: ReactNode }>(tree)) return;
  if (tree.type === type) return tree.props as T;
  return Children.toArray(tree.props.children).map((child) => element<T>(child, type)).find(Boolean);
}
function control<T>(tree: unknown, type: unknown): T {
  const result = element<T>(tree, type);
  if (!result) throw new Error("Expected the actual instrument control");
  return result;
}
const unwrap = (value: unknown) =>
  value && typeof value === "object" && "value" in value ? value.value : value;

function space(id: string, surfaceCode: string, initial: Record<string, unknown> = {}) {
  const store = createStore();
  const item: SavedWorkspace = { id, title: id, code: surfaceCode, updatedAt: 1, scenarioId: "fixture",
    patchCount: 0, localOnly: true, state: initial };
  for (const [key, value] of Object.entries(initial)) store.set(key, value);
  let saved = item;
  let timer = 0;
  const queue = createSaveQueue({
    debounceMs: 220, setTimer: () => ++timer, clearTimer: () => undefined,
    mirror: (next) => { saved = next; return true; },
    save: () => Promise.resolve(), onCommit: () => undefined,
  });
  const read: Frame["read"] = (_form, key) => unwrap(store.get(key));
  const write: Write = (_form, componentType, key, value, save = true) => {
    store.set(key, { value, componentType });
    if (save) queue.schedule({ ...item, state: store.getSnapshot() });
  };
  function mount() {
    const frame: Frame = {
      index: 0, state: [], jobs: [], installed: new Map(), read, write,
      host: { workspaceId: id, readOnly: false, boardAddress: addressReader(surfaceCode), run: null, progress: null, stop() {}, regenerate() {} },
    };
    return {
      render(draw: () => unknown) {
        frame.index = 0;
        frame.jobs.length = 0;
        hooks.frame = frame;
        try {
          const tree = draw();
          for (const { i, effect, deps } of frame.jobs) {
            const prior = frame.installed.get(i);
            if (prior && deps && prior.deps?.length === deps.length && deps.every((dep, n) => Object.is(dep, prior.deps?.[n]))) continue;
            prior?.dispose?.();
            const dispose = effect() ?? undefined;
            frame.installed.set(i, { dispose, deps });
          }
          return tree;
        } finally { hooks.frame = null; }
      },
      unmount: () => {
        for (const entry of frame.installed.values()) entry.dispose?.();
        frame.installed.clear();
      },
    };
  }
  return { store, mount, readSaved: (key: string) => unwrap(saved.state[key]), latest: () => saved.state,
    leave: () => queue.settle("flush", true) };
}
const bound = (owner: string) => () => ({ "data-openui-source": owner });
const state = (name: string, value: string) => ({ name, value, isReactive: true, setValue() {} });
const timelineKey = "timeline:Étapes";
const timelineCode = 'root = Surface([road])\nroad = TimelineBoard("Étapes", "All", [])';
const milestone = (title: string, done = false) => ({ id: "custom-t", title, done, phase: "P1", window: "Vendredi", note: "Détail" });
const initialTimeline = { [timelineKey]: { customItems: [milestone("Original")], renamed: { someone: "Pas touché" } } };
const drawTimeline = () => TimelineBoard.component({
  props: { title: "Étapes", filter: state("filter", "All"), items: [] }, renderNode: () => null, bindSource: bound("road"), statementId: "road",
});
const timeline = (tree: unknown) => control<{value: TimelineState}>(tree, TimelineContext.Provider).value;
const matrixKey = "weightedMatrix.customCandidates";
const matrixCode = 'root = Surface([options])\noptions = WeightedMatrix("Options", "", [], [])';
const candidate = (id: string, name: string) => ({ id, name, scores: [80], meta: "", tradeoff: "", highlight: "" });
const drawMatrix = () => WeightedMatrix.component({
  props: { title: "Options", selected: state("selected", ""), criteria: [], items: [] }, renderNode: () => null, bindSource: bound("options"), statementId: "options",
});
const matrix = (tree: unknown) => control<{value: WeightedMatrixState}>(tree, WeightedMatrixContext.Provider).value;
const listKey = "checklist:Séances";
const listCode = 'root = Surface([alpha, bravo])\nalpha = ChecklistBoard("Séances", [])\nbravo = ChecklistBoard("Séances", [])';
const drawList = (owner: string) => () => ChecklistBoard.component({
  props: { title: "Séances", items: [] }, renderNode: () => null, bindSource: bound(owner), statementId: owner,
});
const list = (tree: unknown) => control<{value: ChecklistState}>(tree, ChecklistContext.Provider).value;

describe("actual instrument actions publish before the next render", () => {
  it("saves rename, completion and add from a single timeline render and reloads them", () => {
    const owner = space("a", timelineCode, initialTimeline);
    const mounted = owner.mount();
    mounted.render(drawTimeline);
    const tree = mounted.render(drawTimeline);
    const row = control<{ onToggle: () => void }>(tree, CustomTimelineRow);
    timeline(tree).rename("custom-t", "Mon jalon");
    row.onToggle();
    control<{ onAdd: (item: { title: string; phase: string; window: string }) => void }>(tree, TimelineAddForm)
      .onAdd({ title: "Vérifier", phase: "P2", window: "Demain" });
    owner.leave();
    const reopened = space("a", timelineCode, owner.latest()).mount();
    reopened.render(drawTimeline);
    expect(timeline(reopened.render(drawTimeline))).toMatchObject({
      customItems: [milestone("Mon jalon", true), { title: "Vérifier", phase: "P2", window: "Demain", done: false }],
      renamed: { someone: "Pas touché", "custom-t": "Mon jalon" },
    });
  });

  it("saves add and remove of candidates in one matrix render; an old callback can't write to the next space", () => {
    const a = space("a", matrixCode, { [matrixKey]: [candidate("old", "Mes choix")] });
    const before = a.mount(); before.render(drawMatrix);
    const actions = matrix(before.render(drawMatrix));
    actions.addCandidate(candidate("new", "Comparaison personnelle"));
    actions.removeCustomCandidate("old");
    a.leave(); before.unmount();

    const b = space("b", matrixCode, { [matrixKey]: [candidate("own", "Seulement ici")] });
    const after = b.mount(); after.render(drawMatrix); after.render(drawMatrix);
    actions.addCandidate(candidate("stale", "Obsolète"));
    b.leave();
    expect(matrix(after.render(drawMatrix)).customCandidates.map(row => row.name)).toEqual(["Seulement ici"]);
    const reopened = space("a", matrixCode, a.latest()).mount(); reopened.render(drawMatrix);
    expect(matrix(reopened.render(drawMatrix)).customCandidates.map(row => row.name)).toEqual(["Comparaison personnelle"]);
  });

  it("merges a newly hydrated Timeline/Matrix after the event handler has already been rendered", () => {
    const a = space("a", timelineCode), b = space("b", matrixCode);
    const row = control<{ onAdd: (item: { title: string; phase: string; window: string }) => void }>(
      a.mount().render(drawTimeline), TimelineAddForm);
    const option = matrix(b.mount().render(drawMatrix));
    a.store.set(timelineKey, initialTimeline[timelineKey]);
    b.store.set(matrixKey, [candidate("own", "Première")]);
    row.onAdd({ title: "Deuxième", phase: "P2", window: "Demain" });
    option.addCandidate(candidate("new", "Deuxième"));
    a.leave(); b.leave();
    const timelineView = space("a", timelineCode, a.latest()).mount(); timelineView.render(drawTimeline);
    const matrixView = space("b", matrixCode, b.latest()).mount(); matrixView.render(drawMatrix);
    expect(timeline(timelineView.render(drawTimeline)).customItems.map(row => row.title)).toEqual(["Original", "Deuxième"]);
    expect(matrix(matrixView.render(drawMatrix)).customCandidates.map(row => row.name)).toEqual(["Première", "Deuxième"]);
  });
});

describe("checklist ownership in one renderer", () => {
  it("a gesture in one of two identically titled checklists doesn't appear in the other", () => {
    const owner = space("a", listCode);
    const alpha = owner.mount(), bravo = owner.mount();
    const first = list(alpha.render(drawList("alpha")));
    first.addItem("Uniquement la première");
    owner.leave();
    const reopened = space("a", listCode, owner.latest()).mount();
    expect(list(bravo.render(drawList("bravo"))).customItems).toEqual([]);
    expect(list(reopened.render(drawList("alpha"))).customItems.map(row => row.label)).toEqual(["Uniquement la première"]);
  });

  it("doesn't assign legacy shared rows to either of two owners; the original entry stays intact", () => {
    const old = { customItems: [{ id: "old", label: "Héritage ambigu", checked: true, meta: "" }], renamed: {} };
    const owner = space("a", listCode, { [listKey]: old });
    expect(list(owner.mount().render(drawList("alpha"))).customItems).toEqual([]);
    expect(list(owner.mount().render(drawList("bravo"))).customItems).toEqual([]);
    owner.leave();
    expect(owner.readSaved(listKey)).toEqual(old);
  });
});

