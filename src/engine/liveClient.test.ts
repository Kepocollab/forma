import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIVE_STATUS,
  LiveStreamError,
  clearLiveKey,
  configureLiveKey,
  extractTitleFromOpenUi,
  fetchLiveStatus,
  hasSessionLiveKey,
  streamLiveOpenUi,
} from "./liveClient";

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function deltaFrame(delta: string): string {
  return `event: delta\ndata: ${JSON.stringify({ delta })}\n\n`;
}

function openAiDelta(delta: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
}

function stream(options: { prompt?: string; onChunk?: () => void } = {}) {
  return streamLiveOpenUi({
    prompt: options.prompt ?? "Build my runway surface",
    signal: new AbortController().signal,
    onChunk: options.onChunk ?? (() => undefined),
  });
}

afterEach(async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("cleanup"))));
  await clearLiveKey();
  vi.unstubAllGlobals();
});

describe("fetchLiveStatus", () => {
  it("reads a well-formed gateway status with its source", async () => {
    const payload = {
      available: true,
      provider: "openui-gateway",
      model: "openai/gpt-4.1-mini",
      models: ["openai/gpt-4.1-mini", "openai/gpt-4.1"],
      source: "session",
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(payload)))));
    await expect(fetchLiveStatus()).resolves.toEqual(payload);
  });

  it("infers env for legacy payloads and falls back on failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({
        available: true,
        provider: "openai-compatible",
        model: "gpt-4.1-mini",
        models: ["gpt-4.1-mini"],
      })))),
    );
    await expect(fetchLiveStatus()).resolves.toMatchObject({ source: "env" });

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await expect(fetchLiveStatus()).resolves.toEqual(DEFAULT_LIVE_STATUS);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ available: "yes" })))));
    await expect(fetchLiveStatus()).resolves.toEqual(DEFAULT_LIVE_STATUS);
  });
});

describe("extractTitleFromOpenUi", () => {
  it("prefers the SurfaceHeader title and trims long prompts", () => {
    expect(extractTitleFromOpenUi('head = SurfaceHeader("Runway", "Plan")', "ignored")).toBe("Runway");
    expect(extractTitleFromOpenUi("", "  Model my monthly   savings  ")).toBe("Model my monthly savings");
    expect(extractTitleFromOpenUi("", "x".repeat(60))).toHaveLength(48);
    expect(extractTitleFromOpenUi("", "   ")).toBe("Live surface");
  });
});

describe("configureLiveKey", () => {
  it("prefers Rust RAM storage and never keeps a browser key", async () => {
    const payload = {
      available: true,
      provider: "openui-gateway",
      model: "openai/gpt-4.1-mini",
      models: ["openai/gpt-4.1-mini"],
      source: "session",
    };
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(JSON.stringify(payload))),
    );
    vi.stubGlobal("fetch", fetchMock);

    const status = await configureLiveKey({ apiKey: "demo-session-key", provider: "openui-gateway" });
    expect(status).toEqual(payload);
    expect(hasSessionLiveKey()).toBe(false);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/live/config");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { apiKey: string };
    expect(body.apiKey).toBe("demo-session-key");
  });

  it("keeps the key in RAM when the static deploy returns 404", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("not found", { status: 404 }))));
    const status = await configureLiveKey({ apiKey: "demo-static-key", provider: "openai-compatible" });
    expect(status).toEqual({
      available: true,
      provider: "openai-compatible",
      model: "gpt-4.1-mini",
      models: ["gpt-4.1-mini"],
      source: "browser",
    });
    expect(hasSessionLiveKey()).toBe(true);

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await expect(fetchLiveStatus()).resolves.toMatchObject({ available: true, source: "browser" });

    await clearLiveKey();
    expect(hasSessionLiveKey()).toBe(false);
  });

  it("falls back to the browser key behind a Vite 500 proxy page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("<html>proxy error</html>", { status: 500 }))),
    );
    const status = await configureLiveKey({ apiKey: "demo-proxy-key", provider: "openui-gateway" });
    expect(status).toMatchObject({ available: true, source: "browser", provider: "openui-gateway" });
    expect(hasSessionLiveKey()).toBe(true);
  });

  it("surfaces a genuine server rejection instead of hiding it", async () => {
    const payload = { error: { type: "invalid_api_key", message: "apiKey must be a non-empty string." } };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(payload), { status: 400 }))),
    );
    const failure = await configureLiveKey({ apiKey: "demo-bad-key", provider: "openui-gateway" })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({
      type: "invalid_api_key",
      message: "apiKey must be a non-empty string.",
      status: 400,
    });
    expect(hasSessionLiveKey()).toBe(false);
  });

  it("rejects an empty key", async () => {
    await expect(configureLiveKey({ apiKey: "  ", provider: "openui-gateway" })).rejects.toThrow("API key");
  });
});

