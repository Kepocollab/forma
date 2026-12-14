import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Renderer } from "@openuidev/react-lang";
import { parseFormaProgram } from "@/engine/openuiParser";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";
import { MediaStageCard } from "./MediaStageCard";
import {
  attachRemoteMedia, emptyMediaBoardState, mergeRemotePhotos, parseMediaBoardState, pendingRemoteQueries,
  remoteMediaFrom, removeMediaItem, resolveMediaEntries, serializeMediaBoardState, type DeclaredMediaItem, type ResolvedMediaEntry,
} from "./mediaModel";

const THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Kyoto_room.jpg/960px-Kyoto_room.jpg";
const SOURCE = "https://commons.wikimedia.org/wiki/File:Kyoto_room.jpg";

const entry: ResolvedMediaEntry = {
  id: "hero",
  title: "Hero frame",
  kind: "image",
  caption: "Studio lighting pass",
  tags: ["launch", "studio"],
  aspect: "auto",
  note: "",
  isExtra: false,
};

function cardHtml(overrides: Partial<ResolvedMediaEntry> = {}, locked = false, posterUrl?: string, webFailed = false) {
  return renderToStaticMarkup(
    <MediaStageCard
      workspaceId="ws-1"
      entry={{ ...entry, ...overrides }}
      index={0}
      total={2}
      posterUrl={posterUrl}
      webFailed={webFailed}
      fr={false}
      locked={locked}
      onInspect={() => {}}
      onAttachFile={() => {}}
      onMove={() => {}}
      onRemove={() => {}}
    />,
  );
}

describe("MediaItem imageQuery schema", () => {
  it("parses an 8th imageQuery prop with zero parser errors", () => {
    const program = [
      'board = MediaBoard("Moodboard", [m1, m2], $media, "en")',
      "$media = \"{}\"",
      "root = Surface([board])",
      'm1 = MediaItem("kyoto", "Cedar room", "image", "Quiet joinery", ["calm"], "landscape", null, "Kyoto cedar room")',
      'm2 = MediaItem("temple", "Temple gate", "image", "", [], "portrait")',
    ].join("\n");
    const parsed = parseFormaProgram(program);
    expect(parsed.root).not.toBeNull();
    expect(parsed.meta.errors).toHaveLength(0);
    expect(parsed.meta.unresolved).toHaveLength(0);
    expect(parsed.meta.orphaned).toHaveLength(0);
  });

  it("renders the board shell and web-photo control through the real Renderer", () => {
    const code = [
      'root = Surface([board])',
      '$media = "{}"',
      'board = MediaBoard("Moodboard", [m1], $media, "en")',
      'm1 = MediaItem("kyoto", "Cedar room", "image", "Quiet joinery", ["calm"], "landscape", null, "Kyoto cedar room")',
    ].join("\n");
    const host = { readOnly: false, run: null, progress: null, workspaceId: "ws-test", lang: "en" as const, stop() {}, regenerate() {} };
    const html = renderToStaticMarkup(
      <FormaHostContext.Provider value={host}>
        <Renderer response={code} library={formaLibrary} publishObservability={false} />
      </FormaHostContext.Provider>,
    );
    expect(html).toContain('data-testid="media-board"');
    expect(html).toContain('data-testid="media-web-toggle"');
    expect(html).toContain('data-testid="media-web-finder"');
  });
});

describe("MediaStageCard", () => {
  it("keeps resting card chrome concise without duplicate open buttons", () => {
    const html = cardHtml();
    expect(html).toContain('data-testid="media-card-hero"');
    expect(html).toContain("Hero frame");
    expect(html).toContain("Studio lighting pass");
    expect(html).toContain("launch · studio");
    expect(html).toContain('aria-label="Inspect Hero frame"');
    expect(html).not.toContain('aria-label="Open Hero frame"');
    expect(html).toContain('aria-label="Remove Hero frame"');
  });

  it("renders a verified web photo with its aspect, muted shimmer state and credit-free card", () => {
    const html = cardHtml({ remoteUrl: THUMB, credit: "Jane", sourceUrl: SOURCE, aspect: "portrait" });
    expect(html).toContain(`src="${THUMB}"`);
    expect(html).toContain('data-aspect="portrait"');
    expect(html).toContain('data-state="loading"');
    expect(html).toContain('data-remote="true"');
    expect(html).toContain("fm-media-shimmer");
    expect(html).not.toContain("Jane");
    expect(html).not.toContain("Local preview empty");
  });

  it("never renders an unsafe remote URL and shows a calm fallback instead", () => {
    const html = cardHtml({ remoteUrl: "https://evil.test/wikipedia/commons/a/ab/Kyoto_room.jpg" });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("evil.test");
    expect(html).toContain('data-testid="media-fallback-hero"');
    expect(html).toContain("Photo unavailable");
  });

  it("shows the local empty state without a broken image icon", () => {
    const html = cardHtml();
    expect(html).not.toContain("<img");
    expect(html).toContain('data-testid="media-fallback-hero"');
    expect(html).toContain("Drop or attach media");
  });

  it("shows a calm shimmer while a declared imageQuery resolves", () => {
    const html = cardHtml({ imageQuery: "Kyoto cedar room" });
    expect(html).toContain("Loading photo…");
    expect(html).toContain("fm-media-shimmer");
    expect(html).not.toContain("<img");
  });

  it("stops the shimmer and states the web fallback after a failed resolve", () => {
    const html = cardHtml({ imageQuery: "Kyoto cedar room" }, false, undefined, true);
    expect(html).toContain("Web photo unavailable");
    expect(html).not.toContain("fm-media-shimmer");
    expect(html).not.toContain("<img");
  });

  it("renders a local poster immediately without the web shimmer or reveal state", () => {
    const html = cardHtml({}, false, "blob:forma-poster-hero");
    expect(html).toContain('src="blob:forma-poster-hero"');
    expect(html).not.toContain('data-state="loading"');
    expect(html).not.toContain("fm-media-shimmer");
  });
});

