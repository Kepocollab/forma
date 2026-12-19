import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../api/live";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { clearLiveKey, configureLiveKey, streamLiveOpenUi } from "@/engine/liveClient";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { buildLiveAttachments, isValidLiveImageDataUrl } from "./desktopAttachments";
import { reconcileFollowUpState } from "./desktopFollowUpState";
import { executeDesktopPrompt, type CompanionRunnerEnv } from "./companionRunner";
import { fetchCompanionRaw } from "./companionSpeech";

const PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const SUB_BASE = [
  "root = Surface([tAbonnements])",
  '$stAbonnements = ""',
  'tAbonnements = SubDial(["Netflix:1:16", "Spotify:1:11", "iCloud:1:3"], $stAbonnements, "en")',
].join("\n");

type FetchCall = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
function mockFetch(impl: FetchCall) { const fn = vi.fn<FetchCall>(impl); vi.stubGlobal("fetch", fn); return fn; }

function sseResponse(delta: string): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`));
      ctrl.enqueue(enc.encode("data: [DONE]\n\n"));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function gatewaySse(delta: string): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      ctrl.enqueue(enc.encode(`event: delta\ndata: ${JSON.stringify({ delta })}\n\n`));
      ctrl.enqueue(enc.encode('event: done\ndata: {"ok":true}\n\n'));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function makeImageSource(overrides: Partial<LocalSource> = {}): LocalSource {
  return {
    id: "img-1",
    ownerWorkspaceId: "draft",
    version: 1,
    kind: "image",
    title: "receipt.png",
    availability: "ready",
    retention: "memory",
    fingerprint: "fp1",
    sizeBytes: 120,
    mimeType: "image/png",
    width: 600,
    height: 420,
    previewDataUrl: PNG_DATA_URL,
    addedAt: 1,
    ...overrides,
  };
}

afterEach(async () => {
  await clearLiveKey();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Bug 1: multimodal image attachments reach POST /api/live", () => {
  it("validates image data URLs strictly and respects excerpt selection", async () => {
    expect(isValidLiveImageDataUrl(PNG_DATA_URL)).toBe(true);
    expect(isValidLiveImageDataUrl("https://evil.test/receipt.png")).toBe(false);
    expect(isValidLiveImageDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isValidLiveImageDataUrl("data:image/png;base64,bad whitespace")).toBe(false);

    const included = makeImageSource();
    const excluded = makeImageSource({ id: "img-2", title: "secret.png" });
    const excerpts: SourceExcerpt[] = [
      { id: "e1", sourceId: "img-1", version: 1, label: "Image", anchor: { kind: "image", rect: [0, 0, 1, 1] }, text: "Image (600×420, image/png)", selected: true },
      { id: "e2", sourceId: "img-2", version: 1, label: "Image", anchor: { kind: "image", rect: [0, 0, 1, 1] }, text: "Image (600×420, image/png)", selected: false },
    ];
    const parts = await buildLiveAttachments([included, excluded], excerpts);
    expect(parts).toEqual([{ kind: "image", label: "receipt.png", mimeType: "image/png", dataUrl: PNG_DATA_URL }]);
  });

  it("falls back to reading blob URLs when canvas extraction is unavailable and caches aiImageDataUrl", async () => {
    const rawBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(rawBytes, { status: 200, headers: { "Content-Type": "image/png" } })));
    const source = makeImageSource({ objectUrl: "blob:http://localhost/receipt", previewDataUrl: "blob:http://localhost/receipt" });
    const parts = await buildLiveAttachments([source]);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(source.aiImageDataUrl).toBe(parts[0]?.dataUrl);
  });

  it("forwards image attachments in companion router, streamLiveOpenUi, and direct BYOK fallback", async () => {
    const att = [{ kind: "image" as const, label: "receipt.png", mimeType: "image/png", dataUrl: PNG_DATA_URL }];
    const fetchMock = mockFetch(async () => new Response("[OPEN:addition]", { status: 200, headers: { "Content-Type": "text/plain" } }));
    const forwarded: Array<{ targetToolId?: string; attachments?: unknown }> = [];
    const env: CompanionRunnerEnv = {
      lang: "en",
      attachments: att,
      isCurrent: () => true,
      after: (_ms, fn) => fn(),
      setBase: () => {},
      fireCue: () => {},
      pulseActor: () => {},
      showCannot: () => {},
      setAbort: () => {},
      ops: {
        onOpenChromeSearch: () => {},
        onOpenExplorer: () => {},
        onRunOpenUiPrompt: (_p, _ctx, _mode, targetToolId, attachments) => { forwarded.push({ targetToolId, attachments }); },
      },
    };
    executeDesktopPrompt("Split this receipt between 2 people", "", env);
    await vi.waitFor(() => expect(forwarded).toHaveLength(1));
    const routerBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { attachments?: unknown };
    expect(routerBody.attachments).toEqual(att);
    expect(forwarded[0]).toEqual({ targetToolId: "addition", attachments: att });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(gatewaySse('root = Surface([b])\n$b = ""\nb = BillSplit("Cafe", ["A","B"], ["Coffee:4.5"], 0, $b, "en")'));
    await streamLiveOpenUi({ prompt: "Split this receipt", attachments: att, signal: new AbortController().signal, onChunk: () => undefined });
    const genBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { attachments?: unknown };
    expect(genBody.attachments).toEqual(att);

    // Direct BYOK fallback sends multimodal image_url content parts.
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    await configureLiveKey({ apiKey: "demo-byok", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "gpt-4.1-mini" });
    const byokFetch = mockFetch(async (input) => String(input) === "/api/live"
      ? new Response("missing", { status: 404 })
      : sseResponse('root = Surface([b])\n$b = ""\nb = BillSplit("Cafe", ["A","B"], ["Coffee:4.5"], 0, $b, "en")'));
    await streamLiveOpenUi({ prompt: "Split this receipt", attachments: att, signal: new AbortController().signal, onChunk: () => undefined });
    const upstreamPayload = JSON.parse(String(byokFetch.mock.calls[1]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    const userMsg = upstreamPayload.messages.find((m) => m.role === "user");
    expect(userMsg?.content).toEqual([
      { type: "text", text: "Split this receipt" },
      { type: "image_url", image_url: { url: PNG_DATA_URL } },
    ]);
  });

  it("POST /api/live sends both currentCode and image_url attachments upstream", async () => {
    const fetchMock = mockFetch(async () => sseResponse("root = Surface([])\n"));
    const req = new Request("https://example.test/api/live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Add this receipt to my tracker",
        currentCode: SUB_BASE,
        attachments: [{ kind: "image", label: "receipt.png", dataUrl: PNG_DATA_URL }],
        byok: { apiKey: "demo-key", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "gpt-4.1-mini" },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    await res.text();
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    expect(sent.messages.some((m) => m.role === "assistant" && m.content === SUB_BASE)).toBe(true);
    const userMsg = sent.messages.find((m) => m.role === "user");
    expect(userMsg?.content).toEqual([
      { type: "text", text: "Add this receipt to my tracker" },
      { type: "image_url", image_url: { url: PNG_DATA_URL } },
    ]);
  });
});

describe("Bug 2: follow-up edits preserve currentCode and never stay shadowed by stale $state", () => {
  it("bypasses the router when activeSurfaceCode is present and forwards currentCode in fetchCompanionRaw", async () => {
    const fetchMock = mockFetch(async () => new Response("[OPEN:abonnements]", { status: 200, headers: { "Content-Type": "text/plain" } }));
    const openUi: Array<{ prompt: string; mode?: string }> = [];
    const env: CompanionRunnerEnv = {
      lang: "en",
      hasActiveSurface: false,
      activeSurfaceCode: SUB_BASE,
      isCurrent: () => true,
      after: (_ms, fn) => fn(),
      setBase: () => {},
      fireCue: () => {},
      pulseActor: () => {},
      showCannot: () => {},
      setAbort: () => {},
      ops: {
        onOpenChromeSearch: () => {},
        onOpenExplorer: () => {},
        onRunOpenUiPrompt: (prompt, _ctx, mode) => { openUi.push({ prompt, mode }); },
      },
    };
    executeDesktopPrompt("Add Disney+ 10€", "", env);
    expect(openUi).toEqual([{ prompt: "Add Disney+ 10€", mode: "auto" }]);
    expect(fetchMock).not.toHaveBeenCalled();

    await fetchCompanionRaw("Add Disney+ 10€", "STRICT: test", undefined, false, { currentCode: SUB_BASE });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { currentCode: string | null };
    expect(body.currentCode).toBe(SUB_BASE);
  });

  it("injects missing $state declarations and accepts bare keys referenced in code", () => {
    const noDecl = 'root = Surface([tAbonnements])\ntAbonnements = SubDial(["Netflix:1:16", "Spotify:1:11"], $stAbonnements, "en")';
    const baked = applyStateOverridesToCode(noDecl, { stAbonnements: '{"subs":[{"id":"0","name":"Netflix","day":1,"price":16,"on":true}]}' });
    expect(baked).toContain('$stAbonnements = "{\\"subs\\":');
  });

  it("clears stale $state when props change without state JSON update, while keeping untouched widgets live", () => {
    const staleJson = '{"subs":[{"id":"0","name":"Netflix","day":1,"price":16,"on":true},{"id":"1","name":"Spotify","day":1,"price":11,"on":false},{"id":"2","name":"iCloud","day":1,"price":3,"on":true}]}';
    const base = `root = Surface([tAbonnements, nb])\n$stAbonnements = ${JSON.stringify(staleJson)}\n$nb = "Keep me"\ntAbonnements = SubDial(["Netflix:1:16", "Spotify:1:11", "iCloud:1:3"], $stAbonnements, "en")\nnb = NotebookBoard("Notes", "lined", ["• A"], $nb, "en")`;
    const nextWithStaleDecl = `root = Surface([tAbonnements, nb])\n$stAbonnements = ${JSON.stringify(staleJson)}\n$nb = "Keep me"\ntAbonnements = SubDial(["Netflix:1:16", "Spotify:1:11", "iCloud:1:3", "Disney+:1:10"], $stAbonnements, "en")\nnb = NotebookBoard("Notes", "lined", ["• A"], $nb, "en")`;
    const res = reconcileFollowUpState(base, nextWithStaleDecl, { $stAbonnements: staleJson, $nb: "Keep me" });
    expect(res.rehydrate).toBe(true);
    expect(res.state.$stAbonnements).toBeUndefined();
    expect(res.state.$nb).toBe("Keep me");
    expect(res.code).toContain('$stAbonnements = ""');
    expect(res.code).toContain("Disney+:1:10");

    const updatedJson = '{"subs":[{"id":"0","name":"Netflix","day":1,"price":16,"on":true},{"id":"3","name":"Disney+","day":1,"price":10,"on":true}]}';
    const nextWithFreshJson = `root = Surface([tAbonnements, nb])\n$stAbonnements = ${JSON.stringify(updatedJson)}\n$nb = "Keep me"\ntAbonnements = SubDial(["Netflix:1:16", "Disney+:1:10"], $stAbonnements, "en")\nnb = NotebookBoard("Notes", "lined", ["• A"], $nb, "en")`;
    const res2 = reconcileFollowUpState(base, nextWithFreshJson, { $stAbonnements: staleJson, $nb: "Keep me" });
    expect(res2.rehydrate).toBe(true);
    expect(res2.state.$stAbonnements).toBe(updatedJson);
    expect(res2.state.$nb).toBe("Keep me");
  });
});
