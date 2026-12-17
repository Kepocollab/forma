/**
 * Stateless Monid proxy for static deployments (Vercel Node.js runtime).
 * Mirrors engine-rs/src/monid.rs: same quotas, TTL cache and polling contract.
 * The upstream key stays in process env and is never echoed.
 */
const MONID_BASE = "https://api.monid.ai/v1";
const CACHE_TTL_MS = 1_800_000;
const MAX_CACHE = 64;
const DEFAULT_LIMIT = 150;
const MAX_LIMIT = 200;
const POLL_ATTEMPTS = 10;
const POLL_SLEEP_MS = 2200;
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TERMINAL = new Set(["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]);
interface CacheEntry { at: number; body: string }
type KeyOverride = { mode: "env" | "disabled" | "key"; key: string };
const state = { dayKey: Math.floor(Date.now() / 86_400_000), usedToday: 0, cache: new Map<string, CacheEntry>() };
const keyOverride: KeyOverride = { mode: "env", key: "" };
function syncDay(): void {
  const day = Math.floor(Date.now() / 86_400_000);
  if (state.dayKey !== day) { state.dayKey = day; state.usedToday = 0; }
}
function envKey(): string { return (process.env.MONID_API_KEY ?? "").trim(); }
function apiKey(): string {
  if (keyOverride.mode === "disabled") return "";
  return keyOverride.mode === "key" ? keyOverride.key : envKey();
}
function dailyLimit(): number {
  const raw = (process.env.MONID_DAILY_LIMIT ?? "").trim();
  const parsed = raw.length > 0 ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(parsed))) : DEFAULT_LIMIT;
}
function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
function errorResponse(status: number, code: string, extra?: Record<string, unknown>): Response { return jsonResponse(status, { ok: false, error: code, ...(extra ?? {}) }); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function parseJson(raw: string): unknown {
  try { return JSON.parse(raw) as unknown; } catch { return null; }
}
function withFlag(body: string, cached: boolean): unknown {
  const parsed = parseJson(body);
  if (isRecord(parsed)) return { ...parsed, cached };
  return parsed !== null ? { ok: true, data: parsed, cached } : { ok: false, error: "monid_upstream_format", cached };
}
function cacheGet(key: string): string | null {
  const entry = state.cache.get(key);
  if (entry === undefined) return null;
  if (Date.now() - entry.at >= CACHE_TTL_MS) { state.cache.delete(key); return null; }
  return entry.body;
}
function pruneCache(): void { const now = Date.now(); for (const [key, entry] of state.cache) if (now - entry.at >= CACHE_TTL_MS) state.cache.delete(key); }
function cachePut(key: string, body: string): void {
  pruneCache();
  if (!state.cache.has(key) && state.cache.size >= MAX_CACHE) {
    const oldest = state.cache.keys().next().value;
    if (oldest !== undefined) state.cache.delete(oldest);
  }
  state.cache.set(key, { at: Date.now(), body });
}
interface UpstreamResult { status: number; body: string }
async function callUpstream(method: "GET" | "POST", path: string, key: string, body: string | null, maxMs: number): Promise<UpstreamResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), maxMs);
  try {
    const response = await fetch(`${MONID_BASE}${path}`, {
      method, redirect: "error", signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(body !== null ? { "Content-Type": "application/json" } : {}) },
      ...(body !== null ? { body } : {}),
    });
    const text = await response.text();
    return { status: response.status, body: text.split(key).join("[redacted]") };
  } catch { return null; } finally { clearTimeout(timer); }
}
function upstreamError(status: number, body: string): Response {
  const code = status >= 100 && status < 600 ? status : 502;
  const trimmed = body.trim();
  const parsed = trimmed.length > 0 ? parseJson(trimmed) : null;
  if (parsed !== null) return jsonResponse(code, { ok: false, error: "monid_upstream_error", upstreamStatus: code, upstream: parsed });
  return errorResponse(code, "monid_upstream_error", { upstreamStatus: code, ...(trimmed.length > 0 ? { detail: trimmed.slice(0, 400) } : {}) });
}
type Route = { name: "status" | "discover" | "inspect" | "run" | "config" } | { name: "run-get" | "run-stop"; id: string } | { name: "invalid-run-id" };
function routePath(request: Request): string {
  const url = new URL(request.url);
  let pathname = url.pathname;
  if (pathname === "/api/monid" || pathname === "/api/monid/") {
    const forwarded = request.headers.get("x-forwarded-uri") ?? request.headers.get("x-original-url") ?? request.headers.get("x-invoke-path") ?? "";
    const param = url.searchParams.get("path") ?? url.searchParams.get("path*") ?? "";
    if (forwarded.startsWith("/api/monid/")) pathname = forwarded.split("?")[0] ?? pathname;
    else if (param.length > 0) pathname = `/api/monid/${param.replace(/^\/+/, "")}`;
  }
  return pathname.startsWith("/api/monid/") ? pathname.slice("/api/monid/".length).replace(/\/+$/, "") : "";
}
function parseRoute(request: Request): Route | null {
  const rest = routePath(request);
  if (rest === "status" || rest === "discover" || rest === "inspect" || rest === "run" || rest === "config") return { name: rest };
  if (!rest.startsWith("runs/")) return null;
  const tail = rest.slice("runs/".length);
  if (tail.endsWith("/stop")) {
    const id = tail.slice(0, -"/stop".length);
    return RUN_ID_RE.test(id) ? { name: "run-stop", id } : { name: "invalid-run-id" };
  }
  return RUN_ID_RE.test(tail) ? { name: "run-get", id: tail } : { name: "invalid-run-id" };
}
function readStringField(body: string, key: string): string | null {
  const parsed = parseJson(body);
  if (!isRecord(parsed)) return null;
  const value = parsed[key];
  return typeof value === "string" ? value : null;
}
async function searchProxy(kind: "discover" | "inspect", path: string, body: string): Promise<Response> {
  const key = apiKey();
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const cacheKey = `${kind}:${body}`;
  const hit = cacheGet(cacheKey);
  if (hit !== null) return jsonResponse(200, withFlag(hit, true));
  const result = await callUpstream("POST", path, key, body, 20_000);
  if (result === null) return errorResponse(502, "monid_upstream_error");
  if (result.status !== 200) return upstreamError(result.status, result.body);
  cachePut(cacheKey, result.body);
  return jsonResponse(200, withFlag(result.body, false));
}
function sleep(ms: number): Promise<void> { return new Promise((resolve) => { setTimeout(() => resolve(), ms); }); }
async function runEndpoint(body: string): Promise<Response> {
  const key = apiKey();
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const cacheKey = `run:${body}`;
  const hit = cacheGet(cacheKey);
  if (hit !== null) return jsonResponse(200, withFlag(hit, true));
  syncDay();
  const limit = dailyLimit();
  if (state.usedToday >= limit) return errorResponse(429, "monid_daily_limit", { remaining: 0 });
  state.usedToday += 1;
  const refundQuota = (): void => { state.usedToday = Math.max(0, state.usedToday - 1); };
  const result = await callUpstream("POST", "/run", key, body, 30_000);
  if (result === null) { refundQuota(); return errorResponse(502, "monid_upstream_error"); }
  if (result.status < 200 || result.status >= 300) {
    if (result.status === 401 || result.status === 403) refundQuota();
    return upstreamError(result.status, result.body);
  }
  const status = result.status;
  let text = result.body;
  if (status === 202) {
    const runId = readStringField(text, "runId");
    if (runId !== null && RUN_ID_RE.test(runId)) {
      for (let poll = 0; poll < POLL_ATTEMPTS; poll += 1) {
        await sleep(POLL_SLEEP_MS);
        const next = await callUpstream("GET", `/runs/${runId}`, key, null, 20_000);
        if (next === null) continue;
        if (next.status >= 400 && next.status < 500) {
          if (next.status === 401 || next.status === 403) refundQuota();
          return upstreamError(next.status, next.body);
        }
        if (next.status !== 200) continue;
        text = next.body;
        const step = readStringField(text, "status");
        if (step !== null && TERMINAL.has(step)) break;
      }
    }
  }
  const finalStatus = readStringField(text, "status");
  if (finalStatus === "COMPLETED" || (status !== 202 && finalStatus === null)) {
    cachePut(cacheKey, text);
    return jsonResponse(200, withFlag(text, false));
  }
  if (finalStatus !== null && TERMINAL.has(finalStatus)) return errorResponse(502, "monid_run_failed", { status: finalStatus });
  return jsonResponse(status === 202 || finalStatus === "RUNNING" || finalStatus === "QUEUED" ? 202 : 200, withFlag(text, false));
}
async function passthroughRoute(method: "GET" | "POST", path: string): Promise<Response> {
  const key = apiKey();
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const result = await callUpstream(method, path, key, null, 20_000);
  if (result === null) return errorResponse(502, "monid_upstream_error");
  if (result.status < 200 || result.status >= 300) return upstreamError(result.status, result.body);
  const parsed = parseJson(result.body);
  return parsed === null ? errorResponse(502, "monid_upstream_format") : jsonResponse(result.status, parsed);
}
function statusResponse(): Response {
  syncDay(); pruneCache();
  const limit = dailyLimit();
  return jsonResponse(200, { ok: true, configured: apiKey().length > 0, hasEnvKey: envKey().length > 0, usedToday: state.usedToday, dailyLimit: limit, remaining: Math.max(0, limit - state.usedToday), cacheEntries: state.cache.size });
}
async function configEndpoint(request: Request): Promise<Response> {
  let raw: string;
  try { raw = await request.text(); } catch { return errorResponse(400, "invalid_json"); }
  const parsed = raw.trim().length > 0 ? parseJson(raw) : null;
  if (!isRecord(parsed)) return errorResponse(400, "invalid_json");
  if ("apiKey" in parsed) {
    if (typeof parsed.apiKey !== "string") return errorResponse(400, "invalid_api_key");
    const key = parsed.apiKey.trim();
    if (!/^[\x21-\x7e]{8,256}$/.test(key)) return errorResponse(400, "invalid_api_key");
    keyOverride.mode = "key"; keyOverride.key = key;
  } else if (parsed.enabled === false) { keyOverride.mode = "disabled"; keyOverride.key = ""; }
  else if (parsed.enabled === true || parsed.useEnv === true) { keyOverride.mode = "env"; keyOverride.key = ""; }
  return statusResponse();
}
function clearConfig(): Response { keyOverride.mode = "disabled"; keyOverride.key = ""; return statusResponse(); }
export async function GET(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name === "invalid-run-id") return errorResponse(400, "invalid_run_id");
  if (route.name === "status") return statusResponse();
  if (route.name === "run-get") return passthroughRoute("GET", `/runs/${route.id}`);
  return errorResponse(405, "method_not_allowed");
}
export async function POST(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name === "invalid-run-id") return errorResponse(400, "invalid_run_id");
  if (route.name === "run-stop") return passthroughRoute("POST", `/runs/${route.id}/stop`);
  if (route.name === "run-get" || route.name === "status") return errorResponse(405, "method_not_allowed");
  if (route.name === "config") return configEndpoint(request);
  let body: string;
  try { body = await request.text(); } catch { return errorResponse(400, "invalid_json"); }
  if (body.trim().length === 0) return errorResponse(400, "invalid_json");
  if (route.name === "discover") return searchProxy("discover", "/discover", body);
  if (route.name === "inspect") return searchProxy("inspect", "/inspect", body);
  return runEndpoint(body);
}
export async function DELETE(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name !== "config") return errorResponse(405, "method_not_allowed");
  return clearConfig();
}
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, DELETE, OPTIONS", "Cache-Control": "no-store" } }); }
