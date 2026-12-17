import { afterEach, describe, expect, it, vi } from "vitest";
import { POST, buildLiveStatus, isPublicHttpsBaseUrl } from "../../api/live";
import { DEFAULT_LIVE_STATUS, LiveStreamError, clearLiveKey, configureLiveKey, extractTitleFromOpenUi, fetchLiveStatus, hasSessionLiveKey, streamLiveOpenUi, streamLivePatch } from "./liveClient";
import { OPENAI_DEFAULT_MODEL } from "./liveShared";
import { validateOpenUiProgram } from "./liveRepair";
import { backendProbeKnownUnavailable } from "./transport";
import { loadWorkspaces, saveWorkspace } from "./workspaceStore";

type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const GATEWAY_STATUS = { available: true, provider: "openui-gateway", model: "openai/gpt-4.1-mini", models: ["openai/gpt-4.1-mini", "openai/gpt-4.1"], source: "session" };

function stubFetch(impl: FetchImpl) { const mock = vi.fn(impl); vi.stubGlobal("fetch", mock); return mock; }
function jsonFetch(payload: unknown, status = 200) { return stubFetch(() => Promise.resolve(new Response(JSON.stringify(payload), { status }))); }
function rejectFetch(): Promise<Response> { return Promise.reject(new Error("offline")); }
function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(controller) { for (const frame of frames) controller.enqueue(encoder.encode(frame)); controller.close(); } });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
function deltaFrame(delta: string): string { return `event: delta\ndata: ${JSON.stringify({ delta })}\n\n`; }
function openAiDelta(delta: string): string { return `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`; }
function stream(options: { prompt?: string; onChunk?: () => void } = {}) {
  return streamLiveOpenUi({ prompt: options.prompt ?? "Build my runway surface", signal: new AbortController().signal, onChunk: options.onChunk ?? (() => undefined) });
}
async function useBrowserKey(): Promise<void> {
  stubFetch(rejectFetch);
  await configureLiveKey({ apiKey: "demo-browser-key", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "gpt-4.1-mini" });
}

afterEach(async () => {
  vi.stubGlobal("fetch", vi.fn(rejectFetch));
  await clearLiveKey();
  vi.unstubAllGlobals();
});

describe("fetchLiveStatus", () => {
  it("reads a well-formed gateway status with its source", async () => {
    jsonFetch(GATEWAY_STATUS);
    await expect(fetchLiveStatus()).resolves.toEqual(GATEWAY_STATUS);
  });

  it("keeps the statelessProxy marker from the Vercel proxy", async () => {
    jsonFetch({ ...GATEWAY_STATUS, source: "env", statelessProxy: true });
    await expect(fetchLiveStatus()).resolves.toEqual({ ...GATEWAY_STATUS, source: "env", statelessProxy: true });
  });

  it("infers env for legacy payloads and falls back on failures", async () => {
    jsonFetch({ available: true, provider: "openai-compatible", model: "gpt-4.1-mini", models: ["gpt-4.1-mini"] });
    await expect(fetchLiveStatus()).resolves.toMatchObject({ source: "env" });
    stubFetch(rejectFetch);
    await expect(fetchLiveStatus()).resolves.toEqual(DEFAULT_LIVE_STATUS);
    jsonFetch({ available: "yes" });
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
    const fetchMock = jsonFetch(GATEWAY_STATUS);
    const status = await configureLiveKey({ apiKey: "demo-session-key", provider: "openui-gateway" });
    expect(status).toEqual(GATEWAY_STATUS); expect(hasSessionLiveKey()).toBe(false); expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/live/config");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect((JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { apiKey: string }).apiKey).toBe("demo-session-key");
  });

  it("keeps the key in RAM when the static deploy returns 404", async () => {
    stubFetch(() => Promise.resolve(new Response("not found", { status: 404 })));
    const status = await configureLiveKey({ apiKey: "demo-static-key", provider: "openai-compatible" });
    expect(status).toEqual({ available: true, provider: "openai-compatible", model: OPENAI_DEFAULT_MODEL, models: [OPENAI_DEFAULT_MODEL], source: "browser" });
    expect(hasSessionLiveKey()).toBe(true);
    stubFetch(rejectFetch);
    await expect(fetchLiveStatus()).resolves.toMatchObject({ available: true, source: "browser" });
    await clearLiveKey();
    expect(hasSessionLiveKey()).toBe(false);
  });

  it("falls back to the browser key behind a Vite 500 proxy page", async () => {
    stubFetch(() => Promise.resolve(new Response("<html>proxy error</html>", { status: 500 })));
    const status = await configureLiveKey({ apiKey: "demo-proxy-key", provider: "openui-gateway" });
    expect(status).toMatchObject({ available: true, source: "browser", provider: "openui-gateway" });
    expect(hasSessionLiveKey()).toBe(true);
  });

  it("surfaces a genuine server rejection instead of hiding it", async () => {
    jsonFetch({ error: { type: "invalid_api_key", message: "apiKey must be a non-empty string." } }, 400);
    const failure = await configureLiveKey({ apiKey: "demo-bad-key", provider: "openui-gateway" }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError); expect((failure as LiveStreamError).info).toEqual({ type: "invalid_api_key", message: "apiKey must be a non-empty string.", status: 400 }); expect(hasSessionLiveKey()).toBe(false);
  });

  it("rejects an empty key", async () => {
    await expect(configureLiveKey({ apiKey: "  ", provider: "openui-gateway" })).rejects.toThrow("API key");
  });
});

