import { afterEach, describe, expect, it, vi } from "vitest";
import {
  captureNativeLassoRegion,
  MAX_LASSO_IMAGE_BYTES,
  MIN_LASSO_REGION_PX,
  setNativeLassoArmed,
} from "./lassoBridge";

function stubInternals(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
}

const VALID_JPEG_URL = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lassoBridge", () => {
  it("arms and disarms native lasso via set_lasso_armed and falls back cleanly outside Tauri", async () => {
    await expect(setNativeLassoArmed(true)).resolves.toBe(false);
    await expect(setNativeLassoArmed(false)).resolves.toBe(false);

    const invoke = vi.fn(async () => undefined);
    stubInternals(invoke);
    await expect(setNativeLassoArmed(true)).resolves.toBe(true);
    await expect(setNativeLassoArmed(false)).resolves.toBe(true);
    expect(invoke).toHaveBeenNthCalledWith(1, "set_lasso_armed", { armed: true });
    expect(invoke).toHaveBeenNthCalledWith(2, "set_lasso_armed", { armed: false });

    stubInternals(async () => {
      throw new Error("ipc_down");
    });
    await expect(setNativeLassoArmed(true)).resolves.toBe(false);
  });

  it("returns clean non-Tauri fallback when capturing outside the native shell", async () => {
    const res = await captureNativeLassoRegion({ x: 40, y: 50, w: 200, h: 120 });
    expect(res).toEqual({
      ok: false,
      imageDataUrl: null,
      mime: null,
      width: 0,
      height: 0,
      blocks: [],
      window: null,
      privateHit: false,
      reason: "not_native",
    });
  });

  it("rejects regions smaller than 24px or non-finite before calling Tauri IPC", async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    stubInternals(invoke);

    const tooNarrow = await captureNativeLassoRegion({ x: 10, y: 10, w: MIN_LASSO_REGION_PX - 1, h: 80 });
    const tooShort = await captureNativeLassoRegion({ x: 10, y: 10, w: 80, h: MIN_LASSO_REGION_PX - 0.1 });
    const nonFinite = await captureNativeLassoRegion({ x: Number.NaN, y: 10, w: 80, h: 80 });

    expect(tooNarrow.ok).toBe(false);
    expect(tooNarrow.reason).toBe("invalid_region");
    expect(tooShort.ok).toBe(false);
    expect(tooShort.reason).toBe("invalid_region");
    expect(nonFinite.ok).toBe(false);
    expect(nonFinite.reason).toBe("invalid_region");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("returns sanitized JPEG image, blocks, and window metadata on valid capture", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const invoke = vi.fn(async () => ({
      ok: true,
      imageDataUrl: VALID_JPEG_URL,
      mime: "image/jpeg",
      width: 640,
      height: 420,
      blocks: [
        { id: "b1", text: "Total 420 EUR", rect: { x: 10, y: 20, w: 200, h: 30 }, role: "AXStaticText" },
        { id: "", text: "dropped", rect: { x: 0, y: 0, w: 10, h: 10 } },
      ],
      window: { app: "TextEdit", title: "notes.txt", pid: 1234, windowId: 42 },
      privateHit: false,
      reason: null,
    }));
    stubInternals(invoke);

    const res = await captureNativeLassoRegion({ x: 10, y: 20, w: 320, h: 210 });
    expect(invoke).toHaveBeenCalledWith("capture_lasso_region", { x: 10, y: 20, w: 320, h: 210 });
    expect(res).toEqual({
      ok: true,
      imageDataUrl: VALID_JPEG_URL,
      mime: "image/jpeg",
      width: 640,
      height: 420,
      blocks: [{ id: "b1", text: "Total 420 EUR", rect: { x: 10, y: 20, w: 200, h: 30 }, role: "AXStaticText" }],
      window: { app: "TextEdit", title: "notes.txt", pid: 1234, windowId: 42 },
      privateHit: false,
      reason: null,
    });
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("omits imageDataUrl whenever privateHit is true even if payload carried one", async () => {
    stubInternals(async () => ({
      ok: true,
      imageDataUrl: VALID_JPEG_URL,
      mime: "image/jpeg",
      width: 640,
      height: 420,
      blocks: [{ id: "b1", text: "Username", rect: { x: 12, y: 18, w: 90, h: 20 }, role: "AXStaticText" }],
      window: { app: "1Password", title: "Vault", pid: 99, windowId: 5 },
      privateHit: true,
      reason: "private_region",
    }));

    const res = await captureNativeLassoRegion({ x: 10, y: 10, w: 120, h: 80 });
    expect(res.ok).toBe(true);
    expect(res.privateHit).toBe(true);
    expect(res.imageDataUrl).toBeNull();
    expect(res.mime).toBeNull();
    expect(res.width).toBe(0);
    expect(res.height).toBe(0);
    expect(res.blocks).toHaveLength(1);
    expect(res.reason).toBe("private_region");
  });

  it("rejects non-JPEG or oversized image payloads and handles screen_permission_denied", async () => {
    stubInternals(async () => ({
      ok: true,
      imageDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      mime: "image/jpeg",
      width: 100,
      height: 100,
      blocks: [],
      window: null,
      privateHit: false,
      reason: null,
    }));
    const badMime = await captureNativeLassoRegion({ x: 0, y: 0, w: 100, h: 100 });
    expect(badMime.imageDataUrl).toBeNull();
    expect(badMime.mime).toBeNull();

    const oversizedB64 = "A".repeat(Math.ceil((MAX_LASSO_IMAGE_BYTES + 12) / 3) * 4);
    stubInternals(async () => ({
      ok: true,
      imageDataUrl: `data:image/jpeg;base64,${oversizedB64}`,
      mime: "image/jpeg",
      width: 1280,
      height: 720,
      blocks: [],
      window: null,
      privateHit: false,
      reason: null,
    }));
    const tooBig = await captureNativeLassoRegion({ x: 0, y: 0, w: 200, h: 200 });
    expect(tooBig.imageDataUrl).toBeNull();

    stubInternals(async () => ({
      ok: true,
      imageDataUrl: null,
      mime: null,
      width: 0,
      height: 0,
      blocks: [{ id: "b1", text: "Visible AX line", rect: { x: 14, y: 24, w: 140, h: 20 }, role: "AXStaticText" }],
      window: { app: "TextEdit", title: "notes.txt", pid: 7, windowId: 12 },
      privateHit: false,
      reason: "screen_permission_denied",
    }));
    const denied = await captureNativeLassoRegion({ x: 10, y: 10, w: 200, h: 100 });
    expect(denied.ok).toBe(true);
    expect(denied.imageDataUrl).toBeNull();
    expect(denied.reason).toBe("screen_permission_denied");
    expect(denied.blocks).toHaveLength(1);
  });

  it("swallows native invoke errors without throwing", async () => {
    stubInternals(async () => {
      throw new Error("timeout");
    });
    const res = await captureNativeLassoRegion({ x: 0, y: 0, w: 100, h: 100 });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("invoke_failed");
    expect(res.imageDataUrl).toBeNull();
  });
});
