import { afterEach, describe, expect, it, vi } from "vitest";
import { clearLiveKey, configureLiveKey, fetchLiveStatus, hasSessionLiveKey } from "./liveClient";

const config = { apiKey: "synthetic-entry", provider: "openai-compatible", model: "test-model" } as const;
const publicStatus = {
  available: true, model: "default-model", models: ["default-model"],
  source: "env", statelessProxy: true, provider: "openui-gateway",
};

afterEach(async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await clearLiveKey();
  vi.unstubAllGlobals();
});

describe("key setup on a hosted site", () => {
  it("keeps a personal key in memory without sending it to a configuration endpoint", async () => {
    vi.stubGlobal("location", new URL("https://workspace.example"));
    const request = vi.fn(() => Promise.resolve(Response.json(publicStatus)));
    vi.stubGlobal("fetch", request);
    const status = await configureLiveKey(config);
    expect(request).not.toHaveBeenCalled();
    expect(hasSessionLiveKey()).toBe(true);
    expect(status).toMatchObject({ provider: config.provider, model: config.model, source: "browser" });
    expect(JSON.stringify(status)).not.toContain(config.apiKey);

    // Updating the availability of the server key should not obscure the user's selected model.
    expect(await fetchLiveStatus()).toMatchObject({ model: config.model, source: "browser" });
    expect(await clearLiveKey()).toMatchObject({ model: publicStatus.model, source: "env" });
    expect(hasSessionLiveKey()).toBe(false);
    expect(request.mock.calls.every(([url]: unknown[]) => url === "/api/live/status")).toBe(true);
  });
});
