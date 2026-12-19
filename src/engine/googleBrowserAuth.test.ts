import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearBrowserGoogleSession,
  getBrowserGoogleStatus,
  getSavedGoogleClientId,
  handleGoogleRedirectPopup,
  isValidGoogleClientId,
  saveGoogleClientId,
} from "./googleBrowserAuth";

afterEach(() => {
  clearBrowserGoogleSession();
  vi.unstubAllGlobals();
});

describe("googleBrowserAuth", () => {
  it("validates Google OAuth Client IDs strictly", () => {
    expect(isValidGoogleClientId("123456789012-abc.apps.googleusercontent.com")).toBe(true);
    expect(isValidGoogleClientId("not-a-client-id")).toBe(false);
    expect(isValidGoogleClientId("short.apps.googleusercontent.com")).toBe(false);
    expect(isValidGoogleClientId("")).toBe(false);
  });

  it("persists only valid Client IDs and never stores tokens in localStorage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });
    expect(saveGoogleClientId("invalid")).toBeNull();
    expect(getSavedGoogleClientId()).toBe("");
    const valid = "123456789012-forma.apps.googleusercontent.com";
    expect(saveGoogleClientId(valid)).toBe(valid);
    expect(getSavedGoogleClientId()).toBe(valid);
    expect(saveGoogleClientId("")).toBe("");
    expect(getSavedGoogleClientId()).toBe("");
    expect(getBrowserGoogleStatus()).toBeNull();
  });

  it("posts popup OAuth hash back strictly to window.location.origin and closes", () => {
    const postMessage = vi.fn();
    const close = vi.fn();
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        origin: "https://forma.example.com",
        pathname: "/",
        search: "",
        hash: "#access_token=tok123&expires_in=3600&scope=openid%20email&state=s1",
      },
      history: { replaceState },
      opener: { postMessage },
      close,
    });
    expect(handleGoogleRedirectPopup()).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/");
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "forma:google-browser-auth", ok: true, accessToken: "tok123", state: "s1" }),
      "https://forma.example.com",
    );
    expect(close).toHaveBeenCalledOnce();
  });
});
