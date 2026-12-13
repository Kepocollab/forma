import { createStore } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { beginRangeTransaction, projectRangeSnapshot } from "./formaRangeTransaction";

function renderer(owner = "work", initial = 120) {
  const store = createStore();
  store.set("$heat", initial);
  store.set("$fan", 2);
  let disk = store.getSnapshot();
  const saved: Record<string, unknown>[] = [];
  const publish = (raw: Record<string, unknown>) => {
    const clean = projectRangeSnapshot(owner, raw, disk, publish);
    if (!clean) return;
    disk = clean;
    saved.push(clean);
  };
  store.subscribe(() => publish(store.getSnapshot()));
  let invalidated = 0;
  return { store, saved, disk: () => disk, invalidated: () => invalidated,
    begin: (start = initial) => beginRangeTransaction({
      owner, key: "$heat", startValue: start, write: value => store.set("$heat", value),
      invalidate: () => { invalidated += 1; },
    })!,
  };
}

describe("a range preview updates its real OpenUI store without becoming a saved edit", () => {
  it("shows the moving value but never writes a canceled gesture, including late pointer actions", () => {
    const r = renderer();
    const g = r.begin();
    g.preview(147);
    expect(r.store.get("$heat")).toBe(147);
    expect(r.disk().$heat).toBe(120);
    expect(r.saved).toEqual([]);
    g.preview(175);
    g.cancel();
    expect(r.store.get("$heat")).toBe(120);
    expect(r.saved).toEqual([]);
    g.preview(188);
    g.commit();
    expect(r.store.get("$heat")).toBe(120);
    expect(r.saved).toEqual([]);
  });

  it("persists the final visible value exactly once on release, even though the SDK won't re-emit it", () => {
    const r = renderer();
    const g = r.begin();
    g.preview(146.8);
    g.preview(167);
    g.commit();
    g.commit();
    expect(r.saved).toEqual([{ $heat: 167, $fan: 2 }]);
  });

  it("allows a simultaneous unrelated edit without allowing the tentative temperature onto disk", () => {
    const r = renderer();
    const g = r.begin();
    g.preview(151);
    r.store.set("$fan", 3);
    expect(r.store.get("$heat")).toBe(151);
    expect(r.saved).toEqual([{ $heat: 120, $fan: 3 }]);
    g.commit();
    expect(r.saved).toEqual([{ $heat: 120, $fan: 3 }, { $heat: 151, $fan: 3 }]);
  });

  it("lets a genuine edit of the same value take precedence, even after another pointer-up or cancel", () => {
    const r = renderer();
    const g = r.begin();
    g.preview(174);
    r.store.set("$heat", 80);
    expect(r.invalidated()).toBe(1);
    g.preview(218);
    g.cancel();
    g.commit();
    expect(r.store.get("$heat")).toBe(80);
    expect(r.saved).toEqual([{ $heat: 80, $fan: 2 }]);
  });

  it("cannot resume a discarded gesture after a workspace is replaced", () => {
    const a = renderer("left"), b = renderer("right", 156);
    const g = a.begin();
    const h = b.begin();
    g.preview(170);
    h.preview(200);
    g.abandon();
    h.commit();
    expect(a.saved).toEqual([]);
    expect(b.saved).toEqual([{ $heat: 200, $fan: 2 }]);
    g.commit();
    expect(a.saved).toEqual([]);
    a.store.set("$heat", 120);
    a.store.set("$heat", 70);
    expect(a.disk().$heat).toBe(70);
  });

  it("restores the actual out of band value rather than clamping old data when a gesture is interrupted", () => {
    const r = renderer("custom", 999);
    const g = r.begin();
    g.preview(210);
    g.cancel();
    expect(r.store.get("$heat")).toBe(999);
    expect(r.saved).toEqual([]);
  });
});

