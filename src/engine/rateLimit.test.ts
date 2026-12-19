import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODELS, GATEWAY_DEFAULT_MODEL, POST, buildLiveStatus } from "../../api/live";
import { checkServerRateLimit, extractClientIp, resetRateLimiterForTests } from "../../api/rateLimit";

type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const IP = "203.0.113.10";
const originalThesysKey = process.env.THESYS_API_KEY;

function stubFetch(impl: FetchImpl) { const mock = vi.fn(impl); vi.stubGlobal("fetch", mock); return mock; }
function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(controller) { for (const frame of frames) controller.enqueue(encoder.encode(frame)); controller.close(); } });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
function openAiDelta(delta: string): string { return `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`; }
function postRequest(body: unknown, ip: string): Request {
  return new Request("https://example.test/api/live", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
}
function exhaustIp(ip: string): void { for (let i = 0; i < 20; i += 1) checkServerRateLimit(ip); }

beforeEach(() => { resetRateLimiterForTests(); delete process.env.THESYS_API_KEY; });
afterEach(() => {
  resetRateLimiterForTests();
  if (originalThesysKey === undefined) delete process.env.THESYS_API_KEY;
  else process.env.THESYS_API_KEY = originalThesysKey;
  vi.unstubAllGlobals();
});

describe("checkServerRateLimit", () => {
  it("allows 20 runs in 10 minutes, blocks the 21st, then allows after the window slides", () => {
    const base = 1_700_000_000_000;
    for (let i = 0; i < 20; i += 1) expect(checkServerRateLimit(IP, base)).toEqual({ allowed: true, retryAfterSec: 0 });
    const blocked = checkServerRateLimit(IP, base + 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(blocked.retryAfterSec).toBe(540);
    expect(checkServerRateLimit(IP, base + 599_000).allowed).toBe(false);
    expect(checkServerRateLimit("203.0.113.11", base + 60_000)).toEqual({ allowed: true, retryAfterSec: 0 });
    expect(checkServerRateLimit(IP, base + 600_001)).toEqual({ allowed: true, retryAfterSec: 0 });
  });

  it("extracts the first x-forwarded-for hop, falls back to x-real-ip, then unknown", () => {
    expect(extractClientIp(new Headers({ "x-forwarded-for": "203.0.113.9, 198.51.100.1", "x-real-ip": "198.51.100.2" }))).toBe("203.0.113.9");
    expect(extractClientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(extractClientIp(new Headers())).toBe("unknown");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "  " }))).toBe("unknown");
  });
});

describe("api/live free gateway default", () => {
  it("defaults to google/gemini-4-hydrogen-free, first in DEFAULT_MODELS, without leaking the key", () => {
    expect(GATEWAY_DEFAULT_MODEL).toBe("google/gemini-4-hydrogen-free");
    expect(DEFAULT_MODELS[0]).toBe("google/gemini-4-hydrogen-free");
    const gateway = buildLiveStatus({ THESYS_API_KEY: "demo-thesys-token" });
    expect(gateway).toMatchObject({ available: true, provider: "openui-gateway", model: "google/gemini-4-hydrogen-free", source: "env", statelessProxy: true });
    expect(gateway.models[0]).toBe("google/gemini-4-hydrogen-free");
    expect(gateway.models).toEqual([
      "google/gemini-4-hydrogen-free",
      "google/gemini-4-neon-free",
      "nvidia/nemotron-3.5-lightning:free",
      "z-ai/glm-5.3:free",
      "liquid/lfm-3-1.7b:free",
    ]);
    expect(JSON.stringify(gateway)).not.toContain("demo-thesys-token");
  });
});

describe("api/live rate limiting", () => {
  it("returns 429 + Retry-After for the exhausted server env key, but never for BYOK", async () => {
    process.env.THESYS_API_KEY = "demo-server-key";
    exhaustIp(IP);
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([openAiDelta("root = Surface([])\n"), "data: [DONE]\n\n"])));
    const limited = await POST(postRequest({ prompt: "Plan a surface" }, `${IP}, 198.51.100.1`));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    const limitedBody = await limited.json() as { error: { type: string; message: string } };
    expect(limitedBody.error).toEqual({ type: "rate_limited", message: "Free demo limit reached for this IP (20 live runs / 10 min). Add your own free key in Live settings or continue in Instant mode." });
    expect(fetchMock).not.toHaveBeenCalled();
    const byok = await POST(postRequest({ prompt: "Plan a surface", byok: { apiKey: "demo-byok-key", provider: "openui-gateway", baseUrl: "https://provider.example/v1" } }, IP));
    expect(byok.status).toBe(200);
    const byokText = await byok.text();
    expect(byokText).toContain("event: delta");
    expect(byokText).not.toContain("demo-byok-key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const upstreamBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { model: string };
    expect(upstreamBody.model).toBe("google/gemini-4-hydrogen-free");
  });

  it("preserves an upstream 429 promotion_blocked error verbatim (BYOK reaches upstream)", async () => {
    exhaustIp(IP);
    stubFetch(() => Promise.resolve(new Response(JSON.stringify({ error: { type: "promotion_blocked", message: "Promotion blocked for this model." } }), { status: 429, headers: { "Content-Type": "application/json" } })));
    const response = await POST(postRequest({ prompt: "Plan a surface", byok: { apiKey: "demo-byok-key", provider: "openui-gateway", baseUrl: "https://provider.example/v1" } }, IP));
    expect(response.status).toBe(429);
    const body = await response.json() as { error: { type: string; message: string } };
    expect(body.error).toEqual({ type: "promotion_blocked", message: "Promotion blocked for this model." });
  });
});