describe("streamLiveOpenUi", () => {
  it("streams delta frames, strips a markdown fence and extracts the title", async () => {
    const program = 'root = Surface([head])\nhead = SurfaceHeader("Runway", "Plan")\nmetric = MetricTile("Cash", @FormatCurrency(1))';
    stubFetch(() => Promise.resolve(sseResponse([deltaFrame("```openui\nroot = Surface([head])\n"), deltaFrame('head = SurfaceHeader("Runway", "Plan")\n'), deltaFrame('metric = MetricTile("Cash", @FormatCurrency(1))\n```'), 'event: done\ndata: {"ok":true}\n\n'])));
    const chunks: string[] = [];
    const lines: number[] = [];
    const titles: string[] = [];
    const result = await streamLiveOpenUi({
      prompt: "Build my runway surface",
      signal: new AbortController().signal,
      onChunk: (fullCode, linesReceived, engine, ttfcMs) => { expect(engine).toBe("live-gateway"); expect(ttfcMs).not.toBeNull(); chunks.push(fullCode); lines.push(linesReceived); },
      onMeta: (meta) => titles.push(meta.title),
    });
    expect(result.code).toBe(program); expect(chunks.at(-1)).toBe(program); expect(chunks[0]?.startsWith("```")).toBe(false);
    expect(lines.at(-1)).toBe(3); expect(result.title).toBe("Runway"); expect(titles.at(-1)).toBe("Runway");
    expect(result.metrics.engine).toBe("live-gateway"); expect(result.scenarioId).toBe("live"); expect(result.metrics.ttfcMs).not.toBeNull();
  });

  it("routes a RAM browser key through POST /api/live with byok (zero CORS)", async () => {
    await useBrowserKey();
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([deltaFrame("root = Surface([head])\n"), deltaFrame('head = SurfaceHeader("Proxy Runway", "Plan")'), 'event: done\ndata: {"ok":true}\n\n'])));
    const result = await streamLiveOpenUi({ prompt: "Build via proxy", currentCode: "root = Surface([])", model: "gpt-4.1-mini", signal: new AbortController().signal, onChunk: () => undefined });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/live");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { prompt: string; currentCode: string; model: string; byok: { apiKey: string; provider: string; baseUrl: string; model: string } };
    expect(body).toMatchObject({ prompt: "Build via proxy", currentCode: "root = Surface([])", model: "gpt-4.1-mini" }); expect(body.byok).toEqual({ apiKey: "demo-browser-key", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "gpt-4.1-mini" });
    expect(result.code).toBe('root = Surface([head])\nhead = SurfaceHeader("Proxy Runway", "Plan")'); expect(result.title).toBe("Proxy Runway"); expect(result.metrics.engine).toBe("live-gateway");
  });

  it("falls back to the provider only on 404 from /api/live", async () => {
    await useBrowserKey();
    const program = 'root = Surface([head])\nhead = SurfaceHeader("Japan Trip Budget", "Plan")';
    const fetchMock = stubFetch((input) => String(input) === "/api/live"
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: { type: "not_found", message: "no proxy" } }), { status: 404 }))
      : Promise.resolve(sseResponse([openAiDelta("root = Surface([head])\n"), openAiDelta('head = SurfaceHeader("Japan Trip Budget", "Plan")'), "data: [DONE]\n\n"])));
    const result = await stream({ prompt: "Plan a Japan trip" });
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(["/api/live", "https://provider.example/v1/chat/completions"]);
    const proxyBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { byok?: { apiKey: string } };
    expect(proxyBody.byok?.apiKey).toBe("demo-browser-key");
    const init = fetchMock.mock.calls[1]?.[1];
    expect(init?.method).toBe("POST"); expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer demo-browser-key");
    const body = JSON.parse(String(init?.body)) as { model: string; stream: boolean; messages: Array<{ role: string; content: string }> };
    expect(body.stream).toBe(true); expect(body.model).toBe("gpt-4.1-mini"); expect(body.messages[0]?.role).toBe("system"); expect((body.messages[0]?.content.length ?? 0)).toBeGreaterThan(100);
    expect(result.code).toBe(program); expect(result.title).toBe("Japan Trip Budget"); expect(result.metrics.engine).toBe("live-gateway");
  });

  it("falls back to the provider when /api/live has a network error", async () => {
    await useBrowserKey();
    const fetchMock = stubFetch((input) => String(input) === "/api/live"
      ? Promise.reject(new TypeError("fetch failed"))
      : Promise.resolve(sseResponse([openAiDelta('root = SurfaceHeader("Net Fallback", "Plan")'), "data: [DONE]\n\n"])));
    const result = await stream({ prompt: "Plan a fallback" });
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(["/api/live", "https://provider.example/v1/chat/completions"]);
    expect(result.title).toBe("Net Fallback");
  });

  it("names the CORS remedy when browser-direct streaming is blocked", async () => {
    await useBrowserKey();
    stubFetch((input) => String(input) === "/api/live" ? Promise.resolve(new Response("not found", { status: 404 })) : Promise.reject(new TypeError("Failed to fetch")));
    const failure = await stream({}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({ type: "network_error", message: "Blocked by provider CORS in browser-only mode. Run Forma locally (npm start) or deploy with /api/live proxy." });
  });

  it("preserves an HTTP 429 limit_exceeded error verbatim", async () => {
    jsonFetch({ error: { type: "limit_exceeded", message: "Daily live limit reached." } }, 429);
    const failure = await stream({}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({ type: "limit_exceeded", message: "Daily live limit reached.", status: 429 });
  });

  it("preserves an in-stream byok_key_rejected error verbatim", async () => {
    const errorFrame = { error: { type: "byok_key_rejected", message: "The provided key was rejected.", code: "invalid_api_key" } };
    stubFetch(() => Promise.resolve(sseResponse([deltaFrame("root = Surface([head])\n"), `event: error\ndata: ${JSON.stringify(errorFrame)}\n\n`])));
    const failure = await stream({}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError);
    expect((failure as LiveStreamError).info).toEqual({ type: "byok_key_rejected", message: "The provided key was rejected." });
  });
});

