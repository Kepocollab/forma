import { describe, expect, it } from "vitest";
import {
  cleanTags,
  emptyMediaBoardState,
  formatMediaDuration,
  makeExtraMediaId,
  parseMediaBoardState,
  removeMediaItem,
  reorderMediaItem,
  resolveMediaEntries,
  serializeMediaBoardState,
  upsertMediaMeta,
  validMediaId,
  type DeclaredMediaItem,
} from "./mediaModel";

const declared: DeclaredMediaItem[] = [
  { id: "hero", title: "Hero frame", kind: "image", caption: "Dark studio shot", tags: ["launch", "hero"] },
  { id: "clip-1", title: "Dial demo", kind: "video", caption: "12s continuous turn", tags: ["video", "dial"] },
  { id: "cut-2", title: "Mobile stack", kind: "image", tags: ["mobile"] },
];

describe("mediaModel", () => {
  it("parses empty/invalid strings into clean defaults and round-trips state", () => {
    expect(parseMediaBoardState("")).toEqual(emptyMediaBoardState());
    expect(parseMediaBoardState("{broken")).toEqual(emptyMediaBoardState());
    const sample = {
      ...emptyMediaBoardState(),
      view: "arc" as const,
      order: ["clip-1", "hero"],
      extras: [{ id: "custom-1", title: "Custom reel", kind: "video" as const }],
      edits: { hero: { caption: "Updated caption", tags: ["refined", "launch"] } },
      refs: { "clip-1": { assetId: "vid-abc", posterId: "vpst-abc", kind: "video" as const, mime: "video/mp4", durationSec: 12.4 } },
    };
    const serialized = serializeMediaBoardState(sample);
    expect(parseMediaBoardState(serialized)).toEqual(sample);
  });

  it("merges declared items with extras, respects custom order and removals", () => {
    const state = parseMediaBoardState(JSON.stringify({
      view: "grid",
      order: ["clip-1", "custom-1", "hero"],
      removed: ["cut-2"],
      extras: [{ id: "custom-1", title: "Behind the scenes", kind: "image" }],
      edits: { hero: { title: "Updated Hero" } },
    }));
    const resolved = resolveMediaEntries(declared, state);
    expect(resolved.map((e) => e.id)).toEqual(["clip-1", "custom-1", "hero"]);
    expect(resolved[2]?.title).toBe("Updated Hero");
  });

  it("reorders, edits metadata, and removes both declared and extra items cleanly", () => {
    let state = parseMediaBoardState(JSON.stringify({
      view: "grid",
      extras: [{ id: "extra-1", title: "Extra clip", kind: "video" }],
    }));
    const list = resolveMediaEntries(declared, state);
    state = reorderMediaItem(list, state, "cut-2", -1);
    expect(state.order).toEqual(["hero", "cut-2", "clip-1", "extra-1"]);

    state = upsertMediaMeta(state, "hero", { caption: "Crisp glass", tags: ["dark", "glass", "dark"] });
    const afterMeta = resolveMediaEntries(declared, state);
    expect(afterMeta.find((e) => e.id === "hero")?.caption).toBe("Crisp glass");
    expect(afterMeta.find((e) => e.id === "hero")?.tags).toEqual(["dark", "glass"]);

    const withoutExtra = removeMediaItem(state, "extra-1", true);
    expect(withoutExtra.extras).toHaveLength(0);
    expect(withoutExtra.removed).toEqual([]);

    const withoutDeclared = removeMediaItem(withoutExtra, "hero", false);
    expect(withoutDeclared.removed).toEqual(["hero"]);
    expect(resolveMediaEntries(declared, withoutDeclared).some((e) => e.id === "hero")).toBe(false);
  });

  it("validates ids, caps tags cleanly, generates unique slugs and formats duration", () => {
    expect(validMediaId("hero-1.png")).toBe(true);
    expect(validMediaId("../bad")).toBe(false);
    expect(cleanTags(["A", "a", "B", "C", "D", "E"])).toEqual(["A", "B", "C", "D"]);
    expect(makeExtraMediaId("Dial Demo!", new Set(["dial-demo", "dial-demo-2"]))).toBe("dial-demo-3");
    expect(formatMediaDuration(undefined)).toBe("");
    expect(formatMediaDuration(74.6)).toBe("1:15");
  });
});
