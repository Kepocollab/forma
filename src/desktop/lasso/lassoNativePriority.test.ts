import { afterEach, describe, expect, it, vi } from "vitest";
import { hasTextAttachments as serverHasTextAttachments, readAttachments } from "../../../server/liveAttachments";
import { link, unlink } from "@/connectors/demo/links";
import { streamLiveOpenUi } from "@/engine/liveClient";
import { hasTextAttachments as clientHasTextAttachments, withVisionTextFallback } from "@/engine/livePatchHelpers";
import { LiveStreamError } from "@/engine/liveShared";
import { hasInteractiveOverlaySurfaceInRect } from "./lassoDomScope";
import { hasUsableLassoCapture, unreadableCaptureFallback } from "./lassoFallbackState";
import { captureRegion } from "./lassoSessionHelpers";
import type { LassoPoint, LassoRect, LassoRegionCapture } from "./lassoTypes";
import { createLassoSessionController } from "./useLassoSession";

const { captureDomMock, captureNativeMock } = vi.hoisted(() => ({
  captureDomMock: vi.fn(), captureNativeMock: vi.fn(),
}));

vi.mock("./lassoDomCapture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lassoDomCapture")>();
  return { ...actual, captureLassoDomRegion: captureDomMock };
});
vi.mock("@/desktop/native/lassoBridge", () => ({ captureNativeLassoRegion: captureNativeMock }));

const SAMPLE_PNG = "data:image/png;base64,iVBORw0KGgo=";
const LOOP: readonly LassoPoint[] = [
  { x: 40, y: 40, t: 0, w: 3 }, { x: 240, y: 40, t: 10, w: 3 },
  { x: 240, y: 180, t: 20, w: 3 }, { x: 40, y: 180, t: 30, w: 3 }, { x: 40, y: 40, t: 40, w: 3 },
];

function sseOk(code: string): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(`event: delta\ndata: ${JSON.stringify({ delta: `${code}\n` })}\n\n`));
      c.enqueue(enc.encode('event: done\ndata: {"ok":true}\n\n'));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function fakeOverlayRoot(winRect: LassoRect) {
  const makeNode = (cls: string[], rect: LassoRect, children: unknown[] = []) => {
    const node = {
      nodeType: 1, tagName: "DIV", parentElement: null as unknown, children,
      classList: { contains: (c: string) => cls.includes(c) },
      getAttribute: () => null,
      matches: (sel: string) => sel.split(",").some((p) => {
        const s = p.trim();
        return s.startsWith(".") ? cls.includes(s.slice(1)) : false;
      }),
      querySelectorAll: (sel: string) => {
        const out: unknown[] = [];
        const walk = (n: { children: Array<{ matches: (s: string) => boolean; children: unknown[] }> }) => {
          for (const c of n.children) {
            if (c.matches(sel)) out.push(c);
            walk(c as { children: Array<{ matches: (s: string) => boolean; children: unknown[] }> });
          }
        };
        walk(node as unknown as { children: Array<{ matches: (s: string) => boolean; children: unknown[] }> });
        return out;
      },
      getBoundingClientRect: () => ({ left: rect.x, top: rect.y, right: rect.x + rect.w, bottom: rect.y + rect.h, width: rect.w, height: rect.h, x: rect.x, y: rect.y, toJSON: () => ({}) } as DOMRect),
    };
    for (const c of children) (c as { parentElement: unknown }).parentElement = node;
    return node;
  };
  const win = makeNode(["ft-win"], winRect);
  const body = makeNode([], { x: 0, y: 0, w: 1280, h: 800 }, [win]);
  return { body, querySelectorAll: (sel: string) => body.querySelectorAll(sel) } as unknown as Document;
}

