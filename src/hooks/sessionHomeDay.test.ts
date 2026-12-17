import { describe, expect, it, vi } from "vitest";
import { busyText, readDay, tasksText } from "@/day/program";
import type { DayTask } from "@/day/schedule";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { HistorySnapshot } from "./useWorkspaceHistory";
import { commitHomeEdit, homeCarryEdit, homeCommands } from "./sessionHomeDay";

const NOW = new Date(2026, 11, 14, 8, 12);

function dayWorkspace(options: { date?: string; tasks?: DayTask[]; status?: "exploring" | "locked"; run?: boolean } = {}): SavedWorkspace {
  const tasks = options.tasks ?? [
    { label: "Pack the bag", minutes: 20 },
    { label: "Stop by the bank", minutes: 15 },
    { label: "Water the plants", minutes: 10, completedOn: ["2026-12-13"] },
  ];
  return {
    id: "ws-day", scenarioId: "day", title: "Yesterday",
    code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
    state: {
      $dayLang: "en", $dayDate: options.date ?? "2026-12-13", $dayStart: "09:00", $dayDeadline: "18:00",
      $dayTasks: tasksText(tasks), $dayBusy: busyText([]), $daySplit: true,
    },
    patchCount: 0, updatedAt: 1,
    ...(options.status ? { status: options.status } : {}),
    ...(options.run ? { run: { prompt: "Plan my day", kind: "create" as const, startedAt: 1 } } : {}),
  };
}

describe("moving an unfinished day forward", () => {
  it("rewrites the same workspace to today with only open tasks and no completion marks", () => {
    const ws = dayWorkspace();
    const carried = homeCarryEdit(ws, "today", NOW)!;
    expect(carried.id).toBe(ws.id);
    expect(carried.code).toBe(ws.code);
    expect(carried.patchCount).toBe(ws.patchCount);
    const day = readDay(carried.state);
    expect(day.date).toBe("2026-12-14");
    expect(day.tasks).toEqual([
      { minutes: 20, label: "Pack the bag" },
      { minutes: 15, label: "Stop by the bank" },
    ]);
    expect(day.start).toBe(540);
    expect(day.deadline).toBe(1080);
  });

  it("moves today's remaining work to tomorrow when the evening asks for it", () => {
    const ws = dayWorkspace({
      date: "2026-12-14",
      tasks: [
        { label: "Pack the bag", minutes: 20 },
        { label: "Stop by the bank", minutes: 15 },
        { label: "Water the plants", minutes: 10, completedOn: ["2026-12-14"] },
      ],
    });
    const carried = homeCarryEdit(ws, "tomorrow", NOW)!;
    expect(readDay(carried.state).date).toBe("2026-12-15");
    expect(readDay(carried.state).tasks).toHaveLength(2);
  });

  it("carries each label once, matching the count announced by the loop", () => {
    const ws = dayWorkspace({
      tasks: [
        { label: "Grocery run", minutes: 20 },
        { label: "grocery RUN", minutes: 20 },
        { label: "Café run", minutes: 15 },
      ],
    });
    const carried = homeCarryEdit(ws, "today", NOW)!;
    expect(readDay(carried.state).tasks.map(task => task.label)).toEqual(["Grocery run", "Café run"]);
  });

  it("refuses a locked, running, already-forward or finished day", () => {
    expect(homeCarryEdit(dayWorkspace({ status: "locked" }), "today", NOW)).toBeNull();
    expect(homeCarryEdit(dayWorkspace({ run: true }), "today", NOW)).toBeNull();
    expect(homeCarryEdit(dayWorkspace({ date: "2026-12-14" }), "today", NOW)).toBeNull();
    expect(homeCarryEdit(dayWorkspace({ date: "2026-12-15" }), "today", NOW)).toBeNull();
    expect(homeCarryEdit(dayWorkspace({ date: "" }), "today", NOW)).toBeNull();
    expect(homeCarryEdit(dayWorkspace({
      tasks: [{ label: "Water the plants", minutes: 10, completedOn: ["2026-12-13"] }, { label: "  ", minutes: 5 }],
    }), "today", NOW)).toBeNull();
    expect(homeCarryEdit({ ...dayWorkspace(), code: "root = Surface([])" }, "today", NOW)).toBeNull();
  });
});

describe("the home commit path", () => {
  it("saves the carried workspace and records the exact original for undo", () => {
    let current = dayWorkspace();
    const save = vi.fn((next: SavedWorkspace) => { current = next; return true; });
    const before = vi.fn();
    const commit = commitHomeEdit({
      showHome: true, current: () => current, busy: () => false, save, before, now: () => NOW,
    });
    expect(commit(current, { kind: "carry" })).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    const saved = save.mock.calls[0]![0] as SavedWorkspace;
    expect(readDay(saved.state).date).toBe("2026-12-14");
    expect(before).toHaveBeenCalledWith("ws-day", expect.objectContaining({
      code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
      state: dayWorkspace().state,
    }));
  });

  it("never writes a stale, locked or busy workspace", () => {
    const initial = dayWorkspace();
    const save = vi.fn(() => true);
    const commit = commitHomeEdit({
      showHome: true, current: () => initial, busy: () => false, save, before: vi.fn(), now: () => NOW,
    });
    expect(commit({ ...initial }, { kind: "carry" })).toBe(false);
    const locked = dayWorkspace({ status: "locked" });
    const guarded = commitHomeEdit({
      showHome: true, current: () => locked, busy: () => false, save, before: vi.fn(), now: () => NOW,
    });
    expect(guarded(locked, { kind: "carry" })).toBe(false);
    const busy = commitHomeEdit({
      showHome: true, current: () => initial, busy: () => true, save, before: vi.fn(), now: () => NOW,
    });
    expect(busy(initial, { kind: "carry" })).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("moves today's plan to tomorrow through the same commit", () => {
    let current = dayWorkspace({ date: "2026-12-14" });
    const save = vi.fn((next: SavedWorkspace) => { current = next; return true; });
    const commit = commitHomeEdit({
      showHome: true, current: () => current, busy: () => false, save, before: vi.fn(), now: () => NOW,
    });
    expect(commit(current, { kind: "carry", to: "tomorrow" })).toBe(true);
    expect(readDay(current.state).date).toBe("2026-12-15");
  });

  it("restores the original date and tasks through the home undo stack", () => {
    let current = dayWorkspace();
    let prior: HistorySnapshot | null = null;
    const save = vi.fn((next: SavedWorkspace) => { current = next; return true; });
    const history = {
      recordBeforeChange: (_id: string, snapshot: HistorySnapshot) => { prior = snapshot; },
      peekPrevious: () => prior,
      undo: vi.fn(),
    };
    const commands = homeCommands({
      showHome: true, current: () => current, busy: () => false, save, now: () => NOW,
    }, history);
    const original = current;
    expect(commands.commit(current, { kind: "carry" })).toBe(true);
    const carried = current;
    expect(readDay(carried.state).date).toBe("2026-12-14");
    expect(commands.undo(carried)).toBe(true);
    expect(current.state).toEqual(original.state);
    expect(readDay(current.state).date).toBe("2026-12-13");
    expect(readDay(current.state).tasks).toHaveLength(3);
    expect(history.undo).toHaveBeenCalledTimes(1);
    expect(commands.undo(carried)).toBe(false);
  });
});
