import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getImages } from "../../api/images";
import {
  cleanQuery as cleanQueryPure,
  commonsSearchUrl as commonsSearchUrlPure,
  parseCommonsImageSearch as parseCommonsImageSearchPure,
} from "./webImageSearchPure";
import {
  cleanQuery,
  commonsSearchUrl,
  isAllowedWebImageUrl,
  parseCommonsImageSearch,
  plainText,
  searchWebImages,
  sanitizeWebImages,
} from "./webImageSearch";

const THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Kyoto_room.jpg/960px-Kyoto_room.jpg";
const ORIGINAL = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto_room.jpg";
const SOURCE = "https://commons.wikimedia.org/wiki/File:Kyoto_room.jpg";

function commonsPayload(info: Record<string, unknown> = {}, title = "File:Kyoto_room.jpg") {
  return {
    query: {
      pages: {
        "42": {
          pageid: 42,
          title,
          imageinfo: [{
            mime: "image/jpeg", width: 1600, height: 1000, url: ORIGINAL, thumburl: THUMB, descriptionurl: SOURCE,
            extmetadata: {
              ObjectName: { value: "Kyoto cedar room" },
              Artist: { value: '<a href="https://example.org">Jane &amp; Co</a>' },
              LicenseShortName: { value: "CC BY-SA 4.0" },
            },
            ...info,
          }],
        },
      },
    },
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("isAllowedWebImageUrl", () => {
  it("accepts only https upload.wikimedia.org bitmap assets", () => {
    expect(isAllowedWebImageUrl(THUMB)).toBe(true);
    expect(isAllowedWebImageUrl(ORIGINAL)).toBe(true);
    expect(isAllowedWebImageUrl(`${ORIGINAL}?download=1#view`)).toBe(true);
    expect(isAllowedWebImageUrl("https://upload.wikimedia.org/wikipedia/commons/a/ab/Icon.svg")).toBe(false);
    expect(isAllowedWebImageUrl("http://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto_room.jpg")).toBe(false);
    expect(isAllowedWebImageUrl("https://upload.wikimedia.org.evil.test/wikipedia/commons/a/ab/Kyoto_room.jpg")).toBe(false);
    expect(isAllowedWebImageUrl("https://evil.test/wikipedia/commons/a/ab/Kyoto_room.jpg")).toBe(false);
    expect(isAllowedWebImageUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedWebImageUrl("data:text/html,<svg onload=alert(1)>")).toBe(false);
    expect(isAllowedWebImageUrl("https://upload.wikimedia.org/")).toBe(false);
  });
});

describe("plainText and cleanQuery", () => {
  it("strips HTML and entities, collapses whitespace and caps length", () => {
    expect(plainText('<a href="#">Jane &amp; Co</a>', 40)).toBe("Jane & Co");
    expect(plainText("  wax   &amp;  wane  ")).toBe("wax & wane");
    expect(plainText("cedar\u0001room")).toBe("cedar room");
    expect(plainText(42)).toBe("");
    expect(plainText("x".repeat(200), 10)).toHaveLength(10);
  });

  it("sanitizes short queries without control characters or private URLs", () => {
    expect(cleanQuery("  kyoto\n cedar\troom ")).toBe("kyoto cedar room");
    expect(cleanQuery("see https://example.com/private jane@example.com Kyoto")).toBe("see Kyoto");
    expect(cleanQuery("x".repeat(200))).toHaveLength(120);
    expect(commonsSearchUrl("Kyoto cedar", 4, true)).toContain("origin=*");
    expect(commonsSearchUrl("Kyoto cedar", 4, true)).toContain("gsrlimit=8");
  });
});

describe("parseCommonsImageSearch", () => {
  it("keeps high-resolution bitmaps and extracts clean title, credit, licence and page", () => {
    const [item] = parseCommonsImageSearch(commonsPayload(), 4);
    expect(item).toMatchObject({ thumbUrl: THUMB, url: ORIGINAL, title: "Kyoto cedar room", credit: "Jane & Co", license: "CC BY-SA 4.0", sourceUrl: SOURCE, width: 1600, height: 1000 });
  });

  it("rejects SVG, tiny thumbnails, unsafe hosts and duplicate URLs", () => {
    const payload = commonsPayload();
    const pages = payload.query.pages as Record<string, { pageid: number; title: string; imageinfo: Record<string, unknown>[] }>;
    pages["43"] = { pageid: 43, title: "File:Icon.svg", imageinfo: [{ mime: "image/svg+xml", width: 800, height: 800, url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Icon.svg", thumburl: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Icon.svg" }] };
    pages["44"] = { pageid: 44, title: "File:Tiny.jpg", imageinfo: [{ mime: "image/jpeg", width: 120, height: 90, url: ORIGINAL, thumburl: THUMB }] };
    pages["45"] = { pageid: 45, title: "File:Evil.jpg", imageinfo: [{ mime: "image/jpeg", width: 1600, height: 1000, url: "https://evil.test/a.jpg", thumburl: "https://upload.wikimedia.org.evil.test/a.jpg" }] };
    pages["46"] = { pageid: 46, title: "File:Same.jpg", imageinfo: [{ mime: "image/png", width: 1600, height: 1000, url: THUMB, thumburl: THUMB }] };
    const items = parseCommonsImageSearch(payload, 8);
    expect(items).toHaveLength(1);
    expect(items[0]?.thumbUrl).toBe(THUMB);
  });

  it("falls back to a Commons file page when descriptionurl is absent", () => {
    const [item] = parseCommonsImageSearch(commonsPayload({ descriptionurl: "" }, "File:Cedar room.jpg"), 1);
    expect(item?.sourceUrl.startsWith("https://commons.wikimedia.org/wiki/")).toBe(true);
  });

  it("normalizes new thumb hosts and strips tracking queries before the allowlist", () => {
    const [item] = parseCommonsImageSearch(commonsPayload({
      thumburl: `${THUMB.replace("https://upload.wikimedia.org/", "https://thumb.wikimedia.org/")}?utm_source=commons.wikimedia.org&utm_campaign=imageinfo`,
      url: `${ORIGINAL}?utm_source=commons.wikimedia.org`,
    }), 1);
    expect(item?.thumbUrl).toBe(THUMB);
    expect(item?.url).toBe(ORIGINAL);
    expect(isAllowedWebImageUrl(item?.thumbUrl ?? "")).toBe(true);
  });
});

describe("sanitizeWebImages", () => {
  it("drops hostile entries from an API payload", () => {
    const items = sanitizeWebImages([
      { id: "ok", title: "<b>Cedar</b>", thumbUrl: THUMB, url: ORIGINAL, sourceUrl: SOURCE, credit: "Jane", width: 1600, height: 1000 },
      { id: "bad", title: "Bad", thumbUrl: "javascript:alert(1)" },
      { id: "evil", title: "Evil", thumbUrl: "https://evil.test/a.jpg", sourceUrl: "https://evil.test/page" },
      { id: "page", title: "Wrong page", thumbUrl: THUMB, sourceUrl: "https://evil.test/page" },
    ], 4);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Cedar", credit: "Jane", sourceUrl: SOURCE, thumbUrl: THUMB });
  });
});

describe("GET /api/images", () => {
  it("serves allowlisted Commons thumbnails with the agreed cache and user agent", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const thumbNew = `${THUMB.replace("https://upload.wikimedia.org/", "https://thumb.wikimedia.org/")}?utm_source=commons`;
    vi.stubGlobal("fetch", vi.fn(async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify(commonsPayload({ thumburl: thumbNew, url: `${ORIGINAL}?utm_source=commons` })), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const response = await getImages(new Request("https://forma.app/api/images?q=Kyoto%20temple&limit=2"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    const body = await response.json() as { ok: boolean; items: Array<{ thumbUrl: string; url: string }> };
    expect(body.ok).toBe(true);
    expect(body.items[0]?.thumbUrl).toBe(THUMB);
    expect(body.items[0]?.url).toBe(ORIGINAL);
    expect(calls[0]?.url).toContain("gsrlimit=4");
    expect((calls[0]?.init?.headers as Record<string, string>)["User-Agent"]).toBe("TRAITAtelier/1.0");
  });

  it("keeps webImageSearchPure zero-alias for Vercel Node ESM and matches re-exported helpers", () => {
    const pureSrc = readFileSync(new URL("./webImageSearchPure.ts", import.meta.url), "utf8");
    const apiSrc = readFileSync(new URL("../../api/images.ts", import.meta.url), "utf8");
    expect(pureSrc).not.toContain("@/");
    expect(apiSrc).toContain('../src/engine/webImageSearchPure.js');
    expect(cleanQueryPure("  kyoto\troom ")).toBe("kyoto room");
    expect(commonsSearchUrlPure("kyoto", 2, false)).not.toContain("origin=*");
    expect(parseCommonsImageSearchPure(commonsPayload(), 1)).toHaveLength(1);
  });

  it("rejects an underspecified query without calling upstream", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await getImages(new Request("https://forma.app/api/images?q=a"));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("searchWebImages", () => {  it("uses /api/images first, sanitizes the JSON and caches the query", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ ok: true, items: [
        { id: "ok", title: "Cedar", thumbUrl: THUMB, url: ORIGINAL, sourceUrl: SOURCE, credit: "<b>Jane</b>", license: "CC0", width: 1600, height: 1000 },
        { id: "bad", title: "Bad", thumbUrl: "javascript:alert(1)" },
        { id: "evil", title: "Evil", thumbUrl: "https://evil.test/a.jpg" },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const first = await searchWebImages("Cache cedar room", 4);
    const second = await searchWebImages("Cache cedar room", 4);
    expect(first).toHaveLength(1);
    expect(first[0]?.credit).toBe("Jane");
    expect(second).toBe(first);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/api/images?q=Cache%20cedar%20room&limit=4");
  });

  it("caches a successful abortable search so reopening is instant", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      return new Response(JSON.stringify({ ok: true, items: [{ id: "ok", title: "Cedar", thumbUrl: THUMB, url: ORIGINAL, sourceUrl: SOURCE, credit: "Jane", license: "CC0", width: 1600, height: 1000 }] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const ctrl = new AbortController();
    const first = await searchWebImages("Signal cache probe", 2, ctrl.signal);
    await Promise.resolve();
    const second = await searchWebImages("Signal cache probe", 2);
    expect(first).toHaveLength(1);
    expect(second).toBe(first);
    expect(calls).toBe(1);
  });

  it("does not re-query Commons when the serverless route answers with an empty verified list", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ ok: true, items: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await expect(searchWebImages("Empty cedar probe", 2)).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("falls back to the keyless CORS Commons endpoint when the serverless route is absent", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("/api/images")) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(commonsPayload()), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const items = await searchWebImages("Fallback cedars", 2);
    expect(items[0]?.thumbUrl).toBe(THUMB);
    expect(calls[1]).toContain("commons.wikimedia.org/w/api.php");
    expect(calls[1]).toContain("origin=*");
  });

  it("returns an empty list offline and rejects an already-aborted signal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(searchWebImages("Offline cedar", 2)).resolves.toEqual([]);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(searchWebImages("Aborted cedar", 2, ctrl.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
