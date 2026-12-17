import { describe, expect, it } from "vitest";
import { readStateDecls } from "@/plan/planCode";
import { buildPlanProgram } from "@/plan/planProgram";
import {
  TODAY_SNAPSHOT_KEY, readSnapshots, recordToday, sinceChanges, snapshotValues, type TodaySnapshot,
} from "./todaySnapshot";
import type { SavedWorkspace } from "./workspaceSanitize";

const base = { patchCount: 0, updatedAt: 1, scenarioId: "test" };

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

function broken(where: "get" | "set"): Storage {
  const memory = new MemoryStorage();
  return {
    get length() { return 0; },
    clear() {},
    key(_index: number) { return null; },
    removeItem() {},
    getItem(key: string) {
      if (where === "get") throw new Error("denied");
      return memory.getItem(key);
    },
    setItem(key: string, value: string) {
      if (where === "set") throw new Error("quota");
      memory.setItem(key, value);
    },
  };
}

function dayAt(date: string, tasks: string, lang: "fr" | "en" = "en"): SavedWorkspace {
  return {
    ...base, id: `ws-day-${date}`, scenarioId: "day", title: "Video edit",
    code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
    state: {
      $dayLang: lang, $dayDate: date, $dayStart: "09:00", $dayDeadline: "18:00",
      $dayTasks: tasks, $dayBusy: "", $daySplit: true,
    },
  };
}

function project(start = "2026-12-01", lang: "fr" | "en" = "en"): SavedWorkspace {
  const code = buildPlanProgram({
    lang, start, title: "Website launch",
    tasks: [{ id: "launch", name: "Website launch", days: 5, after: [], status: "todo", icon: "launch", fixed: false }],
  });
  return { ...base, id: "ws-project", scenarioId: "project", title: "Website launch", code, state: Object.fromEntries(readStateDecls(code)) };
}

const noon = new Date(2026, 11, 14, 12, 0);

describe("private headline snapshots", () => {
  it("stores only an encoded day headline, never task names", () => {
    const values = snapshotValues([dayAt("2026-12-14", "90 Video edit|30 Grocery run")], "en", noon);
    expect(values).toEqual({ "ws-day-2026-12-14": { day: "d:ok:660" } });
    expect(JSON.stringify(values)).not.toContain("Video edit");
  });

  it("stores the same language-independent value in EN and FR, only for today", () => {
    const values = snapshotValues([dayAt("2026-12-14", "120 Video edit", "fr")], "fr", noon);
    expect(values["ws-day-2026-12-14"]).toEqual({ day: "d:ok:660" });
    expect(snapshotValues([dayAt("2026-12-14", "120 Video edit")], "en", noon)["ws-day-2026-12-14"])
      .toEqual({ day: "d:ok:660" });
    expect(snapshotValues([dayAt("2026-12-14", "60 Video edit")], "en", new Date(2026, 11, 15, 8))).toEqual({});
    expect(snapshotValues([dayAt("2026-12-14", "60 Video edit")], "en", new Date(2027, 0, 1, 0, 1))).toEqual({});
  });

  it("keeps the project release date as an ISO token, not its title or a display string", () => {
    const values = snapshotValues([project()], "en", new Date(2026, 11, 1, 8));
    expect(values).toEqual({ "ws-project": { project: "due:2026-12-05" } });
    expect(JSON.stringify(values)).not.toContain("Website launch");
  });

  it("skips locked and still-running spaces", () => {
    expect(snapshotValues([{ ...dayAt("2026-12-14", "60 Video edit"), status: "locked" }], "en", noon)).toEqual({});
    const running = { ...dayAt("2026-12-14", "60 Video edit"), run: { prompt: "synthetic", kind: "refine" as const, startedAt: 1 } };
    expect(snapshotValues([running], "en", noon)).toEqual({});
  });
});

