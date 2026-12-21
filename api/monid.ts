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
const RUN_DEADLINE_MS = 38_000;
const KEY_COOKIE = "forma_monid_key";
const KEY_RE = /^[\x21-\x7e]{8,256}$/;
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TERMINAL = new Set(["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]);
interface CacheEntry { at: number; body: string }
type KeyOverride = { mode: "env" | "disabled" | "key"; key: string };
const state = { dayKey: Math.floor(Date.now() / 86_400_000), usedToday: 0, cache: new Map<string, CacheEntry>() };
function syncDay(): void {
  const day = Math.floor(Date.now() / 86_400_000);
  if (state.dayKey !== day) { state.dayKey = day; state.usedToday = 0; }
}
function envKey(): string { return (process.env.MONID_API_KEY ?? "").trim(); }
const isSecureCookie = (req: Request): boolean => {
  const url = new URL(req.url);
  if (url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https") return true;
  return url.hostname !== "localhost" && url.hostname !== "127.0.0.1" && url.hostname !== "[::1]";
};
function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}
function readKeyOverride(req: Request): KeyOverride {
  const raw = parseCookies(req)[KEY_COOKIE];
  if (!raw) return { mode: "env", key: "" };
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!isRecord(parsed)) return { mode: "env", key: "" };
    if (parsed.m === "disabled") return { mode: "disabled", key: "" };
    if (parsed.m === "key" && typeof parsed.k === "string" && KEY_RE.test(parsed.k.trim())) {
      return { mode: "key", key: parsed.k.trim() };
    }
  } catch { /* Malformed cookie falls back to env. */ }
  return { mode: "env", key: "" };
}
function encodeKeyCookie(override: KeyOverride | null, secure: boolean): string {
  const cleared = override === null || override.mode === "env";
  const payload = cleared ? null : override.mode === "disabled" ? { m: "disabled" } : { m: "key", k: override.key };
  const body = payload === null ? "" : Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${KEY_COOKIE}=${body}; Path=/api/monid; HttpOnly; SameSite=Lax; Max-Age=${payload === null ? 0 : 86_400}${secure ? "; Secure" : ""}`;
}
function resolveApiKey(override: KeyOverride): string {
  if (override.mode === "disabled") return "";
  return override.mode === "key" ? override.key : envKey();
}
function dailyLimit(): number {
  const raw = (process.env.MONID_DAILY_LIMIT ?? "").trim();
  const parsed = raw.length > 0 ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(parsed))) : DEFAULT_LIMIT;
}
function jsonResponse(status: number, payload: unknown, setCookies: readonly string[] = []): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  for (const c of setCookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(payload), { status, headers });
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
async function searchProxy(kind: "discover" | "inspect", path: string, body: string, override: KeyOverride): Promise<Response> {
  const key = resolveApiKey(override);
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const shared = override.mode === "env";
  const cacheKey = `${kind}:${body}`;
  const hit = shared ? cacheGet(cacheKey) : null;
  if (hit !== null) return jsonResponse(200, withFlag(hit, true));
  const result = await callUpstream("POST", path, key, body, 20_000);
  if (result === null) return errorResponse(502, "monid_upstream_error");
  if (result.status !== 200) return upstreamError(result.status, result.body);
  if (shared) cachePut(cacheKey, result.body);
  return jsonResponse(200, withFlag(result.body, false));
}
function sleep(ms: number): Promise<void> { return new Promise((resolve) => { setTimeout(() => resolve(), ms); }); }
async function runEndpoint(body: string, override: KeyOverride): Promise<Response> {
  const key = resolveApiKey(override);
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const shared = override.mode === "env";
  const cacheKey = `run:${body}`;
  const hit = shared ? cacheGet(cacheKey) : null;
  if (hit !== null) return jsonResponse(200, withFlag(hit, true));
  if (shared) {
    syncDay();
    const limit = dailyLimit();
    if (state.usedToday >= limit) return errorResponse(429, "monid_daily_limit", { remaining: 0 });
    state.usedToday += 1;
  }
  const refundQuota = (): void => { if (shared) state.usedToday = Math.max(0, state.usedToday - 1); };
  const deadline = Date.now() + RUN_DEADLINE_MS;
  const result = await callUpstream("POST", "/run", key, body, Math.min(30_000, Math.max(1000, deadline - Date.now())));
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
        const beforeSleep = deadline - Date.now();
        if (beforeSleep <= 1500) break;
        await sleep(Math.min(POLL_SLEEP_MS, beforeSleep - 1000));
        const remaining = deadline - Date.now();
        if (remaining <= 500) break;
        const next = await callUpstream("GET", `/runs/${runId}`, key, null, Math.min(20_000, remaining));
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
    if (shared) cachePut(cacheKey, text);
    return jsonResponse(200, withFlag(text, false));
  }
  if (finalStatus !== null && TERMINAL.has(finalStatus)) return errorResponse(502, "monid_run_failed", { status: finalStatus });
  return jsonResponse(status === 202 || finalStatus === "RUNNING" || finalStatus === "QUEUED" ? 202 : 200, withFlag(text, false));
}
async function passthroughRoute(method: "GET" | "POST", path: string, override: KeyOverride): Promise<Response> {
  const key = resolveApiKey(override);
  if (key.length === 0) return errorResponse(503, "monid_unconfigured");
  const result = await callUpstream(method, path, key, null, 20_000);
  if (result === null) return errorResponse(502, "monid_upstream_error");
  if (result.status < 200 || result.status >= 300) return upstreamError(result.status, result.body);
  const parsed = parseJson(result.body);
  return parsed === null ? errorResponse(502, "monid_upstream_format") : jsonResponse(result.status, parsed);
}
function statusResponse(override: KeyOverride, setCookies: readonly string[] = []): Response {
  syncDay(); pruneCache();
  const limit = dailyLimit();
  return jsonResponse(200, { ok: true, configured: resolveApiKey(override).length > 0, hasEnvKey: envKey().length > 0, usedToday: state.usedToday, dailyLimit: limit, remaining: Math.max(0, limit - state.usedToday), cacheEntries: state.cache.size }, setCookies);
}
async function configEndpoint(request: Request): Promise<Response> {
  let raw: string;
  try { raw = await request.text(); } catch { return errorResponse(400, "invalid_json"); }
  const parsed = raw.trim().length > 0 ? parseJson(raw) : null;
  if (!isRecord(parsed)) return errorResponse(400, "invalid_json");
  const secure = isSecureCookie(request);
  if ("apiKey" in parsed) {
    if (typeof parsed.apiKey !== "string") return errorResponse(400, "invalid_api_key");
    const key = parsed.apiKey.trim();
    if (!KEY_RE.test(key)) return errorResponse(400, "invalid_api_key");
    const next: KeyOverride = { mode: "key", key };
    return statusResponse(next, [encodeKeyCookie(next, secure)]);
  }
  if (parsed.enabled === false) {
    const next: KeyOverride = { mode: "disabled", key: "" };
    return statusResponse(next, [encodeKeyCookie(next, secure)]);
  }
  if (parsed.enabled === true || parsed.useEnv === true) {
    const next: KeyOverride = { mode: "env", key: "" };
    return statusResponse(next, [encodeKeyCookie(null, secure)]);
  }
  return statusResponse(readKeyOverride(request));
}
function clearConfig(request: Request): Response {
  const next: KeyOverride = { mode: "disabled", key: "" };
  return statusResponse(next, [encodeKeyCookie(next, isSecureCookie(request))]);
}
export async function GET(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name === "invalid-run-id") return errorResponse(400, "invalid_run_id");
  const override = readKeyOverride(request);
  if (route.name === "status") return statusResponse(override);
  if (route.name === "run-get") return passthroughRoute("GET", `/runs/${route.id}`, override);
  return errorResponse(405, "method_not_allowed");
}
export async function POST(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name === "invalid-run-id") return errorResponse(400, "invalid_run_id");
  const override = readKeyOverride(request);
  if (route.name === "run-stop") return passthroughRoute("POST", `/runs/${route.id}/stop`, override);
  if (route.name === "run-get" || route.name === "status") return errorResponse(405, "method_not_allowed");
  if (route.name === "config") return configEndpoint(request);
  let body: string;
  try { body = await request.text(); } catch { return errorResponse(400, "invalid_json"); }
  if (body.trim().length === 0) return errorResponse(400, "invalid_json");
  if (route.name === "discover") return searchProxy("discover", "/discover", body, override);
  if (route.name === "inspect") return searchProxy("inspect", "/inspect", body, override);
  return runEndpoint(body, override);
}
export async function DELETE(request: Request): Promise<Response> {
  const route = parseRoute(request);
  if (route === null) return errorResponse(404, "not_found");
  if (route.name !== "config") return errorResponse(405, "method_not_allowed");
  return clearConfig(request);
}
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, DELETE, OPTIONS", "Cache-Control": "no-store" } }); }
