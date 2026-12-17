import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { schedulePlan } from "@/plan/planSchedule";
import type { PlanTaskSpec } from "@/plan/planTypes";
import { BlocksView } from "./BlocksView";
import { planLabels } from "./planLabels";
import type { ViewProps } from "./PlanStage";
import type { PlanModel } from "./usePlanModel";

interface HookFrame {
  index: number;
  state: unknown[];
  effects: Array<() => void | (() => void)>;
  cleanups: Array<() => void>;
}

const hookEnv = vi.hoisted(() => ({ frame: null as HookFrame | null }));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: <T,>(fn: T) => fn,
  useMemo: <T,>(fn: () => T) => fn(),
  useEffect: (fn: () => void | (() => void)) => {
    hookEnv.frame?.effects.push(fn);
  },
  useLayoutEffect: (fn: () => void | (() => void)) => {
    hookEnv.frame?.effects.push(fn);
  },
  useRef: <T,>(initial: T) => {
    const f = hookEnv.frame;
    if (!f) return { current: initial };
    const i = f.index++;
    return (f.state[i] as { current: T } | undefined) ?? (f.state[i] = { current: initial });
  },
  useState: <T,>(initial: T | (() => T)) => {
    const f = hookEnv.frame;
    if (!f) return [typeof initial === "function" ? (initial as () => T)() : initial, () => undefined] as const;
    const i = f.index++;
    if (!(i in f.state)) f.state[i] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [
      f.state[i] as T,
      (next: T | ((prev: T) => T)) => {
        f.state[i] = typeof next === "function" ? (next as (prev: T) => T)(f.state[i] as T) : next;
      },
    ] as const;
  },
}));

function sampleTasks(): PlanTaskSpec[] {
  return [
    { id: "brief", name: "Brief", days: 2, after: [], status: "done", icon: "scan", fixed: false },
    { id: "proto", name: "Prototype", days: 5, after: ["brief"], status: "todo", icon: "box", fixed: false },
    { id: "film", name: "Film", days: 4, after: ["brief"], status: "doing", icon: "clapperboard", fixed: false },
    { id: "launch", name: "Launch", days: 1, after: ["proto", "film"], status: "todo", icon: "flag", fixed: true },
  ];
}

function makeModel(): PlanModel {
  const result = schedulePlan("2027-05-01", sampleTasks());
  if (!result.ok) throw new Error("Invalid test plan");
  return {
    readOnly: false,
    registry: { register: () => undefined, remove: () => undefined },
    entries: [],
    schedule: result.schedule,
    issues: 0,
    selected: "proto",
    order: ["brief", "proto", "film", "launch"],
    draft: null,
    preview: vi.fn(),
    commit: vi.fn(),
    cancel: vi.fn(),
    setDays: vi.fn(),
    setStatus: vi.fn(),
    select: vi.fn(),
  };
}

function blocksProps(model: PlanModel): ViewProps {
  return {
    title: "Launch plan",
    manual: false,
    model,
    view: "blocks",
    setView: vi.fn(),
    labels: planLabels("en"),
    lang: "en",
    baseline: "2027-04-28",
    scale: 8,
    width: 1024,
    mobile: false,
    ticket: model.selected,
    setTicket: vi.fn(),
  };
}

function findTowers(node: ReactNode, out: ReactElement<Record<string, unknown>>[] = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const child of node) findTowers(child, out);
    return out;
  }
  if (isValidElement<Record<string, unknown>>(node)) {
    if (node.type === "button" && node.props.className === "fp-tower") out.push(node);
    if (node.props.children) findTowers(node.props.children as ReactNode, out);
  }
  return out;
}

function setupBlocksDrag(model: PlanModel) {
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  const fakeWindow = {
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (ev: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    },
    matchMedia: () => ({ matches: false }),
  };
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = fakeWindow;

  const frame: HookFrame = { index: 0, state: [], effects: [], cleanups: [] };
  const mount = () => {
    frame.index = 0;
    frame.effects = [];
    hookEnv.frame = frame;
    try {
      const tree = BlocksView(blocksProps(model));
      for (const fn of frame.effects) {
        const cleanup = fn();
        if (typeof cleanup === "function") frame.cleanups.push(cleanup);
      }
      return tree;
    } finally {
      hookEnv.frame = null;
    }
  };
  const emit = (type: string, ev: Record<string, unknown>) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
  };
  const teardown = () => {
    for (const fn of frame.cleanups) fn();
    (globalThis as { window?: unknown }).window = origWindow;
  };
  return { mount, emit, teardown };
}

describe("BlocksView drag clamping, pointer-capture resilience & Escape cancellation", () => {
  it("clamps cleanly to maxAllowed and min=1 without reverting even on outside release", () => {
    const model = makeModel();
    const { mount, emit, teardown } = setupBlocksDrag(model);
    try {
      const tree = mount();
      const protoTower = findTowers(tree)[1]!;
      const el = { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() };

      // Drag far past top (dy = -1600): clamps cleanly to maxAllowed=8
      (protoTower.props.onPointerDown as (e: unknown) => void)({
        isPrimary: true, button: 0, pointerId: 7, clientX: 100, clientY: 200, currentTarget: el, target: null,
      });
      expect(el.setPointerCapture).toHaveBeenCalledWith(7);
      emit("pointermove", { pointerId: 7, clientX: 100, clientY: -1400 });
      expect(model.preview).toHaveBeenLastCalledWith({ days: { proto: 8 } });
      expect(renderToStaticMarkup(mount())).toContain("Max · 8 d");

      // Release outside block -> commits clamped 8, NEVER reverts to 5
      emit("pointerup", { pointerId: 7, clientX: 100, clientY: -1400 });
      expect(model.commit).toHaveBeenCalledWith({ days: { proto: 8 }, selected: "proto" });
      expect(model.cancel).not.toHaveBeenCalled();

      // Drag far past bottom (dy = +1600): clamps cleanly to min=1
      (protoTower.props.onPointerDown as (e: unknown) => void)({
        isPrimary: true, button: 0, pointerId: 8, clientX: 100, clientY: 200, currentTarget: el, target: null,
      });
      emit("pointermove", { pointerId: 8, clientX: 100, clientY: 1800 });
      expect(model.preview).toHaveBeenLastCalledWith({ days: { proto: 1 } });
      expect(renderToStaticMarkup(mount())).toContain("Min · 1 d");
      emit("pointerup", { pointerId: 8, clientX: 100, clientY: 1800 });
      expect(model.commit).toHaveBeenLastCalledWith({ days: { proto: 1 }, selected: "proto" });
    } finally {
      teardown();
    }
  });

  it("cancels and restores original duration cleanly on Escape", () => {
    const model = makeModel();
    const { mount, emit, teardown } = setupBlocksDrag(model);
    try {
      const protoTower = findTowers(mount())[1]!;
      const el = { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() };
      (protoTower.props.onPointerDown as (e: unknown) => void)({
        isPrimary: true, button: 0, pointerId: 9, clientX: 100, clientY: 200, currentTarget: el, target: null,
      });
      emit("pointermove", { pointerId: 9, clientX: 100, clientY: -500 });
      emit("keydown", { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() });
      expect(model.cancel).toHaveBeenCalledTimes(1);
      emit("pointerup", { pointerId: 9, clientX: 100, clientY: -500 });
      expect(model.commit).not.toHaveBeenCalled();
    } finally {
      teardown();
    }
  });
});