describe("media board remote persistence", () => {
  const photo = { title: "Kyoto cedar room", thumbUrl: THUMB, credit: "<b>Jane</b>", sourceUrl: SOURCE, width: 1600, height: 1000 };
  const declared: DeclaredMediaItem[] = [{ id: "hero", title: "Hero", kind: "image", imageQuery: "Kyoto cedar room" }];

  it("attaches a verified web photo as extra state with a matching aspect and clean credit", () => {
    const attached = attachRemoteMedia(emptyMediaBoardState(), photo, new Set());
    expect(attached?.id).toBe("kyoto-cedar-room");
    if (!attached) return;
    const [resolved] = resolveMediaEntries([], attached.state);
    expect(resolved?.remoteUrl).toBe(THUMB);
    expect(resolved?.credit).toBe("Jane");
    expect(resolved?.sourceUrl).toBe(SOURCE);
    expect(resolved?.aspect).toBe("landscape");
    expect(pendingRemoteQueries(resolved ? [resolved] : [])).toEqual([]);
    const removed = { ...emptyMediaBoardState(), removed: ["kyoto-cedar-room"] };
    expect(attachRemoteMedia(removed, photo, new Set())?.id).toBe("kyoto-cedar-room-2");
  });

  it("rejects unsafe web URLs at both the photo and the state boundary", () => {
    expect(remoteMediaFrom({ ...photo, thumbUrl: "javascript:alert(1)" })).toBeNull();
    expect(remoteMediaFrom({ ...photo, thumbUrl: "https://evil.test/a.jpg" })).toBeNull();
    expect(attachRemoteMedia(emptyMediaBoardState(), { ...photo, thumbUrl: "https://evil.test/a.jpg" }, new Set())).toBeNull();
  });

  it("parses only allowlisted persisted photos and keeps declared imageQuery pending until resolved", () => {
    const state = parseMediaBoardState(JSON.stringify({
      remote: {
        hero: { url: THUMB, credit: "<i>Jane</i>", sourceUrl: SOURCE, width: 1600, height: 1000 },
        ghost: { url: "https://evil.test/a.jpg" },
        insecure: { url: "http://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto_room.jpg" },
      },
    }));
    expect(state.remote.hero?.url).toBe(THUMB);
    expect(state.remote.hero?.credit).toBe("Jane");
    expect(state.remote.ghost).toBeUndefined();
    expect(state.remote.insecure).toBeUndefined();

    const pending = resolveMediaEntries(declared, state);
    expect(pending[0]?.imageQuery).toBe("Kyoto cedar room");
    expect(pending[0]?.remoteUrl).toBe(THUMB);
    expect(pendingRemoteQueries(pending)).toEqual([]);

    const unresolved = resolveMediaEntries(declared, emptyMediaBoardState());
    expect(pendingRemoteQueries(unresolved)).toEqual([{ id: "hero", query: "Kyoto cedar room" }]);

    const round = parseMediaBoardState(serializeMediaBoardState(state));
    expect(round.remote).toEqual(state.remote);
  });

  it("clears the persisted web photo when the item is removed", () => {
    const attached = attachRemoteMedia(emptyMediaBoardState(), photo, new Set());
    if (!attached) throw new Error("expected a verified photo");
    const cleaned = removeMediaItem(attached.state, attached.id, true);
    expect(cleaned.remote[attached.id]).toBeUndefined();
    expect(cleaned.extras).toHaveLength(0);
  });

  it("merges auto-resolved photos once, skips removed items and persists through serialization", () => {
    const remote = { url: THUMB, credit: "Jane", license: "CC0", sourceUrl: SOURCE };
    const merged = mergeRemotePhotos(emptyMediaBoardState(), { hero: remote });
    expect(merged.remote.hero).toEqual(remote);
    const kept = mergeRemotePhotos(merged, { hero: { url: `${THUMB}?second=1` }, other: remote });
    expect(kept.remote.hero?.url).toBe(THUMB);
    expect(kept.remote.other?.url).toBe(THUMB);
    const removed = { ...emptyMediaBoardState(), removed: ["hero"] };
    expect(mergeRemotePhotos(removed, { hero: remote })).toBe(removed);
    const unsafe = mergeRemotePhotos(emptyMediaBoardState(), { hero: { url: "javascript:alert(1)" } });
    expect(unsafe.remote.hero).toBeUndefined();
    expect(parseMediaBoardState(serializeMediaBoardState(merged)).remote.hero?.url).toBe(THUMB);
  });
});
