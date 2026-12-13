import { afterEach, expect, it, vi } from "vitest";
import { useWorkspaceHistory, type HistorySnapshot } from "./useWorkspaceHistory";

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: () => undefined,
  useRef: <T,>(current: T) => ({ current }),
  useState: <T,>(initial: T) => [initial, () => undefined],
}));

const snapshot = (days: number): HistorySnapshot => ({
  code: "root = Surface([])", state: { $dTests: days }, patchCount: 0,
});

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  return useWorkspaceHistory();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("restores both visible titles when undoing and redoing a heading change",()=>{
  const history=setup();
  const before={...snapshot(4),title:"Workshop"};
  const after={...snapshot(4),title:"Evening",patchCount:1};
  history.recordBeforeChange("atelier",before);
  expect(history.undo("atelier",after)).toEqual(before);
  expect(history.redo("atelier",before)).toEqual(after);
});

it("does not redo a superseded branch after a new edit, even before debounce", () => {
  const history = setup();
  const before = snapshot(8);
  const oldEdit = snapshot(10);
  const newEdit = snapshot(9);
  history.scheduleDragSnapshot("project", before);
  vi.advanceTimersByTime(350);
  expect(history.undo("project", oldEdit)).toEqual(before);
  expect(history.canRedo("project")).toBe(true);

  history.scheduleDragSnapshot("project", before);
  expect(history.canRedo("project")).toBe(false);
  expect(history.redo("project", newEdit)).toBeNull();
  expect(history.undo("project", newEdit)).toEqual(before);
});

it("does not discard a pending edit in another workspace when redoing", () => {
  const history = setup();
  const first = snapshot(8);
  const second = snapshot(10);
  history.recordBeforeChange("other", first);
  expect(history.undo("other", second)).toEqual(first);
  history.scheduleDragSnapshot("project", first);

  expect(history.redo("other", first)).toEqual(second);
  expect(history.undo("project", second)).toEqual(first);
});
