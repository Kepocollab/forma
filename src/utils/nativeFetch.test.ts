import { afterEach, describe, expect, it, vi } from "vitest";
import { NATIVE_ENGINE_BASE, installNativeFetch, isNativeWebview, nativeApiUrl } from "./nativeFetch";

interface FakeWindow {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
  fetch: typeof fetch;
}

function makeFetchSpy() {
  return vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(new Response("ok")),
  );
}

function stubNativeWindow(fetchImpl: typeof fetch): FakeWindow {
  const win: FakeWindow = { __TAURI_INTERNALS__: {}, fetch: fetchImpl };
  vi.stubGlobal("window", win);
  return win;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isNativeWebview", () => {
  it("detects __TAURI_INTERNALS__", () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: () => Promise.resolve() } });
    vi.stubGlobal("location", { search: "" });
    expect(isNativeWebview()).toBe(true);
  });

  it("detects __TAURI__", () => {
    vi.stubGlobal("window", { __TAURI__: {} });
    vi.stubGlobal("location", { search: "" });
    expect(isNativeWebview()).toBe(true);
  });

  it("detects ?shell=native in location.search", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { search: "?shell=native" });
    expect(isNativeWebview()).toBe(true);
    vi.stubGlobal("location", { search: "?lang=fr&shell=native" });
    expect(isNativeWebview()).toBe(true);
  });

  it("detects tauri: protocol and Windows Tauri v2 WebView2 tauri.localhost hostnames", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { protocol: "tauri:", hostname: "localhost", search: "" });
    expect(isNativeWebview()).toBe(true);
    vi.stubGlobal("location", { protocol: "http:", hostname: "tauri.localhost", search: "" });
    expect(isNativeWebview()).toBe(true);
    vi.stubGlobal("location", { protocol: "https:", hostname: "sub.tauri.localhost", search: "" });
    expect(isNativeWebview()).toBe(true);
    vi.stubGlobal("location", { protocol: "https:", hostname: "evil-tauri.localhost", search: "" });
    expect(isNativeWebview()).toBe(false);
    vi.stubGlobal("location", { protocol: "https:", hostname: "tauri.localhost.evil.com", search: "" });
    expect(isNativeWebview()).toBe(false);
  });

  it("rewrites /api/system/* under Windows WebView2 http://tauri.localhost", async () => {
    const original = makeFetchSpy();
    const win = { fetch: original as unknown as typeof fetch };
    vi.stubGlobal("window", win);
    vi.stubGlobal("location", { protocol: "http:", hostname: "tauri.localhost", search: "" });
    const restore = installNativeFetch();
    await win.fetch("/api/system/status");
    await win.fetch("/api/system/disk");
    expect(original.mock.calls[0]?.[0]).toBe(`${NATIVE_ENGINE_BASE}/api/system/status`);
    expect(original.mock.calls[1]?.[0]).toBe(`${NATIVE_ENGINE_BASE}/api/system/disk`);
    restore();
  });

  it("is false outside the native webview and never throws without globals", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { search: "?shell=web" });
    expect(isNativeWebview()).toBe(false);
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("location", undefined);
    expect(isNativeWebview()).toBe(false);
  });
});

describe("nativeApiUrl", () => {
  it("rewrites same-origin /api/* paths to the sidecar", () => {
    expect(nativeApiUrl("/api/live")).toBe(`${NATIVE_ENGINE_BASE}/api/live`);
    expect(nativeApiUrl("/api/stream?trace=1")).toBe(`${NATIVE_ENGINE_BASE}/api/stream?trace=1`);
    expect(nativeApiUrl("/api/health", "http://127.0.0.1:4400")).toBe("http://127.0.0.1:4400/api/health");
    expect(nativeApiUrl("/api/health", "http://127.0.0.1:4400/")).toBe("http://127.0.0.1:4400/api/health");
  });

  it("leaves non-API, absolute, protocol-relative, and relative URLs untouched", () => {
    for (const untouched of [
      "https://example.com/api/live",
      "http://localhost:5178/api/live",
      "/apix",
      "//evil.com/api/live",
      "api/live",
      "/api",
      "/assets/app.js",
      "data:text/plain,api/live",
    ]) {
      expect(nativeApiUrl(untouched)).toBe(untouched);
    }
  });
});

describe("installNativeFetch", () => {
  it("rewrites /api/* string calls, preserves init/this, and leaves other inputs alone", async () => {
    const original = makeFetchSpy();
    const win = stubNativeWindow(original as unknown as typeof fetch);
    const restore = installNativeFetch();
    const init: RequestInit = {
      method: "POST",
      body: '{"x":1}',
      headers: { "Content-Type": "application/json" },
    };

    await win.fetch("/api/live", init);
    expect(original).toHaveBeenCalledTimes(1);
    expect(original.mock.calls[0]?.[0]).toBe(`${NATIVE_ENGINE_BASE}/api/live`);
    expect(original.mock.calls[0]?.[1]).toBe(init);
    expect(original.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(original.mock.calls[0]?.[1]?.body).toBe('{"x":1}');
    expect(original.mock.contexts[0]).toBe(win);

    await win.fetch("/api/stream?trace=1");
    expect(original.mock.calls[1]).toEqual([`${NATIVE_ENGINE_BASE}/api/stream?trace=1`]);

    await win.fetch("https://example.com/api/live", { method: "GET" });
    expect(original.mock.calls[2]?.[0]).toBe("https://example.com/api/live");

    const request = new Request("http://tauri.localhost/api/work");
    await win.fetch(request);
    expect(original.mock.calls[3]?.[0]).toBe(request);

    restore();
  });

  it("is idempotent and only unwraps on restore if still installed", () => {
    const original = makeFetchSpy();
    const win = stubNativeWindow(original as unknown as typeof fetch);
    const restoreA = installNativeFetch();
    const wrapped = win.fetch;
    expect(wrapped).not.toBe(original);

    const restoreB = installNativeFetch();
    expect(win.fetch).toBe(wrapped);
    restoreB();
    expect(win.fetch).toBe(wrapped);

    restoreA();
    expect(win.fetch).toBe(original);

    const restoreC = installNativeFetch();
    expect(win.fetch).not.toBe(original);
    const replacement = makeFetchSpy() as unknown as typeof fetch;
    win.fetch = replacement;
    restoreC();
    expect(win.fetch).toBe(replacement);
  });

  it("is a no-op outside the native webview", () => {
    const original = makeFetchSpy();
    const win = { fetch: original as unknown as typeof fetch };
    vi.stubGlobal("window", win);
    vi.stubGlobal("location", { search: "" });
    const restore = installNativeFetch();
    expect(win.fetch).toBe(original);
    restore();
    expect(win.fetch).toBe(original);

    vi.stubGlobal("window", undefined);
    vi.stubGlobal("location", undefined);
    const restoreSsr = installNativeFetch();
    expect(() => restoreSsr()).not.toThrow();
  });
});
