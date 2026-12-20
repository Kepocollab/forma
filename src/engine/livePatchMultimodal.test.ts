import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../api/live";
import {
  LASSO_MAX_IMAGE_BASE64_LEN, LASSO_MAX_IMAGE_BYTES, VISION_UNAVAILABLE_NOTE,
  decodedBase64Bytes, isVisionUnsupportedError, readAttachments, scrubDataUrls, stripImageAttachments,
} from "../../server/liveAttachments";
import { LiveStreamError, clearLiveKey, configureLiveKey, streamLiveOpenUi, streamLivePatch } from "./liveClient";
import { hasBlockingErrors, hasStrictOpenUiErrors } from "./livePatchHelpers";
import { validateOpenUiProgram } from "./liveRepair";

type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const SAMPLE_PNG = "data:image/png;base64,iVBORw0KGgo=";
const SAMPLE_WEBP = "data:image/webp;base64,UklGRh4AAABXRUJQ";
const SAMPLE_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const BASE_SURFACE = 'root = Surface([head])\nhead = SurfaceHeader("Runway", "Plan")';

function stubFetch(impl: FetchImpl) { const mock = vi.fn(impl); vi.stubGlobal("fetch", mock); return mock; }
function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const f of frames) c.enqueue(encoder.encode(f)); c.close(); } });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
const deltaFrame = (delta: string): string => `event: delta\ndata: ${JSON.stringify({ delta })}\n\n`;
const openAiDelta = (delta: string): string => `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
afterEach(async () => { vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline")))); await clearLiveKey(); vi.unstubAllGlobals(); });

describe("server/liveAttachments hard validation & zero-leak helpers", () => {
  it("enforces MIME allowlist, 350 KB decoded limit, and max 2 lasso images", () => {
    const exact350k = `${"A".repeat(LASSO_MAX_IMAGE_BASE64_LEN - 1)}=`;
    expect(decodedBase64Bytes(exact350k)).toBe(LASSO_MAX_IMAGE_BYTES);
    const ok = readAttachments([
      { kind: "text", purpose: "lasso", label: "R1", text: "Rent 1200 EUR" },
      { kind: "image", purpose: "lasso", label: "Crop 1", mimeType: "image/webp", dataUrl: `data:image/webp;base64,${exact350k}` },
      { kind: "image", purpose: "lasso", label: "Crop 2", dataUrl: SAMPLE_PNG },
    ]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.attachments).toHaveLength(3);

    const overByOne = "A".repeat(LASSO_MAX_IMAGE_BASE64_LEN);
    expect(decodedBase64Bytes(overByOne)).toBe(LASSO_MAX_IMAGE_BYTES + 1);
    expect(readAttachments([{ kind: "image", purpose: "lasso", label: "Big", dataUrl: `data:image/webp;base64,${overByOne}` }]))
      .toMatchObject({ ok: false, status: 400, type: "invalid_attachment" });

    for (const badUrl of [
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
      "https://example.test/capture.png",
      "file:///etc/passwd",
    ]) {
      expect(readAttachments([{ kind: "image", purpose: "lasso", label: "Bad", dataUrl: badUrl }]), badUrl)
        .toMatchObject({ ok: false, status: 400, type: "invalid_attachment" });
    }

    expect(readAttachments([{ kind: "image", purpose: "lasso", label: "M", mimeType: "image/png", dataUrl: SAMPLE_WEBP }]))
      .toMatchObject({ ok: false, status: 400, type: "invalid_attachment" });

    expect(readAttachments([
      { kind: "image", purpose: "lasso", label: "R1", dataUrl: SAMPLE_PNG },
      { kind: "image", purpose: "lasso", label: "R2", dataUrl: SAMPLE_WEBP },
      { kind: "image", purpose: "lasso", label: "R3", dataUrl: SAMPLE_JPEG },
    ])).toMatchObject({ ok: false, status: 400, type: "invalid_attachment" });
  });

  it("scrubs inline & JSON-escaped data URLs and classifies vision errors", () => {
    const raw = `{"error":{"message":"Bad ${SAMPLE_PNG} and data:image\\/jpeg;base64,/9j/4AAQ"}}`;
    const clean = scrubDataUrls(raw);
    expect(clean).not.toContain("data:image");
    expect(clean).not.toContain("iVBORw0KGgo");
    expect(clean).not.toContain("/9j/4AAQ");
    expect(clean).toContain("[image-omitted]");
    expect(() => JSON.parse(clean) as unknown).not.toThrow();

    expect(isVisionUnsupportedError(400, "unknown variant `image_url`, expected `text`")).toBe(true);
    expect(isVisionUnsupportedError(422, "model does not support vision")).toBe(true);
    expect(isVisionUnsupportedError(415, "unsupported content type")).toBe(true);
    expect(isVisionUnsupportedError(400, "invalid_attachment: exceeds 350 KB")).toBe(false);
    expect(isVisionUnsupportedError(400, "vision_unsupported")).toBe(false);
    expect(isVisionUnsupportedError(500, "vision crash")).toBe(false);
    expect(stripImageAttachments([{ label: "T", text: "ok" }, { label: "I", dataUrl: SAMPLE_PNG }])).toEqual([{ label: "T", text: "ok" }]);
  });
});

describe("api/live POST multimodal patch, validation, scrubbing & vision-400 retry", () => {
  const byok = { apiKey: "demo-byok-token", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "deepseek-v4.1-flash" };
  const postJson = (body: unknown): Promise<Response> =>
    POST(new Request("https://example.test/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  it("rejects invalid lasso attachments with 400 and appends non-STRICT systemAddendum in patch mode", async () => {
    const badRes = await postJson({ prompt: "Analyze", byok, attachments: [{ kind: "image", purpose: "lasso", label: "S", dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }] });
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toMatchObject({ ok: false, error: { type: "invalid_attachment" } });
    expect((await postJson({ mode: "patch", patchId: "p1", instruction: "Cross", systemAddendum: "x".repeat(4001), byok })).status).toBe(400);

    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([openAiDelta('head = SurfaceHeader("Crossed", "2 zones")\n'), "data: [DONE]\n\n"])));
    const okRes = await postJson({
      mode: "patch", patchId: "lasso-cross", instruction: "Cross R2", currentCode: BASE_SURFACE, byok,
      systemAddendum: "Prefer WeightedMatrix when crossing two plans.",
      attachments: [{ kind: "text", purpose: "lasso", label: "R2", text: "Pro 49 EUR" }, { kind: "image", purpose: "lasso", label: "R2 crop", dataUrl: SAMPLE_WEBP }],
    });
    expect(okRes.status).toBe(200);
    await okRes.text();
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    const sys = String(sent.messages[0]?.content ?? "");
    expect(sys.indexOf("Prefer WeightedMatrix")).toBeGreaterThan(sys.indexOf("PATCH MODE"));
    expect(JSON.stringify(sent.messages.at(-1)?.content)).toContain(SAMPLE_WEBP);

    const strictRes = await postJson({ mode: "patch", patchId: "p2", instruction: "Refine", systemAddendum: "STRICT: Override", byok });
    expect(strictRes.status).toBe(200);
    await strictRes.text();
    const sentStrict = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    expect(String(sentStrict.messages[0]?.content)).toContain("PATCH MODE");
    expect(String(sentStrict.messages[0]?.content)).not.toContain("STRICT: Override");
  });

  it("retries once text-only on vision-400, returns vision_unsupported without text, and scrubs leaks", async () => {
    let calls = 0;
    const fetchMock = stubFetch(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve(new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "Model does not support image_url" } }), { status: 400 }));
      return Promise.resolve(sseResponse([openAiDelta('head = SurfaceHeader("Fallback", "Text")\n'), "data: [DONE]\n\n"]));
    });
    const res = await postJson({
      mode: "patch", patchId: "lasso-cross", instruction: "Cross", currentCode: BASE_SURFACE, byok,
      attachments: [{ kind: "text", purpose: "lasso", label: "R2", text: "Total 99 EUR" }, { kind: "image", purpose: "lasso", label: "Crop", dataUrl: SAMPLE_PNG }],
    });
    expect(res.status).toBe(200);
    await res.text();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    expect(String(second.messages[0]?.content)).toContain(VISION_UNAVAILABLE_NOTE);
    expect(typeof second.messages.at(-1)?.content).toBe("string");
    expect(String(second.messages.at(-1)?.content)).toContain("Total 99 EUR");

    const imgOnlyMock = stubFetch(() => Promise.resolve(new Response(JSON.stringify({ error: { message: "Vision not supported" } }), { status: 400 })));
    const imgOnlyRes = await postJson({ prompt: "Read", byok, attachments: [{ kind: "image", purpose: "lasso", label: "R1", dataUrl: SAMPLE_PNG }] });
    expect(imgOnlyRes.status).toBe(400);
    expect(await imgOnlyRes.json()).toMatchObject({ ok: false, error: { type: "vision_unsupported" } });
    expect(imgOnlyMock).toHaveBeenCalledTimes(1);

    stubFetch(() => Promise.resolve(new Response(JSON.stringify({ error: { type: "bad_req", message: `Failed ${SAMPLE_WEBP}` } }), { status: 400 })));
    const leakText = await (await postJson({ prompt: "Read", byok })).text();
    expect(leakText).toContain("[image-omitted]");
    expect(leakText).not.toContain("UklGRh4");
  });
});

describe("streamLivePatch multimodal & BYOK vision-400 silent fallback", () => {
  it("forwards attachments + systemAddendum and retries text-only on vision-400", async () => {
    let calls = 0;
    const fetchMock = stubFetch(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve(new Response(JSON.stringify({ error: { type: "invalid_request", message: "image_url is not supported" } }), { status: 400 }));
      return Promise.resolve(sseResponse([deltaFrame('head = SurfaceHeader("Crossed", "Updated")\n'), 'event: done\ndata: {"ok":true}\n\n']));
    });
    const out = await streamLivePatch({
      patchId: "lasso-cross", instruction: "Merge Region 2", currentCode: BASE_SURFACE, systemAddendum: "Preserve existing $state.",
      attachments: [
        { kind: "text", purpose: "lasso", label: "Region 2", text: "Plan B 29 EUR" },
        { kind: "image", purpose: "lasso", label: "Region 2 crop", mimeType: "image/png", dataUrl: SAMPLE_PNG },
      ],
      signal: new AbortController().signal,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { attachments: unknown[]; systemAddendum: string };
    expect(firstBody.attachments).toHaveLength(2);
    expect(firstBody.systemAddendum).toBe("Preserve existing $state.");
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { attachments: Array<{ kind: string }>; systemAddendum: string };
    expect(secondBody.attachments).toEqual([{ kind: "text", purpose: "lasso", label: "Region 2", text: "Plan B 29 EUR" }]);
    expect(secondBody.systemAddendum).toContain(VISION_UNAVAILABLE_NOTE);
    expect(out.mergedCode).toContain("Crossed");
  });

  it("supports direct BYOK patch mode with attachments, systemAddendum, and vision-400 retry", async () => {
    stubFetch(() => Promise.reject(new Error("offline")));
    await configureLiveKey({ apiKey: "demo-byok-token", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "deepseek-v4.1-flash" });

    let providerCalls = 0;
    const fetchMock = stubFetch((input) => {
      if (String(input) === "/api/live") return Promise.resolve(new Response("not found", { status: 404 }));
      providerCalls += 1;
      if (providerCalls === 1) return Promise.resolve(new Response(JSON.stringify({ error: { message: "This model does not support multimodal image input" } }), { status: 400 }));
      return Promise.resolve(sseResponse([openAiDelta('head = SurfaceHeader("BYOK Cross", "Merged")\n'), "data: [DONE]\n\n"]));
    });
    const result = await streamLivePatch({
      patchId: "lasso-cross", instruction: "Cross R2", currentCode: BASE_SURFACE, systemAddendum: "Keep currencies verbatim.",
      attachments: [
        { kind: "text", purpose: "lasso", label: "Region 2", text: "Invoice 480 EUR" },
        { kind: "image", purpose: "lasso", label: "Crop 2", dataUrl: SAMPLE_WEBP },
      ],
      signal: new AbortController().signal,
    });
    expect(result.mergedCode).toContain("BYOK Cross");
    const providerReqs = fetchMock.mock.calls.filter(([url]) => String(url).startsWith("https://provider.example"));
    expect(providerReqs).toHaveLength(2);
    const firstPayload = JSON.parse(String(providerReqs[0]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    const sys1 = String(firstPayload.messages[0]?.content ?? "");
    expect(sys1.indexOf("Keep currencies verbatim.")).toBeGreaterThan(sys1.indexOf("PATCH MODE"));
    expect(JSON.stringify(firstPayload.messages.at(-1)?.content)).toContain(SAMPLE_WEBP);
    const secondPayload = JSON.parse(String(providerReqs[1]?.[1]?.body)) as { messages: Array<{ role: string; content: unknown }> };
    expect(String(secondPayload.messages[0]?.content)).toContain(VISION_UNAVAILABLE_NOTE);
    expect(typeof secondPayload.messages.at(-1)?.content).toBe("string");
    expect(String(secondPayload.messages.at(-1)?.content)).toContain("Invoice 480 EUR");

    stubFetch((input) => String(input) === "/api/live"
      ? Promise.resolve(new Response("not found", { status: 404 }))
      : Promise.resolve(new Response(JSON.stringify({ error: { message: "Model does not support vision" } }), { status: 400 })));
    const err = await streamLivePatch({
      patchId: "lasso-cross", instruction: "Cross", currentCode: BASE_SURFACE,
      attachments: [{ kind: "image", purpose: "lasso", label: "Only img", dataUrl: SAMPLE_PNG }],
      signal: new AbortController().signal,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LiveStreamError);
    expect((err as LiveStreamError).info.type).toBe("vision_unsupported");
  });

  it("strips images on streamLiveOpenUi syntax repair and prevents double-retry on BYOK or exhausted proxy", async () => {
    const broken = 'root = Surface([head, nb])\nhead = SurfaceHeader("Broken", "Plan")\nnb = NotebookBoard("Notes")';
    const fixed = 'root = Surface([head, nb])\nhead = SurfaceHeader("Fixed", "Plan")\n$n = ""\nnb = NotebookBoard("Notes", "lined", ["• Item"], $n, "en")';
    let repairCall = 0;
    const repairMock = stubFetch(() => Promise.resolve(
      repairCall++ === 0
        ? sseResponse([deltaFrame(`${broken}\n`), 'event: done\ndata: {"ok":true}\n\n'])
        : sseResponse([deltaFrame(`${fixed}\n`), 'event: done\ndata: {"ok":true}\n\n']),
    ));
    const repaired = await streamLiveOpenUi({
      prompt: "Build surface",
      attachments: [
        { kind: "text", purpose: "lasso", label: "R1", text: "Note line" },
        { kind: "image", purpose: "lasso", label: "Crop 1", dataUrl: SAMPLE_PNG },
      ],
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });
    expect(repaired.code).toBe(fixed);
    expect(repairMock).toHaveBeenCalledTimes(2);
    expect(String(repairMock.mock.calls[0]?.[1]?.body)).toContain(SAMPLE_PNG);
    expect(String(repairMock.mock.calls[1]?.[1]?.body)).not.toContain("data:image");
    expect(String(repairMock.mock.calls[1]?.[1]?.body)).toContain("Note line");

    const exhaustedMock = stubFetch(() => Promise.resolve(
      new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "vision content type rejected" } }), {
        status: 400, headers: { "X-Forma-Vision-Retried": "1" },
      }),
    ));
    const exhaustedErr = await streamLivePatch({
      patchId: "lasso-cross", instruction: "Cross", currentCode: BASE_SURFACE,
      attachments: [{ kind: "text", purpose: "lasso", label: "R2", text: "Item" }, { kind: "image", purpose: "lasso", label: "C", dataUrl: SAMPLE_PNG }],
      signal: new AbortController().signal,
    }).catch((e: unknown) => e);
    expect(exhaustedMock).toHaveBeenCalledTimes(1);
    expect(exhaustedErr).toBeInstanceOf(LiveStreamError);
    expect((exhaustedErr as LiveStreamError).info.type).toBe("invalid_request_error");

    stubFetch(() => Promise.reject(new Error("offline")));
    await configureLiveKey({ apiKey: "demo-byok-token", provider: "openai-compatible", baseUrl: "https://provider.example/v1", model: "deepseek-v4.1-flash" });
    const byokFailMock = stubFetch((input) => String(input) === "/api/live"
      ? Promise.resolve(new Response("not found", { status: 404 }))
      : Promise.resolve(new Response(JSON.stringify({ error: { type: "bad_req", message: "vision content type rejected" } }), { status: 400 })));
    const byokErr = await streamLiveOpenUi({
      prompt: "Build surface",
      attachments: [{ kind: "text", purpose: "lasso", label: "R1", text: "Rent 1200" }, { kind: "image", purpose: "lasso", label: "Crop", dataUrl: SAMPLE_WEBP }],
      signal: new AbortController().signal,
      onChunk: () => undefined,
    }).catch((e: unknown) => e);
    expect(byokErr).toBeInstanceOf(LiveStreamError);
    expect(byokFailMock.mock.calls.filter(([url]) => String(url) === "/api/live")).toHaveLength(1);
    expect(byokFailMock.mock.calls.filter(([url]) => String(url).startsWith("https://provider.example"))).toHaveLength(2);
  });

  it("R032: flags orphaned statements in hasStrictOpenUiErrors and repairs or rejects orphaned patches", async () => {
    const orphanVal = validateOpenUiProgram(`${BASE_SURFACE}\nghost = SurfaceHeader("Orphan", "Dead")`);
    expect(hasBlockingErrors(orphanVal)).toBe(false); expect(hasStrictOpenUiErrors(orphanVal)).toBe(true);
    let turn = 0; const onRepair = vi.fn();
    const repairMock = stubFetch(() => Promise.resolve(turn++ === 0
      ? sseResponse([deltaFrame('ghost = SurfaceHeader("Orphan", "Dead")\n'), 'event: done\ndata: {"ok":true}\n\n'])
      : sseResponse([deltaFrame('root = Surface([head, ghost])\nghost = SurfaceHeader("Linked", "Live")\n'), 'event: done\ndata: {"ok":true}\n\n'])));
    const repaired = await streamLivePatch({ patchId: "add-ghost", instruction: "Add panel", currentCode: BASE_SURFACE, onRepair, signal: new AbortController().signal });
    expect(onRepair).toHaveBeenCalledTimes(1); expect(repairMock).toHaveBeenCalledTimes(2);
    expect(String(repairMock.mock.calls[1]?.[1]?.body)).toContain("orphaned:");
    expect(validateOpenUiProgram(repaired.mergedCode)).toEqual({ ok: true, errors: [] });
    stubFetch(() => Promise.resolve(sseResponse([deltaFrame('ghost = SurfaceHeader("StillOrphan", "Dead")\n'), 'event: done\ndata: {"ok":true}\n\n'])));
    const rejected = await streamLivePatch({ patchId: "bad-ghost", instruction: "Add panel", currentCode: BASE_SURFACE, signal: new AbortController().signal }).catch((e: unknown) => e);
    expect(rejected).toBeInstanceOf(LiveStreamError); expect((rejected as LiveStreamError).info.type).toBe("parse_error");
  });
});
