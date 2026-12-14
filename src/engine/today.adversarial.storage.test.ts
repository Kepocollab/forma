import { describe, expect, it } from "vitest";
import { TODAY_SNAPSHOT_KEY, readSnapshots, recordToday, type TodaySnapshot } from "./todaySnapshot";

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

class QuotaStorage extends MemoryStorage {
  override setItem() { throw new DOMException("full", "QuotaExceededError"); }
}

describe("adversarial: snapshot storage", () => {
  it.each([
    ["non-JSON", "{oops"], ["object", JSON.stringify({ date: "2026-12-13", values: {} })], ["number", "42"],
    ["null", "null"], ["wrong shapes", JSON.stringify([{ date: 20261213 }, { date: "2026-12-13", values: [] },
      { date: "2026-12-13", values: { a: [1], b: { day: { x: 1 } }, c: "s" } }, { date: " 2026-12-13x" }])],
    ["deep junk", JSON.stringify([[[]], true, "x".repeat(1000)])],
  ])("reads %s storage without throwing", (_name, raw) => {
    const storage = new MemoryStorage();
    storage.setItem(TODAY_SNAPSHOT_KEY, raw);
    expect(() => readSnapshots(storage)).not.toThrow();
    for (const snap of readSnapshots(storage)) for (const record of Object.values(snap.values)) {
      for (const value of Object.values(record)) expect(typeof value).toBe("string");
    }
    expect(() => recordToday(storage, { date: "2026-12-14", values: {} })).not.toThrow();
  });

  it("QuotaExceededError on write never throws and leaves reads working", () => {
    const storage = new QuotaStorage();
    expect(() => recordToday(storage, { date: "2026-12-14", values: { a: { day: "Done by 10:00" } } })).not.toThrow();
    expect(readSnapshots(storage)).toEqual([]);
  });

  it("throwing getItem and a throwing localStorage getter never throw", () => {
    const hostile = new MemoryStorage();
    hostile.getItem = () => { throw new Error("SecurityError"); };
    expect(readSnapshots(hostile)).toEqual([]);
    expect(() => recordToday(hostile, { date: "2026-12-14", values: {} })).not.toThrow();
    expect(recordToday(undefined, { date: "not-a-date", values: {} })).toBeNull();
  });

  it("two tabs recording the same date keep the first write and agree on the previous day", () => {
    const shared = new MemoryStorage();
    const yesterday: TodaySnapshot = { date: "2026-12-13", values: { a: { day: "Done by 09:00" } } };
    recordToday(shared, yesterday);
    const tabA = recordToday(shared, { date: "2026-12-14", values: { a: { day: "Done by 10:00" } } });
    const tabB = recordToday(shared, { date: "2026-12-14", values: { a: { day: "Done by 12:00" } } });
    expect(tabA).toEqual(yesterday);
    expect(tabB).toEqual(yesterday);
    expect(readSnapshots(shared).filter((s) => s.date === "2026-12-14")).toEqual([
      { date: "2026-12-14", values: { a: { day: "Done by 10:00" } } },
    ]);
  });

  it("keeps only the newest eight after twelve daily writes and still returns yesterday", () => {
    const storage = new MemoryStorage();
    let previous: TodaySnapshot | null = null;
    for (let day = 1; day <= 12; day += 1) {
      previous = recordToday(storage, { date: `2026-12-${String(day).padStart(2, "0")}`, values: {} });
    }
    expect(previous?.date).toBe("2026-12-11");
    const kept = readSnapshots(storage);
    expect(kept.map((s) => s.date)).toEqual(Array.from({ length: 8 }, (_, i) => `2026-12-${String(i + 5).padStart(2, "0")}`));
    expect((JSON.parse(storage.getItem(TODAY_SNAPSHOT_KEY) ?? "[]") as unknown[]).length).toBe(8);
  });
});