describe("streamLiveOpenUi repair buffering", () => {
  it("buffers repair silently and delivers only the valid repaired program once", async () => {
    const broken = 'root = Surface([head, panel])\nhead = SurfaceHeader("Broken surface", "Plan")\npanel = ControlPanel("Tune", [sl])\nsl = SliderControl("burn")';
    const fixed = 'root = Surface([head, panel])\nhead = SurfaceHeader("Fixed surface", "Plan")\npanel = ControlPanel("Tune", [sl])\nsl = SliderControl("burn", "Monthly burn", 9800, 6000, 16000, 100, "$", "/ mo")';
    let calls = 0;
    stubFetch(() => Promise.resolve(calls++ === 0 ? sseResponse([deltaFrame(`${broken}\n`), 'event: done\ndata: {"ok":true}\n\n']) : sseResponse([deltaFrame("root = Surface([head, panel])\nhead = SurfaceHeader(\"Fixed surface\", \"Plan\")\npanel = ControlPanel(\"Tune\", [sl])\n"), deltaFrame('sl = SliderControl("burn", "Monthly burn", 9800, 6000, 16000, 100, "$", "/ mo")'), 'event: done\ndata: {"ok":true}\n\n'])));
    const chunks: string[] = [];
    const result = await streamLiveOpenUi({ prompt: "Build it", signal: new AbortController().signal, onChunk: (code) => chunks.push(code) });
    expect(result.code).toBe(fixed); expect(chunks.filter((chunk) => chunk.includes("Fixed surface"))).toHaveLength(1); expect(chunks.at(-1)).toBe(fixed); expect(chunks.some((chunk) => chunk === "root = Surface([head, panel])\nhead = SurfaceHeader(\"Fixed surface\", \"Plan\")\npanel = ControlPanel(\"Tune\", [sl])")).toBe(false);
  });

  it("does not launch repair for an orphaned-only program", async () => {
    const code = 'root = Surface([head])\nhead = SurfaceHeader("Tidy", "Plan")\norphan = MetricTile("Extra", "1")';
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([deltaFrame(`${code}\n`), 'event: done\ndata: {"ok":true}\n\n'])));
    const result = await stream({ prompt: "Build tidy" });
    expect(result.code).toBe(code); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("api/live stateless proxy helpers", () => {
  it("accepts public https bases and rejects SSRF targets", () => {
    const accepted = ["https://api.thesys.dev/v1", "https://api.openai.com/v1", "https://provider.example/v1", "https://172.32.0.1/v1"];
    const rejected = ["http://api.openai.com/v1", "https://localhost/v1", "https://127.0.0.1/v1", "https://2130706433/v1", "https://10.0.0.5/v1", "https://192.168.1.1/v1", "https://172.16.0.1/v1", "https://172.31.255.1/v1", "https://169.254.169.254/latest", "https://0.0.0.0/v1", "https://[::1]/v1", "https://printer.local/v1", "https://svc.internal/v1", "https://user:pass@api.example.com/v1", "not a url"];
    for (const url of accepted) expect(isPublicHttpsBaseUrl(url), url).toBe(true);
    for (const url of rejected) expect(isPublicHttpsBaseUrl(url), url).toBe(false);
  });

  it("builds env status payloads without leaking keys", () => {
    expect(buildLiveStatus({})).toMatchObject({ ok: true, available: false, provider: "none", model: "", source: "none", statelessProxy: true });
    const gateway = buildLiveStatus({ THESYS_API_KEY: "demo-thesys-token" });
    expect(gateway).toMatchObject({ available: true, provider: "openui-gateway", model: "google/gemini-4-hydrogen-free", source: "env", statelessProxy: true }); expect(JSON.stringify(gateway)).not.toContain("demo-thesys-token");
    const openai = buildLiveStatus({ OPENAI_API_KEY: "demo-openai-token", OPENUI_MODEL: "custom-model" });
    expect(openai).toMatchObject({ available: true, provider: "openai-compatible", model: "custom-model", statelessProxy: true }); expect(openai.models).toContain("custom-model"); expect(JSON.stringify(openai)).not.toContain("demo-openai-token");
  });

  it("rejects IPv6 literals and encoded IPv4 forms", () => {
    const rejected = ["https://[::ffff:127.0.0.1]/v1", "https://[fd00::1]/v1", "https://[fe80::1]/v1", "https://[2002::1]/v1", "https://0x7f000001/v1", "https://127.1/v1"];
    for (const url of rejected) expect(isPublicHttpsBaseUrl(url), url).toBe(false);
  });

  it("POST streams meta/delta/done with redirect:error and never leaks the key", async () => {
    const secret = "demo-secret-proxy-key";
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([openAiDelta("root = Surface([])\n"), "data: [DONE]\n\n"])));
    const request = new Request("https://example.test/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "Build a surface", byok: { apiKey: secret, provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "gpt-4.1-mini" } }) });
    const response = await POST(request);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain("event: meta"); expect(text).toContain("event: delta"); expect(text).toContain("event: done"); expect(text).not.toContain(secret);
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("error"); expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://provider.example/v1/chat/completions");
  });

  it("POST sends reasoning_effort low only for -free gateway models", async () => {
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([openAiDelta("root = Surface([])\n"), "data: [DONE]\n\n"])));
    const body = { prompt: "Build a surface", byok: { apiKey: "demo-secret-proxy-key", provider: "openui-gateway", baseUrl: "https://api.thesys.dev/v1", model: "google/gemini-4-neon-free" } };
    const response = await POST(new Request("https://example.test/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    expect(response.status).toBe(200);
    await response.text();
    const upstreamBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { model: string; reasoning_effort?: string };
    expect(upstreamBody).toMatchObject({ model: "google/gemini-4-neon-free", reasoning_effort: "low" });
  });
});

describe("streamLivePatch (Gateway envelope, recorded shape)", () => {
  const BASE = `$pick = "lisbon"\nroot = Surface([head, matrix])\nhead = SurfaceHeader("Cities", "3 cities")\nmatrix = WeightedMatrix("Score", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin])\ncCost = MatrixCriterion("cost", "Monthly cost", 50)\ncTz = MatrixCriterion("tz", "Timezone", 50)\nmLisbon = MatrixCandidate("lisbon", "Lisbon", "UTC+0", [80, 85], "Sun", "Crowds", "Balanced")\nmTokyo = MatrixCandidate("tokyo", "Tokyo", "UTC+9", [70, 60], "Transit", "Distance", "Fastest")\nmBerlin = MatrixCandidate("berlin", "Berlin", "UTC+1", [75, 90], "Rail", "Winter", "Hub")`;

  it("merges a glued-marker Refine patch on the first pass (single fetch, no retry)", async () => {
    const frames = [
      deltaFrame("]]>openui:con"),
      deltaFrame('tent?thesys=true&libraryVersion=forma-slow-burn\nhead = SurfaceHeader("Cities: +Amsterdam", "4 cities")\nmatrix = WeightedMatrix("Score", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin, mAmsterdam])\n'),
      deltaFrame('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam", "UTC+1", [56, 92], "Bikes", "Housing", "Best transit")]]>openui:end'),
      'event: done\ndata: {"ok":true}\n\n',
    ];
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse(frames)));
    const live = await streamLivePatch({ patchId: "add-amsterdam", instruction: "Add Amsterdam as a 6th city", currentCode: BASE, signal: new AbortController().signal });
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(live.patchCode).not.toContain("]]>"); expect(live.patchCode).not.toContain("openui:");
    expect(live.mergedCode).toContain('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam"'); expect(live.mergedCode).toContain("Cities: +Amsterdam");
  });

  // Prod replay (LOT 24A): destructive Refine redefines root = Surface([head, actions]).
  const RECURRING = `$monthly = 2450\n$subsAmt = 620\n$pSubs = 25\n$pFood = 35\n$pOther = 40\n$doneStream = false\n$doneGym = true\nroot = Surface([head, grid, panel, board, actions])\nhead = SurfaceHeader("Recurring Burn & Subscription Audit", "Subscriptions and fixed costs")\ngrid = SectionGrid("2", [metrics, split])\nmetrics = MetricStrip([mBurn, mSubs])\nmBurn = MetricTile("Monthly burn", @FormatCurrency($monthly), "Drag to test", "neutral")\nmSubs = MetricTile("Subscriptions", @FormatCurrency($subsAmt), "6 active", "signal")\nsplit = BudgetSplit("Where the money goes", 2450, " / mo", [sliceSubs, sliceFood, sliceOther], "$")\nsliceSubs = BudgetSlice("subs", "Subscriptions", $pSubs, 25, "signal")\nsliceFood = BudgetSlice("food", "Food and essentials", $pFood, 35, "warning")\nsliceOther = BudgetSlice("other", "Everything else", $pOther, 40, "positive")\npanel = ControlPanel("Tune the burn", [slBurn, slSubs])\nslBurn = SliderControl("monthly", "Monthly burn", $monthly, 1200, 3600, 10, "$", "/ mo")\nslSubs = SliderControl("subsAmt", "Subscription spend", $subsAmt, 200, 1200, 5, "$", "/ mo")\nboard = ChecklistBoard("Cancel-anytime list", [cStream, cGym])\ncStream = CheckItem("stream", "Cancel the streaming trial", $doneStream, "due Fri")\ncGym = CheckItem("gym", "Pause the gym membership", $doneGym, "due Sat")\nactions = ActionStrip([aCopy])\naCopy = ActionButton("Copy audit", "primary", @CopySummary("Recurring Burn audit", "Burn at $2,450 per month."))`;
  const DESTRUCTIVE = 'root = Surface([head, actions])\nhead = SurfaceHeader("Recurring Burn & Subscription Audit", "Trimmed 30%")\nactions = ActionStrip([aTrim])\naTrim = ActionButton("Apply 30% trim", "primary", @PatchSurface("trim-30", "Trim the burn by 30%"))';

  it("deterministically repairs a destructive Refine patch without a second network turn", async () => {
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([deltaFrame(`${DESTRUCTIVE}\n`), 'event: done\ndata: {"ok":true}\n\n'])));
    const live = await streamLivePatch({ patchId: "trim-30", instruction: "Trim my recurring burn by 30%", currentCode: RECURRING, signal: new AbortController().signal });
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(live.patchCode).toContain("root = Surface([head, grid, panel, board, actions])");
    expect(live.mergedCode).toContain("grid = SectionGrid"); expect(live.mergedCode).toContain("slBurn = SliderControl"); expect(live.mergedCode).toContain("board = ChecklistBoard");
    expect(live.mergedCode).toContain("Trimmed 30%"); expect(live.mergedCode).toContain('aTrim = ActionButton("Apply 30% trim"'); expect(validateOpenUiProgram(live.mergedCode)).toEqual({ ok: true, errors: [] });
  });

  it("forces one repair turn carrying the CRITICAL message when fusion cannot validate", async () => {
    const broken = `${DESTRUCTIVE}\nslBurn = SliderControl("monthly", "Monthly burn")`;
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([deltaFrame(`${broken}\n`), 'event: done\ndata: {"ok":true}\n\n'])));
    const failure = await streamLivePatch({ patchId: "trim-30", instruction: "Trim my recurring burn by 30%", currentCode: RECURRING, signal: new AbortController().signal }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveStreamError); expect((failure as LiveStreamError).info.type).toBe("parse_error"); expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { prompt: string };
    expect(secondBody.prompt).toContain("CRITICAL: Your patch dropped existing sections from root. Keep ALL existing root children intact and only update/add the requested blocks.");
  });
});