describe("streamLiveOpenUi", () => {
  it("streams delta frames, strips a markdown fence and extracts the title", async () => {
    const program = 'root = Surface([head])\nhead = SurfaceHeader("Runway", "Plan")\nmetric = MetricTile("Cash", @FormatCurrency(1))';
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(sseResponse([
        deltaFrame("```openui\nroot = Surface([head])\n"),
        deltaFrame('head = SurfaceHeader("Runway", "Plan")\n'),
        deltaFrame('metric = MetricTile("Cash", @FormatCurrency(1))\n```'),
        'event: done\ndata: {"ok":true}\n\n',
      ]))),
    );
    const chunks: string[] = [];
    const lines: number[] = [];
    const titles: string[] = [];

    const result = await streamLiveOpenUi({
      prompt: "Build my runway surface",
      signal: new AbortController().signal,
      onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
        expect(engine).toBe("live-gateway");
        expect(ttfcMs).not.toBeNull();
        chunks.push(fullCode);
        lines.push(linesReceived);
      },
      onMeta: (meta) => titles.push(meta.title),
    });

    expect(result.code).toBe(program);
    expect(chunks.at(-1)).toBe(program);
    expect(chunks[0]?.startsWith("```")).toBe(false);
    expect(lines.at(-1)).toBe(3);
    expect(result.title).toBe("Runway");
    expect(titles.at(-1)).toBe("Runway");
    expect(result.metrics.engine).toBe("live-gateway");
    expect(result.scenarioId).toBe("live");
    expect(result.metrics.ttfcMs).not.toBeNull();
  });

  it("streams directly from the provider when only a RAM browser key exists", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await configureLiveKey({
      apiKey: "demo-browser-key",
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "gpt-4.1-mini",
    });

    const program = 'root = Surface([head])\nhead = SurfaceHeader("Japan Trip Budget", "Plan")';
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(sseResponse([
      openAiDelta("root = Surface([head])\n"),
      openAiDelta('head = SurfaceHeader("Japan Trip Budget", "Plan")'),
      "data: [DONE]\n\n",
    ])));
    vi.stubGlobal("fetch", fetchMock);

    const result = await streamLiveOpenUi({
      prompt: "Plan a Japan trip",
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://provider.example/v1/chat/completions");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer demo-browser-key");
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      stream: boolean;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.stream).toBe(true);
    expect(body.model).toBe("gpt-4.1-mini");
    expect(body.messages[0]?.role).toBe("system");
    expect((body.messages[0]?.content.length ?? 0)).toBeGreaterThan(100);
    expect(result.code).toBe(program);
    expect(result.title).toBe("Japan Trip Budget");
    expect(result.metrics.engine).toBe("live-gateway");
  });

  it("preserves an HTTP 429 limit_exceeded error verbatim", async () => {
    const payload = { error: { type: "limit_exceeded", message: "Daily live limit reached." } };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(payload), { status: 429 }))),
    );

    const failure = await stream({}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({
      type: "limit_exceeded",
      message: "Daily live limit reached.",
      status: 429,
    });
  });

  it("preserves an in-stream byok_key_rejected error verbatim", async () => {
    const errorFrame = {
      error: { type: "byok_key_rejected", message: "The provided key was rejected.", code: "invalid_api_key" },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(sseResponse([
        deltaFrame("root = Surface([head])\n"),
        `event: error\ndata: ${JSON.stringify(errorFrame)}\n\n`,
      ]))),
    );

    const failure = await stream({}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({
      type: "byok_key_rejected",
      message: "The provided key was rejected.",
    });
  });
});
