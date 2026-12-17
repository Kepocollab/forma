import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { busyText, tasksText } from "@/day/program";
import { TODAY_SNAPSHOT_KEY, readSnapshots, type TodaySnapshot } from "@/engine/todaySnapshot";
import type { OpenLoop } from "@/engine/todayDigest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import {
  previousSnapshotFor, recordMorningSnapshot, todayActions, useToday, type TodaySession,
} from "./useToday";

const NOW = new Date(2026, 11, 14, 8, 12);

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

function workspace(): SavedWorkspace {
  return {
    id: "ws-day", scenarioId: "day", title: "Video edit",
    code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
    state: {
      $dayLang: "en", $dayDate: "2026-12-14", $dayStart: "09:00", $dayDeadline: "18:00",
      $dayTasks: tasksText([{ label: "Video edit", minutes: 60 }]), $dayBusy: busyText([]), $daySplit: true,
    },
    patchCount: 0, updatedAt: 1,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the private morning snapshot", () => {
  it("reads the latest strictly earlier day and never today's own row", () => {
    const storage = new MemoryStorage();
    storage.setItem(TODAY_SNAPSHOT_KEY, JSON.stringify([
      { date: "2026-12-12", values: { a: { day: "Done by 09:00" } } },
      { date: "2026-12-13", values: { a: { day: "Done by 11:40" } } },
      { date: "2026-12-14", values: { a: { day: "Done by 10:30" } } },
    ] satisfies TodaySnapshot[]));
    expect(previousSnapshotFor("2026-12-14", storage)).toEqual({
      date: "2026-12-13", values: { a: { day: "Done by 11:40" } },
    });
    expect(previousSnapshotFor("2026-12-12", storage)).toBeNull();
    expect(previousSnapshotFor("2026-12-14", null)).toBeNull();
  });

  it("records at most once per date, only with a real value, and never rewrites", () => {
    const storage = new MemoryStorage();
    const values = { "ws-day": { day: "Done by 10:30" } };
    expect(recordMorningSnapshot(storage, "2026-12-14", {}, null)).toBeNull();
    expect(readSnapshots(storage)).toEqual([]);
    expect(recordMorningSnapshot(storage, "2026-12-14", values, null)).toBe("2026-12-14");
    expect(recordMorningSnapshot(storage, "2026-12-14", { "ws-day": { day: "Done by 18:00" } }, "2026-12-14"))
      .toBe("2026-12-14");
    expect(readSnapshots(storage)).toEqual([{ date: "2026-12-14", values }]);
  });
});

describe("open-loop actions", () => {
  const ws = workspace();
  const commit = vi.fn(() => true);
  const undo = vi.fn(() => true);
  const session = {
    currentWorkspace: (id: string) => id === ws.id ? ws : undefined,
    homeActions: { commit, undo },
  };
  const carry: OpenLoop = { kind: "carry", id: "carry:ws-day:2026-12-13", workspaceId: "ws-day", text: "1 task left", count: 1, minutes: 20 };
  const tomorrow: OpenLoop = { kind: "tomorrow", id: "tomorrow:ws-day", workspaceId: "ws-day", text: "1 task left · move to tomorrow", count: 1 };
  const bill: OpenLoop = { kind: "bill", id: "bill:ws-budget:15:Bills", workspaceId: "ws-budget", text: "Bills due tomorrow · €35", day: 15 };

  it("commits a carry or a tomorrow move through the same home action and refuses a bill", () => {
    const { carryLoop } = todayActions(session);
    expect(carryLoop(carry)).toBe(true);
    expect(commit).toHaveBeenLastCalledWith(ws, { kind: "carry" });
    expect(carryLoop(tomorrow)).toBe(true);
    expect(commit).toHaveBeenLastCalledWith(ws, { kind: "carry", to: "tomorrow" });
    expect(carryLoop(bill)).toBe(false);
    expect(carryLoop({ ...carry, workspaceId: "missing" })).toBe(false);
  });

  it("undoes against the current workspace and reports a missing one honestly", () => {
    const { undoLoop } = todayActions(session);
    expect(undoLoop("ws-day")).toBe(true);
    expect(undo).toHaveBeenCalledWith(ws);
    expect(undoLoop("missing")).toBe(false);
  });
});

describe("the hook build", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it("answers with a real day clause and the supplied safe budget", () => {
    const ws = workspace();
    const session: TodaySession = {
      workspaces: [ws],
      currentWorkspace: id => id === ws.id ? ws : undefined,
      homeActions: { commit: () => true, undo: () => true },
    };
    function Probe({ data }: { data: TodaySession }) {
      const today = useToday(data, "en", { money: { workspaceId: "ws-budget", allowanceCents: 1800, currency: "EUR", state: "ok" } });
      return <output data-testid="today-probe" data-date={today.date} data-reduced={String(today.reducedMotion)}>
        {JSON.stringify(today.digest)}
      </output>;
    }
    const html = renderToStaticMarkup(<Probe data={session} />);
    expect(html).toContain('data-date="2026-12-14"');
    expect(html).toContain('data-reduced="false"');
    expect(html).toContain("you can finish by 10:00");
    expect(html).toContain("you have €18 safe to spend today");
  });
});