describe("statelessProxy separation (zero /api/workspaces on Vercel)", () => {
  it("never marks the Rust backend available from /api/live and gates workspace calls", async () => {
    const urls: string[] = [];
    stubFetch((input) => { const url = String(input); urls.push(url);
      if (url === "/api/live/status") return Promise.resolve(new Response(JSON.stringify({ ...GATEWAY_STATUS, source: "env", statelessProxy: true }), { status: 200 }));
      if (url === "/api/live") return Promise.resolve(sseResponse([deltaFrame('root = Surface([head])\nhead = SurfaceHeader("Stateless", "Plan")\n'), 'event: done\ndata: {"ok":true}\n\n']));
      return Promise.resolve(new Response("not found", { status: 404 }));
    });
    await expect(fetchLiveStatus()).resolves.toMatchObject({ statelessProxy: true }); expect(backendProbeKnownUnavailable()).toBe(true);
    await stream({ prompt: "Build stateless" }); expect(backendProbeKnownUnavailable()).toBe(true);
    urls.length = 0;
    const loaded = await loadWorkspaces();
    await saveWorkspace({ id: "ws-x", scenarioId: "live", title: "X", code: "root = Surface([])", state: {}, patchCount: 0, updatedAt: 1 });
    expect(loaded.source).toBe("local-fallback"); expect(urls).toEqual([]);
  });
});
