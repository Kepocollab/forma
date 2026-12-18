import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimMainCover, notifyCoverPainted, notifyCoverPreloaded, onNativeLaunch,
} from "../native/tauriBridge";

function stubInternals(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("native cover handshake bridge", () => {
  it("is a guarded no-op outside Tauri and swallows native failures", async () => {
    await expect(claimMainCover(3)).resolves.toBeNull();
    await expect(notifyCoverPreloaded(3)).resolves.toBeUndefined();
    await expect(notifyCoverPainted(3)).resolves.toBeUndefined();
    stubInternals(async () => {
      throw new Error("offline");
    });
    await expect(claimMainCover(3)).resolves.toBeNull();
    await expect(notifyCoverPreloaded(3)).resolves.toBeUndefined();
    await expect(notifyCoverPainted(3)).resolves.toBeUndefined();
  });

  it("claims a validated snapshot rect with coverSeq and acks through the shell commands", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "main_cover") return { png: "A".repeat(40), x: 12.5, y: 40, w: 980, h: 640 };
      return undefined;
    });
    stubInternals(invoke);
    await expect(claimMainCover(7)).resolves.toEqual({ png: "A".repeat(40), x: 12.5, y: 40, w: 980, h: 640 });
    expect(invoke).toHaveBeenCalledWith("main_cover", { seq: 7 });
    await notifyCoverPreloaded(7);
    await notifyCoverPainted(7);
    expect(invoke).toHaveBeenCalledWith("cover_preloaded", { seq: 7 });
    expect(invoke).toHaveBeenCalledWith("cover_painted", { seq: 7 });
  });

  it("rejects malformed or unusable cover payloads", async () => {
    for (const raw of [
      null,
      { png: "short", x: 0, y: 0, w: 10, h: 10 },
      { png: "A".repeat(40), x: 0, y: 0, w: 2, h: 2 },
      { png: "A".repeat(40), x: Number.NaN, y: 0, w: 100, h: 100 },
    ]) {
      stubInternals(async () => raw);
      await expect(claimMainCover(1)).resolves.toBeNull();
      vi.unstubAllGlobals();
    }
  });

  it("keeps the internal cover sequence only as a positive integer", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const seen: unknown[] = [];
    const off = onNativeLaunch((payload) => seen.push(payload));
    target.dispatchEvent(new CustomEvent("forma-launch", { detail: { lang: "fr", coverSeq: 4 } }));
    target.dispatchEvent(new CustomEvent("forma-launch", { detail: { coverSeq: -2, prompt: " hi " } }));
    off();
    expect(seen).toEqual([{ lang: "fr", coverSeq: 4 }, { prompt: "hi" }]);
  });
});
