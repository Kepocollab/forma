import { afterEach, describe, expect, it } from "vitest";
import { linkWindowById, linkWindows, pickWindow, realWindowTargets, setRealWindows, subscribeWindowTargets, surfaceColor } from "./windowTargets";

const win = (id: string, app: string, title: string, x: number, y: number, w = 400, h = 300) => ({
  id, app, title, pid: 42, windowId: Number(id.replace("real-", "")), x, y, w, h,
});

describe("real macOS window targets", () => {
  afterEach(() => setRealWindows([]));

  it("publishes any real app window and lets Trait link to its top surface", () => {
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140)]);
    const targets = linkWindows();
    expect(targets).toHaveLength(1);
    expect(targets[0] && { kind: targets[0].kind, el: targets[0].el, title: targets[0].title, app: targets[0].app })
      .toEqual({ kind: "real", el: null, title: "notes.txt", app: "TextEdit" });
    expect(realWindowTargets()[0]?.windowId).toBe(1);
    const picked = pickWindow([{ x: 240, y: 146 }], null);
    expect(picked?.id).toBe("real-1");
    expect(linkWindowById("real-1")?.rect).toEqual({ x: 100, y: 140, w: 400, h: 300 });
    expect(surfaceColor(null)).toMatch(/rgb|#/);
  });

  it("falls back to the app name when the title needs Screen Recording, and skips tiny windows", () => {
    setRealWindows([win("real-2", "Finder", "", 40, 90, 500, 320), win("real-3", "Dock", "", 0, 0, 30, 20)]);
    expect(linkWindowById("real-2")?.title).toBe("Finder");
    expect(linkWindowById("real-3")).toBeNull();
  });

  it("stacks real windows front-to-back below Forma's own overlay windows", () => {
    setRealWindows([win("real-1", "TextEdit", "front", 100, 140), win("real-2", "Finder", "back", 120, 160)]);
    const all = realWindowTargets();
    expect(all[0]?.z).toBeGreaterThan(all[1]?.z ?? 0);
    // Overlapping real windows: the front one wins unless it is held off.
    expect(pickWindow([{ x: 200, y: 146 }], null)?.id).toBe("real-1");
  });

  it("notifies subscribers only when a window moves or closes", () => {
    let calls = 0;
    const off = subscribeWindowTargets(() => { calls += 1; });
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140)]);
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140.1)]);
    expect(calls).toBe(1);
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 180, 140)]);
    expect(calls).toBe(2);
    setRealWindows([]);
    expect(calls).toBe(3);
    expect(linkWindows()).toEqual([]);
    off();
  });
});
