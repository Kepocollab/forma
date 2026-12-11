import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIVE_STATUS,
  LiveStreamError,
  extractTitleFromOpenUi,
  fetchLiveStatus,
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

function stream(options: { prompt?: string; onChunk?: () => void } = {}) {
  return streamLiveOpenUi({
    prompt: options.prompt ?? "Build my runway surface",
    signal: new AbortController().signal,
    onChunk: options.onChunk ?? (() => undefined),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchLiveStatus", () => {
  it("reads a well-formed gateway status", async () => {
    const payload = {
      available: true,
      provider: "openui-gateway",
      model: "openai/gpt-4.1-mini",
      models: ["openai/gpt-4.1-mini", "openai/gpt-4.1"],
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(payload)))));
    await expect(fetchLiveStatus()).resolves.toEqual(payload);
  });

  it("falls back to the default status for failures and bad shapes", async () => {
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
