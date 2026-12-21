/**
 * Lightweight live-session key & status client (zero OpenUI/Zod/parser imports).
 * Keeps Home initial paint free of streaming/parser chunks while sharing a single
 * RAM-only session key and attachment handoff with `liveClient.ts`.
 */
import {
  DEFAULT_LIVE_STATUS, LiveStreamError, browserLiveStatus, parseErrorPayload, toLiveStatus,
  type LiveStatusInfo,
} from "./liveShared";
import {
  disableServerWorkspacesForSession, fetchWithTimeout, isServerWorkspacesDisabledForSession,
  localInstallation, markBackendProbe, statusProbeTimeoutMs,
} from "./transport";
import type { LiveAttachmentPart, LiveKeyConfig } from "./types";

export { DEFAULT_LIVE_STATUS, LiveStreamError };
export type { LiveKeyConfig, LiveStatusInfo };

const CONFIG_TIMEOUT_MS = 2500;
let browserSessionKey: LiveKeyConfig | null = null;
let nextLiveAttachments: LiveAttachmentPart[] | null = null;

export function hasSessionLiveKey(): boolean { return browserSessionKey !== null; }
export function getSessionLiveKey(): LiveKeyConfig | null { return browserSessionKey; }

/** One-shot handoff: attaches files/images to the very next live stream request. */
export function setNextLiveAttachments(parts: readonly LiveAttachmentPart[] | null): void {
  nextLiveAttachments = parts && parts.length > 0 ? parts.map((part) => ({ ...part })) : null;
}

export function consumeNextLiveAttachments(): LiveAttachmentPart[] | undefined {
  const parts = nextLiveAttachments ?? undefined;
  nextLiveAttachments = null;
  return parts;
}

export function isStaticDeployStatus(status: number): boolean {
  return status === 404 || status === 405 || status === 501;
}

export function parseJsonSafe(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

/** The Rust workspaces backend is available only when the deploy is NOT the stateless Vercel proxy. */
export function markRustBackendAvailable(): void {
  if (!isServerWorkspacesDisabledForSession()) markBackendProbe(true);
}

function configSignal(): AbortSignal { return new AbortController().signal; }

/** Only loopback Rust installations have a configuration API. Hosted keys stay in the tab until a live request. */
export async function configureLiveKey(config: LiveKeyConfig): Promise<LiveStatusInfo> {
  const apiKey = config.apiKey.trim();
  if (apiKey.length === 0) throw new Error("An API key is required.");
  const safeConfig: LiveKeyConfig = {
    apiKey,
    provider: config.provider,
    ...(config.baseUrl?.trim() ? { baseUrl: config.baseUrl.trim() } : {}),
    ...(config.model?.trim() ? { model: config.model.trim() } : {}),
  };
  if (!localInstallation()) { browserSessionKey = safeConfig; return browserLiveStatus(safeConfig, "browser"); }
  try {
    const init: RequestInit = {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(safeConfig),
    };
    const response = await fetchWithTimeout("/api/live/config", init, configSignal(), CONFIG_TIMEOUT_MS);
    const raw = await response.text().catch(() => "");
    const parsed = toLiveStatus(parseJsonSafe(raw));
    if (response.ok && parsed) {
      browserSessionKey = null;
      if (parsed.statelessProxy === true) disableServerWorkspacesForSession();
      else markRustBackendAvailable();
      return { ...parsed, source: "session" };
    }
    const error = parseErrorPayload(raw);
    if (error && !isStaticDeployStatus(response.status)) {
      if (parsed?.statelessProxy === true) disableServerWorkspacesForSession();
      else markRustBackendAvailable();
      throw new LiveStreamError({ ...error, status: response.status });
    }
  } catch (error) {
    if (error instanceof LiveStreamError) throw error;
  }
  browserSessionKey = safeConfig;
  markBackendProbe(false);
  return browserLiveStatus(safeConfig, "browser");
}

export async function clearLiveKey(): Promise<LiveStatusInfo> {
  browserSessionKey = null;
  if (!localInstallation()) return fetchLiveStatus();
  try {
    const response = await fetchWithTimeout(
      "/api/live/config",
      { method: "DELETE", redirect: "error", headers: { Accept: "application/json" } },
      configSignal(),
      CONFIG_TIMEOUT_MS,
    );
    if (response.ok) {
      const parsed = toLiveStatus(await response.json().catch(() => null));
      if (parsed) return parsed;
    }
  } catch { /* Static deploy: no server to clear, the RAM key is already gone. */ }
  return fetchLiveStatus();
}

async function probeLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  if (signal?.aborted) return DEFAULT_LIVE_STATUS;
  try {
    const response = await fetchWithTimeout(
      "/api/live/status",
      { method: "GET", redirect: "error", cache: "no-store" },
      signal ?? new AbortController().signal,
      statusProbeTimeoutMs(),
    );
    if (!response.ok) {
      if (isStaticDeployStatus(response.status)) disableServerWorkspacesForSession();
      else markBackendProbe(false);
      return DEFAULT_LIVE_STATUS;
    }
    const rawParsed = toLiveStatus(await response.json());
    const parsed: LiveStatusInfo = rawParsed ?? DEFAULT_LIVE_STATUS;
    if (parsed.statelessProxy === true) disableServerWorkspacesForSession();
    else if (rawParsed !== null) markRustBackendAvailable();
    else markBackendProbe(false);
    return parsed;
  } catch {
    markBackendProbe(false);
    return DEFAULT_LIVE_STATUS;
  }
}

export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  const status = await probeLiveStatus(signal);
  if (browserSessionKey === null) return status;
  const browser: LiveStatusInfo = browserLiveStatus(browserSessionKey, "browser");
  if (status.statelessProxy) browser.statelessProxy = true;
  return browser;
}
