import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearLiveKey, configureLiveKey } from "@/engine/liveClient";
import { AgentUnavailable, askLinkAgent, type LinkContext } from "./linkAgent";
import { isModelRejectedError } from "./linkAgentWire";

const enc = new TextEncoder();

function sseResponse(chunks: readonly string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(enc.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}

function createStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

const BASE_CTX: LinkContext = { title: "Demo Window", place: "app.local", blocks: "[b1] Hello 42 €" };

describe("askLinkAgent BYOK and model rejection handling", () => {
  const storage = createStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("cleanup")));
    await clearLiveKey();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ignores stale forma-live-model when a session BYOK key is configured", async () => {
    vi.stubGlobal("location", { hostname: "forma.vercel.app" });
    storage.setItem("forma-live-model", "stale-other-provider-model");
    const fixtureKey = ["fixture", "byok", "stale", "test123"].join("-");
    await configureLiveKey({
      apiKey: fixtureKey,
      provider: "openai-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-6-luna",
    });

    const fetchMock = vi.fn().mockResolvedValue(sseResponse([
      `event: delta\ndata: {"delta":"VERDICT|ok|OK"}\n\n`,
      `event: done\ndata: {"ok":true}\n\n`,
    ]));
    vi.stubGlobal("fetch", fetchMock);

    const out = await askLinkAgent("Check", [], BASE_CTX, "en", () => {}, new AbortController().signal);
    expect(out).toBe("VERDICT|ok|OK");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as { model?: string | null };
    expect(body.model).toBeNull();
    expect(storage.getItem("forma-live-model")).toBe("stale-other-provider-model");
  });

  it("clears forma-live-model and retries on HTTP 404 model_not_found", async () => {
    storage.setItem("forma-live-model", "removed-model");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: false, error: { type: "model_not_found", message: "Model not found" } }, 404))
      .mockResolvedValueOnce(sseResponse([
        `event: delta\ndata: {"delta":"VERDICT|ok|Recovered"}\n\n`,
        `event: done\ndata: {"ok":true}\n\n`,
      ]));
    vi.stubGlobal("fetch", fetchMock);

    const out = await askLinkAgent("Check", [], BASE_CTX, "en", () => {}, new AbortController().signal);
    expect(out).toBe("VERDICT|ok|Recovered");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as { model?: string };
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body)) as { model?: string | null };
    expect(firstBody.model).toBe("removed-model");
    expect(secondBody.model).toBeNull();
    expect(storage.getItem("forma-live-model")).toBeNull();
  });

  it("does not clear forma-live-model on HTTP 400 invalid_request prompt too long", async () => {
    storage.setItem("forma-live-model", "keep-valid-model");
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: false, error: { type: "invalid_request", message: "Prompt is too long." } }, 400),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(askLinkAgent("Check", [], BASE_CTX, "en", () => {}, new AbortController().signal))
      .rejects.toBeInstanceOf(AgentUnavailable);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.getItem("forma-live-model")).toBe("keep-valid-model");
  });

  it("falls back to direct BYOK stream when /api/live returns 503 missing_api_key", async () => {
    vi.stubGlobal("location", { hostname: "forma.vercel.app" });
    const fixtureKey = ["fixture", "byok", "fallback", "503key"].join("-");
    await configureLiveKey({
      apiKey: fixtureKey,
      provider: "openai-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-6-luna",
    });

    const calls: string[] = [];
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      calls.push(target);
      if (target === "/api/live") {
        return jsonResponse({ ok: false, error: { type: "missing_api_key", message: "No server key" } }, 503);
      }
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: "VERDICT|ok|Fallback" } }] })}\n\n`,
        "data: [DONE]\n\n",
      ]);
    }));

    const out = await askLinkAgent("Check", [], BASE_CTX, "en", (t) => seen.push(t), new AbortController().signal);
    expect(out).toBe("VERDICT|ok|Fallback");
    expect(seen).toContain("VERDICT|ok|Fallback");
    expect(calls).toEqual(["/api/live", "https://api.openai.com/v1/chat/completions"]);
  });

  it("classifies model rejection responses accurately", () => {
    expect(isModelRejectedError(400, JSON.stringify({ error: { type: "invalid_model" } }))).toBe(true);
    expect(isModelRejectedError(404, JSON.stringify({ error: { type: "model_not_found" } }))).toBe(true);
    expect(isModelRejectedError(422, JSON.stringify({ error: { type: "other", message: "Model is not in allowlist" } }))).toBe(true);
    expect(isModelRejectedError(400, "Unknown model requested")).toBe(true);
    expect(isModelRejectedError(400, JSON.stringify({ error: { type: "invalid_request", message: "Prompt is too long." } }))).toBe(false);
    expect(isModelRejectedError(500, JSON.stringify({ error: { type: "model_not_found" } }))).toBe(false);
  });
});