describe("dated snapshot storage", () => {
  it("reads junk tolerantly, deduplicates dates and keeps the newest eight", () => {
    const storage = new MemoryStorage();
    storage.setItem(TODAY_SNAPSHOT_KEY, JSON.stringify([
      "junk", null, { date: "2026-02-30", values: {} },
      { date: "2026-12-14", values: { ws: { day: 42, project: "Ends Dec 5" } } },
      { date: "2026-12-14", values: { ws: { day: "Done by 10:30" } } },
    ]));
    expect(readSnapshots(storage)).toEqual([{ date: "2026-12-14", values: { ws: { day: "Done by 10:30" } } }]);
    storage.setItem(TODAY_SNAPSHOT_KEY, "{oops");
    expect(readSnapshots(storage)).toEqual([]);
    expect(readSnapshots(null)).toEqual([]);
    const many = Array.from({ length: 10 }, (_, index) => ({ date: `2026-12-${String(index + 1).padStart(2, "0")}`, values: {} }));
    storage.setItem(TODAY_SNAPSHOT_KEY, JSON.stringify(many));
    const kept = readSnapshots(storage);
    expect(kept).toHaveLength(8);
    expect(kept[0]?.date).toBe("2026-12-03");
    expect(kept.at(-1)?.date).toBe("2026-12-10");
  });

  it("writes once per local date and returns the strictly earlier snapshot", () => {
    const storage = new MemoryStorage();
    const first: TodaySnapshot = { date: "2026-12-13", values: { a: { day: "Done by 11:40" } } };
    const second: TodaySnapshot = { date: "2026-12-14", values: { a: { day: "Done by 10:30" } } };
    expect(recordToday(storage, first)).toBeNull();
    expect(recordToday(storage, second)).toEqual(first);
    expect(recordToday(storage, { date: "2026-12-14", values: { a: { day: "Done by 12:00" } } })).toEqual(first);
    expect(readSnapshots(storage).at(-1)).toEqual(second);
  });

  it("never throws on a private or full storage", () => {
    const today: TodaySnapshot = { date: "2026-12-14", values: { a: { day: "Done by 10:30" } } };
    expect(recordToday(null, today)).toBeNull();
    expect(recordToday(broken("set"), today)).toBeNull();
    expect(readSnapshots(broken("get"))).toEqual([]);
  });

  it("keeps one record per date across midnight and the year rollover", () => {
    const storage = new MemoryStorage();
    const dec31: TodaySnapshot = { date: "2026-12-31", values: { a: { day: "Done by 17:40" } } };
    const jan1: TodaySnapshot = { date: "2027-01-01", values: { a: { day: "Done by 18:00" } } };
    recordToday(storage, dec31);
    expect(recordToday(storage, jan1)).toEqual(dec31);
    expect(readSnapshots(storage).map((entry) => entry.date)).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

describe("since changes", () => {
  const previous: TodaySnapshot = {
    date: "2026-12-13",
    values: { a: { day: "Done by 11:40", project: "Ends December 5" }, gone: { day: "x" } },
  };
  const current: TodaySnapshot = {
    date: "2026-12-14",
    values: { a: { day: "Done by 10:30", project: "Ends December 5" }, added: { day: "y" } },
  };

  it("labels a real yesterday and ignores identical or unknown spaces", () => {
    expect(sinceChanges(previous, current, "en")).toEqual([
      { workspaceId: "a", label: "Finish · since yesterday", before: "Done by 11:40", after: "Done by 10:30" },
    ]);
  });

  it("dates an older snapshot with Intl instead of calling it yesterday", () => {
    const older: TodaySnapshot = { date: "2026-12-10", values: { a: { day: "Done by 09:00" } } };
    expect(sinceChanges(older, current, "en")[0]?.label).toBe("Finish · since Dec 10");
    expect(sinceChanges(older, current, "fr")[0]?.label).toMatch(/^Fin · depuis le 10\s*déc\.$/);
  });

  it("formats both sides of an encoded change in the current language", () => {
    const before: TodaySnapshot = { date: "2026-12-13", values: { a: { day: "d:ok:700", project: "due:2026-12-05" } } };
    const after: TodaySnapshot = { date: "2026-12-14", values: { a: { day: "d:ok:630", project: "due:2026-12-09" } } };
    expect(sinceChanges(before, after, "en")).toEqual([
      {
        workspaceId: "a", label: "Finish · since yesterday",
        before: "Done by 11:40", after: "Done by 10:30",
      },
      {
        workspaceId: "a", label: "End date · since yesterday",
        before: "Ends December 5", after: "Ends December 9",
      },
    ]);
    expect(sinceChanges(before, after, "fr").map((change) => change.before)).toEqual(["Fin à 11:40", "Fin le 5 décembre"]);
  });

  it("compares legacy display strings in any language without faking a change", () => {
    const same = (day: string): TodaySnapshot => ({ date: "2026-12-13", values: { a: { day } } });
    expect(sinceChanges(same("Done by 10:30"), current, "en")).toEqual([]);
    expect(sinceChanges(same("Fin à 10:30"), current, "fr")).toEqual([]);
    expect(sinceChanges(same("Archived"), current, "en")).toEqual([]);
    expect(sinceChanges(same("Fin à 11:40"), current, "fr")).toEqual([
      { workspaceId: "a", label: "Fin · depuis hier", before: "Fin à 11:40", after: "Fin à 10:30" },
    ]);
  });

  it("returns nothing without a strictly earlier snapshot", () => {
    expect(sinceChanges(null, current, "en")).toEqual([]);
    expect(sinceChanges({ ...current, date: "2026-12-14" }, current, "en")).toEqual([]);
    expect(sinceChanges({ ...previous, date: "2026-12-15" }, current, "en")).toEqual([]);
  });
});
