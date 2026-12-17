import { isApplePlatform } from "./platformShortcut";

export type OsPlatform = "mac" | "windows" | "linux";
export type DesktopTargetOs = "mac" | "windows";

export const REAL_DESKTOP_BRIDGE_URL = "http://127.0.0.1:4323";

export interface RealDesktopHealth {
  running: boolean;
  platform?: OsPlatform;
  version?: string;
}

export interface RealDesktopLaunchPayload {
  lang?: "fr" | "en";
  theme?: "light" | "dark";
  prompt?: string;
}

interface NavigatorShape {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}

/** Reads an optional `?os=mac|windows|linux` URL override for previewing platform badges. */
export function parseOsOverride(search?: string): OsPlatform | null {
  const raw =
    search !== undefined
      ? search
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  if (!raw) return null;
  const value = new URLSearchParams(raw).get("os")?.trim().toLowerCase();
  if (value === "mac" || value === "macos" || value === "darwin") return "mac";
  if (value === "windows" || value === "win" || value === "win32") return "windows";
  if (value === "linux") return "linux";
  return null;
}

/** Detects the host OS without throwing in SSR or Node tests. */
export function detectOsPlatform(nav?: NavigatorShape | null, search?: string): OsPlatform {
  const override = parseOsOverride(search);
  if (override) return override;
  const target =
    nav === undefined ? (typeof navigator !== "undefined" ? (navigator as NavigatorShape) : null) : nav;
  if (!target) return "windows";
  if (isApplePlatform(target)) return "mac";
  const combined = `${target.platform ?? ""} ${target.userAgentData?.platform ?? ""} ${target.userAgent ?? ""}`;
  if (/win(?:dows|32|64|ce)?/i.test(combined)) return "windows";
  if (/linux|x11/i.test(combined)) return "linux";
  return "windows";
}

/** Maps host OS onto the two desktop targets (Apple Mac vs Windows). */
export function detectDesktopTargetOs(nav?: NavigatorShape | null, search?: string): DesktopTargetOs {
  return detectOsPlatform(nav, search) === "mac" ? "mac" : "windows";
}

/** True when running inside the bundled Tauri v2 native desktop shell. */
export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

/** Checks whether the local Forma Desktop companion bridge is listening on 127.0.0.1:4323. */
export async function probeRealDesktop(signal?: AbortSignal, timeoutMs = 650): Promise<RealDesktopHealth> {
  if (typeof fetch !== "function") return { running: false };
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = globalThis.setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${REAL_DESKTOP_BRIDGE_URL}/health`, {
      method: "GET",
      signal: ac.signal,
    });
    if (!res.ok) return { running: false };
    const data = (await res.json()) as { ok?: boolean; platform?: string; version?: string };
    const plat = data.platform === "mac" || data.platform === "windows" || data.platform === "linux" ? data.platform : undefined;
    return { running: data.ok !== false, platform: plat, version: data.version };
  } catch {
    return { running: false };
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Requests the running native Forma Desktop companion to reveal Trait & objects on the real OS desktop. */
export async function launchRealDesktopBridge(payload?: RealDesktopLaunchPayload): Promise<boolean> {
  if (typeof fetch !== "function") return false;
  try {
    const res = await fetch(`${REAL_DESKTOP_BRIDGE_URL}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    });
    return res.ok;
  } catch {
    return false;
  }
}
