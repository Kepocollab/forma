/**
 * Browser-side Monid client. Every call goes through Forma's `/api/monid/*`
 * proxy; no upstream host or credential ever reaches the page.
 */
export interface MonidStatus { ok: boolean; configured: boolean; hasEnvKey?: boolean; usedToday: number; dailyLimit: number; remaining: number; cacheEntries: number }
export interface MonidEndpointSummary { name?: string; method?: string; path?: string; url?: string; description?: string; [key: string]: unknown }
export interface MonidDiscoverResult { ok: boolean; cached?: boolean; endpoints?: MonidEndpointSummary[]; results?: MonidEndpointSummary[]; [key: string]: unknown }
export interface MonidInspectRequest { endpoint: string; [key: string]: unknown }
export interface MonidInspectResult { ok: boolean; cached?: boolean; [key: string]: unknown }
export interface MonidRunRequest { provider?: string; endpoint: string; input?: Record<string, unknown>; args?: Record<string, unknown>; body?: unknown; [key: string]: unknown }
export interface MonidRunResponse { ok?: boolean; cached?: boolean; runId?: string; status?: string; error?: string; remaining?: number; [key: string]: unknown }

export class MonidClientError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.name = "MonidClientError";
    this.code = code;
    this.status = status;
  }
}

export const DEFAULT_MONID_STATUS: MonidStatus = { ok: false, configured: false, hasEnvKey: false, usedToday: 0, dailyLimit: 150, remaining: 0, cacheEntries: 0 };
const STATUS_TTL_MS = 60_000;
const STATUS_EVENT = "forma:monid-status-changed";
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
let statusCache: { at: number; value: MonidStatus } | null = null;
let statusInFlight: Promise<MonidStatus> | null = null;
let statusGen = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function requestJson<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    ...init,
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(signal !== undefined ? { signal } : {}),
  });
  const raw = await response.text();
  let parsed: unknown = null;
  try { parsed = raw.length > 0 ? JSON.parse(raw) : null; } catch { parsed = null; }
  if (!response.ok) {
    const code = isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : `http_${response.status}`;
    throw new MonidClientError(code, response.status);
  }
  if (!isRecord(parsed)) throw new MonidClientError("invalid_response", response.status);
  return parsed as unknown as T;
}

function toStatus(value: unknown): MonidStatus | null {
  if (!isRecord(value)) return null;
  const num = (key: string, fallback: number): number => {
    const raw = value[key];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  };
  return {
    ok: value.ok === true,
    configured: value.configured === true,
    hasEnvKey: value.hasEnvKey === true,
    usedToday: num("usedToday", 0),
    dailyLimit: num("dailyLimit", 150),
    remaining: num("remaining", 0),
    cacheEntries: num("cacheEntries", 0),
  };
}

export function invalidateMonidStatusCache(): void {
  statusGen += 1;
  statusCache = null;
  statusInFlight = null;
}

function announce(status: MonidStatus): MonidStatus {
  statusGen += 1;
  statusCache = { at: Date.now(), value: status };
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));
  return status;
}

export async function fetchMonidStatus(signal?: AbortSignal, force = false): Promise<MonidStatus> {
  if (!force && statusCache !== null && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.value;
  if (!force && signal === undefined && statusInFlight !== null) return statusInFlight;
  const gen = statusGen;
  const load = (async (): Promise<MonidStatus> => {
    try {
      const parsed = toStatus(await requestJson<unknown>("/api/monid/status", { method: "GET" }, signal));
      if (parsed === null) return DEFAULT_MONID_STATUS;
      if (gen === statusGen) statusCache = { at: Date.now(), value: parsed };
      return parsed;
    } catch {
      return DEFAULT_MONID_STATUS;
    }
  })();
  if (signal !== undefined) return load;
  statusInFlight = load;
  try { return await load; } finally { if (statusInFlight === load) statusInFlight = null; }
}

/** Stores a runtime key in the proxy's RAM only; the status payload never echoes it. */
export async function configureMonidKey(apiKey: string): Promise<MonidStatus> {
  const parsed = toStatus(await requestJson<unknown>("/api/monid/config", { method: "POST", body: JSON.stringify({ apiKey: apiKey.trim() }) }));
  statusInFlight = null;
  return announce(parsed ?? DEFAULT_MONID_STATUS);
}

/** Re-enables the configured `.env` key (true) or disables Monid (false) for this session. */
export async function setMonidEnabled(enabled: boolean): Promise<MonidStatus> {
  const parsed = toStatus(await requestJson<unknown>("/api/monid/config", { method: "POST", body: JSON.stringify({ enabled }) }));
  statusInFlight = null;
  return announce(parsed ?? DEFAULT_MONID_STATUS);
}

export async function discoverMonidEndpoints(query: string, signal?: AbortSignal): Promise<MonidDiscoverResult> {
  return requestJson<MonidDiscoverResult>("/api/monid/discover", { method: "POST", body: JSON.stringify({ query: query.trim() }) }, signal);
}

export async function inspectMonidEndpoint(request: MonidInspectRequest | string, signal?: AbortSignal): Promise<MonidInspectResult> {
  const payload = typeof request === "string" ? { endpoint: request } : request;
  return requestJson<MonidInspectResult>("/api/monid/inspect", { method: "POST", body: JSON.stringify(payload) }, signal);
}

export async function runMonidEndpoint(req: MonidRunRequest, signal?: AbortSignal): Promise<MonidRunResponse> {
  return requestJson<MonidRunResponse>("/api/monid/run", { method: "POST", body: JSON.stringify(req) }, signal);
}

export async function getMonidRun(runId: string, signal?: AbortSignal): Promise<MonidRunResponse> {
  if (!RUN_ID_RE.test(runId)) throw new MonidClientError("invalid_run_id", 400);
  return requestJson<MonidRunResponse>(`/api/monid/runs/${runId}`, { method: "GET" }, signal);
}

export async function stopMonidRun(runId: string): Promise<boolean> {
  if (!RUN_ID_RE.test(runId)) return false;
  try {
    const response = await fetch(`/api/monid/runs/${runId}/stop`, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return false;
    const raw = await response.text();
    try {
      const parsed: unknown = raw.length > 0 ? JSON.parse(raw) : null;
      return !(isRecord(parsed) && parsed.ok === false);
    } catch {
      return true;
    }
  } catch {
    return false;
  }
}