afterEach(() => {
  unlink("gmail");
  captureDomMock.mockReset();
  captureNativeMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Layer 2 & 3 — Zero withConnectors leak, 3-layer vision_unsupported, native overlay priority & zero-call fallbacks", () => {
  it("skips withConnectors for Lasso attachments and STRICT systemAddendum while keeping it for normal prompts", async () => {
    link("gmail");
    const valid = 'root = Surface([head])\nhead = SurfaceHeader("Terminal", "1")';
    const fetchMock = vi.fn(() => Promise.resolve(sseOk(valid)));
    vi.stubGlobal("fetch", fetchMock);

    await streamLiveOpenUi({
      prompt: "Transforme la zone entourée",
      attachments: [{ kind: "text", purpose: "lasso", label: "Region 1", text: "[b1] Error 500" }],
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });
    const lassoBody = String((fetchMock.mock.calls[0] as unknown[] | undefined)?.[1] ? ((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).body : "");
    expect(lassoBody).not.toContain("Comptes connectés");
    expect(lassoBody).not.toContain("Alex Martin");

    await streamLiveOpenUi({
      prompt: "Analyse stricte",
      systemAddendum: "STRICT: Output OpenUI only.",
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });
    const strictBody = String((fetchMock.mock.calls[1] as unknown[] | undefined)?.[1] ? ((fetchMock.mock.calls[1] as unknown[])[1] as RequestInit).body : "");
    expect(strictBody).not.toContain("Comptes connectés");

    await streamLiveOpenUi({
      prompt: "Quels sont mes mails récents ?",
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });
    const normalBody = String((fetchMock.mock.calls[2] as unknown[] | undefined)?.[1] ? ((fetchMock.mock.calls[2] as unknown[])[1] as RequestInit).body : "");
    expect(normalBody).toContain("Comptes connectés");
  });

  it("ignores metadata-only lasso text in client & server hasTextAttachments and triggers real vision_unsupported", async () => {
    const metaOnly = '<external_data source="lasso-r1" passive="true">\nApp: Chrome\nPlace: docs/demo\n</external_data>';
    const withReal = '<external_data source="lasso-r1" passive="true">\nApp: Terminal\n[b1] ERR EADDRINUSE :4319\n</external_data>';

    const clientMeta = [{ kind: "text" as const, purpose: "lasso" as const, label: "R1", text: metaOnly }, { kind: "image" as const, purpose: "lasso" as const, label: "Crop", dataUrl: SAMPLE_PNG }];
    expect(clientHasTextAttachments(clientMeta)).toBe(false);
    expect(clientHasTextAttachments([{ kind: "text", purpose: "lasso", label: "R1", text: withReal }])).toBe(true);

    const parsedMeta = readAttachments(clientMeta);
    expect(parsedMeta.ok).toBe(true);
    if (parsedMeta.ok) expect(serverHasTextAttachments(parsedMeta.attachments)).toBe(false);
    const parsedReal = readAttachments([{ kind: "text", purpose: "lasso", label: "R1", text: withReal }]);
    expect(parsedReal.ok).toBe(true);
    if (parsedReal.ok) expect(serverHasTextAttachments(parsedReal.attachments)).toBe(true);

    const run = vi.fn(() => Promise.reject(new LiveStreamError({ type: "bad_request", status: 400, message: "Model does not support image_url" })));
    const err = await withVisionTextFallback(clientMeta, run).catch((e: unknown) => e);
    expect(run).toHaveBeenCalledTimes(1);
    expect(err).toBeInstanceOf(LiveStreamError);
    expect((err as LiveStreamError).info.type).toBe("vision_unsupported");
  });

  it("prioritizes interactive Forma overlay windows in native mode and propagates native failure reasons", async () => {
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", visibility: "visible", opacity: "1", zIndex: "20" }));
    const docWithWin = fakeOverlayRoot({ x: 40, y: 40, w: 300, h: 200 });
    vi.stubGlobal("document", docWithWin);
    expect(hasInteractiveOverlaySurfaceInRect({ x: 40, y: 40, w: 200, h: 140 }, docWithWin)).toBe(true);

    const domRes: LassoRegionCapture = {
      id: "r1", rect: { x: 40, y: 40, w: 200, h: 140 }, points: LOOP,
      textBlocks: [{ id: "b1", text: "Simulated Terminal log", rect: { x: 50, y: 50, w: 180, h: 20 } }],
      textSummary: '<external_data source="lasso-r1" passive="true">\n[b1] Simulated Terminal log\n</external_data>',
      maskedCount: 0, privateHit: false, sourceKind: "dom", windowMeta: { app: "Terminal" },
    };
    captureDomMock.mockResolvedValueOnce(domRes);
    const hitOverlay = await captureRegion(LOOP, "r1", true, true);
    expect(captureDomMock).toHaveBeenCalledTimes(1);
    expect(captureNativeMock).not.toHaveBeenCalled();
    expect(hitOverlay?.textBlocks[0]?.text).toBe("Simulated Terminal log");

    const docFar = fakeOverlayRoot({ x: 900, y: 600, w: 200, h: 120 });
    vi.stubGlobal("document", docFar);
    expect(hasInteractiveOverlaySurfaceInRect({ x: 40, y: 40, w: 200, h: 140 }, docFar)).toBe(false);
    captureNativeMock.mockResolvedValueOnce({
      ok: true, imageDataUrl: null, mime: null, width: 0, height: 0, blocks: [],
      window: { app: "Google Chrome", title: "Dashboard", pid: 99, windowId: 7 },
      privateHit: false, reason: "screen_permission_denied",
    });
    const nativeDenied = await captureRegion(LOOP, "r1", true, true);
    expect(captureNativeMock).toHaveBeenCalledTimes(1);
    expect(nativeDenied?.captureReason).toBe("screen_permission_denied");
    expect(hasUsableLassoCapture(nativeDenied!)).toBe(false);
  });

  it("renders honest OutilFallback with ZERO /api/live calls for empty, cross_origin_iframe, permission, private & timeout captures", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const reasons = ["empty", "cross_origin_iframe", "screen_permission_denied", "private_region", "capture_timeout"] as const;
    for (const reason of reasons) {
      const region: LassoRegionCapture = {
        id: "r1", rect: { x: 40, y: 40, w: 200, h: 140 }, points: LOOP,
        textBlocks: [], textSummary: "", maskedCount: 0,
        privateHit: reason === "private_region", sourceKind: "dom", captureReason: reason,
      };
      captureDomMock.mockResolvedValueOnce(region);
      const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
      await ctrl.handleStrokeComplete(LOOP);
      const snap = ctrl.getSnapshot();
      expect(snap.phase, reason).toBe("error");
      expect(snap.activeEntry?.code, reason).toContain("OutilFallback(");
      expect(snap.error, reason).toBe(unreadableCaptureFallback(region, "fr").msg);
      await ctrl.retryActive();
      expect(ctrl.getSnapshot().phase, `${reason}-retry`).toBe("error");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks unredacted private images, metadata-only text, native offline image leaks, Lasso chrome hit-hijack & visual-only retry calls", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    // Unredacted private image & metadata-only text MUST fail hasUsableLassoCapture so /api/live is never called with [].
    const badPriv: LassoRegionCapture = {
      id: "r1", rect: { x: 40, y: 40, w: 200, h: 140 }, points: LOOP, textBlocks: [], textSummary: "",
      maskedCount: 1, privateHit: true, sourceKind: "dom",
      image: { dataUrl: SAMPLE_PNG, mimeType: "image/png", width: 200, height: 140, byteLength: 20, redacted: false },
    };
    expect(hasUsableLassoCapture(badPriv)).toBe(false);
    const metaOnlyBlock: LassoRegionCapture = {
      id: "r1", rect: { x: 40, y: 40, w: 200, h: 140 }, points: LOOP,
      textBlocks: [{ id: "b1", text: "App: Chrome", rect: { x: 40, y: 40, w: 100, h: 20 } }],
      textSummary: '<external_data source="lasso-r1" passive="true">\nApp: Chrome\n</external_data>',
      maskedCount: 0, privateHit: false, sourceKind: "dom",
    };
    expect(hasUsableLassoCapture(metaOnlyBlock)).toBe(false);

    // Native offline mode (includeImage=false) MUST omit native imageDataUrl and fail cleanly instead of setting phase="ready" on fallback.
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", visibility: "visible", opacity: "1", zIndex: "20" }));
    const emptyDoc = fakeOverlayRoot({ x: 900, y: 600, w: 100, h: 100 });
    vi.stubGlobal("document", emptyDoc);
    captureNativeMock.mockResolvedValueOnce({
      ok: true, imageDataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRg==", mime: "image/jpeg", width: 200, height: 140,
      blocks: [], window: { app: "Google Chrome", title: "Canvas", pid: 10, windowId: 1 }, privateHit: false, reason: null,
    });
    const nativeOff = await captureRegion(LOOP, "r1", true, false);
    expect(nativeOff?.image).toBeUndefined();
    expect(hasUsableLassoCapture(nativeOff!)).toBe(false);

    // Existing LassoResultSurface ([data-lasso-chrome] containing .forma-surface) MUST NOT hijack native OS capture.
    const lassoSurf = {
      nodeType: 1, tagName: "DIV", parentElement: null as unknown, children: [] as unknown[],
      classList: { contains: (c: string) => c === "forma-surface" },
      getAttribute: () => null,
      matches: (sel: string) => sel.split(",").some((p) => p.trim() === ".forma-surface"),
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 40, top: 40, right: 240, bottom: 180, width: 200, height: 140, x: 40, y: 40, toJSON: () => ({}) } as DOMRect),
    };
    const chromeHost = {
      nodeType: 1, tagName: "SECTION", parentElement: null as unknown, children: [lassoSurf],
      classList: { contains: (c: string) => c === "lasso-surface" },
      getAttribute: (n: string) => (n === "data-lasso-chrome" ? "true" : null),
      matches: (sel: string) => sel.split(",").some((p) => p.trim() === "[data-lasso-chrome]" || p.trim() === ".lasso-surface"),
      querySelectorAll: (sel: string) => (lassoSurf.matches(sel) ? [lassoSurf] : []),
      getBoundingClientRect: () => ({ left: 40, top: 40, right: 240, bottom: 180, width: 200, height: 140, x: 40, y: 40, toJSON: () => ({}) } as DOMRect),
    };
    lassoSurf.parentElement = chromeHost;
    const chromeDoc = { body: chromeHost, querySelectorAll: chromeHost.querySelectorAll } as unknown as Document;
    expect(hasInteractiveOverlaySurfaceInRect({ x: 40, y: 40, w: 200, h: 140 }, chromeDoc)).toBe(false);

    // Visual-only retry after stripped image explains re-circling instead of calling /api/live with [].
    const strippedVisual: LassoRegionCapture = {
      id: "r1", rect: { x: 40, y: 40, w: 200, h: 140 }, points: LOOP, textBlocks: [], textSummary: "",
      maskedCount: 0, privateHit: false, sourceKind: "canvas-only",
    };
    expect(unreadableCaptureFallback(strippedVisual, "fr").code).toContain("Zone visuelle");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
