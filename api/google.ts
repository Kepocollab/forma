/**
 * Stateless read-only Google OAuth 2.0 (PKCE S256) + Gmail/Drive/Calendar proxy for Vercel.
 * Per-visitor pending OAuth state & session live strictly in HttpOnly SameSite=Lax cookies
 * (zero global session state, zero cross-user leakage, tokens never returned in JSON).
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

type Service = "gmail" | "drive" | "calendar";
interface PendingOAuth { s: string; v: string; r: string; sv: Service[]; t: number }
interface GoogleSession { at: string; rt: string; exp: number; em: string; nm: string; pic: string; sc: Service[] }

const SESS_COOKIE = "forma_g_sess", PENDING_COOKIE = "forma_g_pending", PENDING_TTL_SEC = 900;
const ALL_SERVICES: readonly Service[] = ["gmail", "drive", "calendar"];
const SCOPE_MAP: Record<Service, string> = {
  gmail: "https://www.googleapis.com/auth/gmail.readonly",
  drive: "https://www.googleapis.com/auth/drive.metadata.readonly",
  calendar: "https://www.googleapis.com/auth/calendar.readonly",
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const nowSec = (): number => Math.floor(Date.now() / 1000);
const clientId = (): string => (process.env.FORMA_GOOGLE_CLIENT_ID ?? "").trim();
const clientSecret = (): string => (process.env.FORMA_GOOGLE_CLIENT_SECRET ?? "").trim();
const isHttps = (req: Request): boolean => new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}
function decodeCookie<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try { return JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as T; } catch { return null; }
}
function encodeCookie(name: string, val: unknown, secure: boolean, maxAge = 604_800): string {
  const body = val === null ? "" : Buffer.from(JSON.stringify(val), "utf8").toString("base64url");
  return `${name}=${body}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=${val === null ? 0 : maxAge}${secure ? "; Secure" : ""}`;
}
function normalizeServices(raw: unknown): Service[] {
  const list = arr(raw).filter((x): x is Service => x === "gmail" || x === "drive" || x === "calendar");
  const uniq = ALL_SERVICES.filter((s) => list.includes(s));
  return uniq.length > 0 ? [...uniq] : [...ALL_SERVICES];
}
function parseGrantedScopes(scopeStr: string, fallback: Service[]): Service[] {
  const out: Service[] = [];
  if (scopeStr.includes("gmail.readonly")) out.push("gmail");
  if (scopeStr.includes("drive.metadata.readonly") || scopeStr.includes("drive.readonly")) out.push("drive");
  if (scopeStr.includes("calendar.readonly")) out.push("calendar");
  return out.length > 0 ? out : fallback;
}
function readSession(req: Request): GoogleSession | null {
  const raw = decodeCookie<Record<string, unknown>>(parseCookies(req)[SESS_COOKIE]);
  if (!isRecord(raw)) return null;
  const at = str(raw.at).trim();
  if (!at) return null;
  return { at, rt: str(raw.rt).trim(), exp: num(raw.exp), em: str(raw.em).trim(), nm: str(raw.nm).trim(), pic: str(raw.pic).trim(), sc: normalizeServices(raw.sc) };
}
function readPending(req: Request): PendingOAuth | null {
  const raw = decodeCookie<Record<string, unknown>>(parseCookies(req)[PENDING_COOKIE]);
  if (!isRecord(raw)) return null;
  const s = str(raw.s), v = str(raw.v), r = str(raw.r), t = num(raw.t);
  return s && v && r && t > 0 ? { s, v, r, sv: normalizeServices(raw.sv), t } : null;
}
function jsonResponse(status: number, payload: unknown, setCookies: readonly string[] = []): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  for (const c of setCookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(payload), { status, headers });
}
const errorResponse = (status: number, code: string, cookies: readonly string[] = []): Response => jsonResponse(status, { ok: false, error: code }, cookies);
function htmlResponse(html: string, setCookies: readonly string[] = []): Response {
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  for (const c of setCookies) headers.append("Set-Cookie", c);
  return new Response(html, { status: 200, headers });
}
function callbackHtml(ok: boolean, err?: string): string {
  const escHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const escJs = (s: string): string => JSON.stringify(s).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/\//g, "\\/");
  const msg = ok ? "Google account connected. You can close this window." : `Google sign-in failed (${escHtml(err ?? "oauth_failed")}). You can close this window.`;
  const payload = ok ? '{type:"forma:google-auth",ok:true}' : `{type:"forma:google-auth",ok:false,error:${escJs(err ?? "oauth_failed")}}`;
  return `<!doctype html><meta charset="utf-8"><title>TRAIT · Google</title><body style="font-family:system-ui,sans-serif;padding:24px;color:#111"><p>${msg}</p><script>if(window.opener){window.opener.postMessage(${payload},"*");}window.close();</script></body>`;
}
function validateOrigin(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || u.pathname !== "/" || u.search || u.hash) return null;
    if (u.protocol === "https:") return u.origin;
    if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
    return null;
  } catch { return null; }
}
function constEq(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8"), bb = Buffer.from(b, "utf8");
  return ab.length > 0 && ab.length === bb.length && timingSafeEqual(ab, bb);
}
function routePath(request: Request): string {
  const url = new URL(request.url);
  let pathname = url.pathname;
  if (pathname === "/api/google" || pathname === "/api/google/") {
    const fwd = request.headers.get("x-forwarded-uri") ?? request.headers.get("x-original-url") ?? request.headers.get("x-invoke-path") ?? "";
    const param = url.searchParams.get("path") ?? url.searchParams.get("path*") ?? "";
    if (fwd.startsWith("/api/google/")) pathname = fwd.split("?")[0] ?? pathname;
    else if (param.length > 0) pathname = `/api/google/${param.replace(/^\/+/, "")}`;
  }
  return pathname.startsWith("/api/google/") ? pathname.slice("/api/google/".length).replace(/\/+$/, "") : "";
}
function statusPayload(sess: GoogleSession | null): Record<string, unknown> {
  return {
    ok: true, readOnly: true, configured: clientId().length > 0, connected: sess !== null,
    email: sess?.em ?? "", name: sess?.nm ?? "", picture: sess?.pic ?? "", scopes: sess?.sc ?? [],
  };
}
async function googleGet(url: string, token: string): Promise<{ status: number; data: unknown } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "GET", redirect: "error", signal: ac.signal,
      headers: { Accept: "application/json", "User-Agent": "forma-studio", Authorization: `Bearer ${token}` },
    });
    const raw = await res.text();
    const safe = token ? raw.split(token).join("[redacted]") : raw;
    let data: unknown = null;
    try { data = safe ? (JSON.parse(safe) as unknown) : null; } catch { data = null; }
    return { status: res.status, data };
  } catch { return null; } finally { clearTimeout(timer); }
}
async function postForm(url: string, params: Record<string, string>): Promise<{ status: number; data: Record<string, unknown> | null } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "POST", redirect: "error", signal: ac.signal,
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "forma-studio" },
      body: new URLSearchParams(params).toString(),
    });
    const raw: unknown = await res.json().catch(() => null);
    return { status: res.status, data: isRecord(raw) ? raw : null };
  } catch { return null; } finally { clearTimeout(timer); }
}
async function ensureSession(req: Request, secure: boolean): Promise<{ sess: GoogleSession; cookies: string[] } | Response> {
  const sess = readSession(req);
  if (!sess) return errorResponse(401, "google_not_connected");
  if (nowSec() + 60 < sess.exp) return { sess, cookies: [] };
  const cid = clientId();
  if (!sess.rt || !cid) return nowSec() < sess.exp ? { sess, cookies: [] } : errorResponse(401, "google_token_expired");
  const params: Record<string, string> = { client_id: cid, refresh_token: sess.rt, grant_type: "refresh_token" };
  if (clientSecret()) params.client_secret = clientSecret();
  const res = await postForm("https://oauth2.googleapis.com/token", params);
  const nextTok = str(res?.data?.access_token).trim();
  if (!res || res.status !== 200 || !nextTok) return errorResponse(401, "google_token_expired");
  const next: GoogleSession = {
    ...sess, at: nextTok, exp: nowSec() + Math.max(60, num(res.data?.expires_in) || 3600),
    rt: str(res.data?.refresh_token).trim() || sess.rt,
  };
  return { sess: next, cookies: [encodeCookie(SESS_COOKIE, next, secure)] };
}
const mapUpstream = (status: number, cookies: readonly string[]): Response =>
  status === 401 ? errorResponse(401, "google_auth_expired", cookies) : status === 403 ? errorResponse(403, "google_scope_denied", cookies) : status === 429 ? errorResponse(429, "google_rate_limited", cookies) : errorResponse(502, "google_upstream_error", cookies);

async function handleAuthStart(req: Request, secure: boolean): Promise<Response> {
  const cid = clientId();
  if (!cid) return jsonResponse(200, { ok: true, readOnly: true, configured: false, error: "missing_client_id" });
  let body: Record<string, unknown> = {};
  try { const raw: unknown = await req.json(); if (isRecord(raw)) body = raw; } catch { body = {}; }
  const services = normalizeServices(body.services);
  const origin = validateOrigin(str(body.origin)) ?? new URL(req.url).origin;
  const redirectUri = `${origin}/api/google/auth/callback`;
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(36).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const scope = ["openid", "email", "profile", ...services.map((s) => SCOPE_MAP[s])].join(" ");
  const qs = new URLSearchParams({
    client_id: cid, redirect_uri: redirectUri, response_type: "code", scope, state,
    code_challenge: challenge, code_challenge_method: "S256", access_type: "offline", prompt: "select_account consent",
  });
  const pending: PendingOAuth = { s: state, v: verifier, r: redirectUri, sv: services, t: nowSec() };
  return jsonResponse(200, { ok: true, readOnly: true, configured: true, authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}` }, [encodeCookie(PENDING_COOKIE, pending, secure, PENDING_TTL_SEC)]);
}
async function handleAuthCallback(req: Request, secure: boolean): Promise<Response> {
  const url = new URL(req.url), clearPending = encodeCookie(PENDING_COOKIE, null, secure);
  const errParam = (url.searchParams.get("error") ?? "").trim();
  if (errParam) return htmlResponse(callbackHtml(false, errParam), [clearPending]);
  const code = (url.searchParams.get("code") ?? "").trim(), state = (url.searchParams.get("state") ?? "").trim();
  if (!code || !state) return htmlResponse(callbackHtml(false, "missing_code_or_state"), [clearPending]);
  const pending = readPending(req);
  if (!pending || !constEq(pending.s, state) || nowSec() - pending.t > PENDING_TTL_SEC) return htmlResponse(callbackHtml(false, "invalid_state"), [clearPending]);
  const cid = clientId();
  if (!cid) return htmlResponse(callbackHtml(false, "missing_client_id"), [clearPending]);
  const params: Record<string, string> = { client_id: cid, code, code_verifier: pending.v, grant_type: "authorization_code", redirect_uri: pending.r };
  if (clientSecret()) params.client_secret = clientSecret();
  const tokRes = await postForm("https://oauth2.googleapis.com/token", params);
  const at = str(tokRes?.data?.access_token).trim();
  if (!tokRes || tokRes.status !== 200 || !at) return htmlResponse(callbackHtml(false, "token_exchange_failed"), [clearPending]);
  const infoRes = await googleGet("https://www.googleapis.com/oauth2/v2/userinfo", at);
  if (!infoRes || infoRes.status !== 200 || !isRecord(infoRes.data)) return htmlResponse(callbackHtml(false, "userinfo_failed"), [clearPending]);
  const sess: GoogleSession = {
    at, rt: str(tokRes.data?.refresh_token).trim(), exp: nowSec() + Math.max(60, num(tokRes.data?.expires_in) || 3600),
    em: str(infoRes.data.email).trim().slice(0, 160), nm: str(infoRes.data.name).trim().slice(0, 120),
    pic: str(infoRes.data.picture).trim().slice(0, 320), sc: parseGrantedScopes(str(tokRes.data?.scope), pending.sv),
  };
  return htmlResponse(callbackHtml(true), [encodeCookie(SESS_COOKIE, sess, secure), clearPending]);
}
async function handleGmail(req: Request, secure: boolean): Promise<Response> {
  const ready = await ensureSession(req, secure);
  if (ready instanceof Response) return ready;
  const { sess, cookies } = ready, q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const listRes = await googleGet(listUrl, sess.at);
  if (!listRes) return errorResponse(502, "google_upstream_error", cookies);
  if (listRes.status !== 200) return mapUpstream(listRes.status, cookies);
  const ids = (isRecord(listRes.data) ? arr(listRes.data.messages) : []).filter(isRecord).map((m) => str(m.id)).filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 8);
  const details = await Promise.all(ids.map((id) => googleGet(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Content-Type`, sess.at)));
  const messages = details.filter((r): r is { status: number; data: Record<string, unknown> } => r !== null && r.status === 200 && isRecord(r.data)).map(({ data: m }) => {
    const payload = isRecord(m.payload) ? m.payload : {}, headers = arr(payload.headers).filter(isRecord);
    const hdr = (n: string): string => str(headers.find((h) => str(h.name).toLowerCase() === n)?.value);
    const labels = arr(m.labelIds).map(str);
    const folder = labels.includes("SENT") ? "sent" : labels.includes("DRAFT") ? "drafts" : labels.includes("SPAM") ? "spam" : labels.includes("TRASH") ? "trash" : labels.includes("INBOX") ? "inbox" : "archive";
    const hasAttachment = labels.includes("HAS_ATTACHMENT") || hdr("content-type").toLowerCase().includes("multipart/mixed") || arr(payload.parts).some((p) => isRecord(p) && str(p.filename).length > 0);
    return { id: str(m.id), from: hdr("from"), subject: hdr("subject"), snippet: str(m.snippet), date: hdr("date"), unread: labels.includes("UNREAD"), folder, hasAttachment };
  });
  return jsonResponse(200, { ok: true, readOnly: true, account: { email: sess.em, name: sess.nm }, messages }, cookies);
}
function driveKind(mime: string): "doc" | "sheet" | "slide" | "pdf" | "folder" | "image" | "file" {
  if (mime === "application/vnd.google-apps.folder") return "folder";
  if (mime === "application/vnd.google-apps.document" || mime.includes("wordprocessing") || mime.includes("msword")) return "doc";
  if (mime === "application/vnd.google-apps.spreadsheet" || mime.includes("spreadsheet") || mime.includes("ms-excel")) return "sheet";
  if (mime === "application/vnd.google-apps.presentation" || mime.includes("presentation") || mime.includes("powerpoint")) return "slide";
  if (mime === "application/pdf") return "pdf";
  return mime.startsWith("image/") ? "image" : "file";
}
async function handleDrive(req: Request, secure: boolean): Promise<Response> {
  const ready = await ensureSession(req, secure);
  if (ready instanceof Response) return ready;
  const { sess, cookies } = ready, q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const filter = q ? `trashed = false and name contains '${q.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : "trashed = false";
  const qs = new URLSearchParams({ pageSize: "14", orderBy: "modifiedTime desc", fields: "files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))", q: filter });
  const res = await googleGet(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, sess.at);
  if (!res) return errorResponse(502, "google_upstream_error", cookies);
  if (res.status !== 200) return mapUpstream(res.status, cookies);
  const files = (isRecord(res.data) ? arr(res.data.files) : []).filter(isRecord).map((f) => {
    const firstOwner = arr(f.owners)[0];
    return { id: str(f.id), name: str(f.name), kind: driveKind(str(f.mimeType)), modified: str(f.modifiedTime), url: str(f.webViewLink), owner: isRecord(firstOwner) ? str(firstOwner.displayName) : "" };
  });
  return jsonResponse(200, { ok: true, readOnly: true, account: { email: sess.em, name: sess.nm }, files }, cookies);
}
async function handleCalendar(req: Request, secure: boolean): Promise<Response> {
  const ready = await ensureSession(req, secure);
  if (ready instanceof Response) return ready;
  const { sess, cookies } = ready, rawDay = (new URL(req.url).searchParams.get("day") ?? "").trim();
  const baseMs = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? Date.parse(`${rawDay}T00:00:00Z`) : Date.now();
  const dayMs = Number.isFinite(baseMs) ? Math.floor(baseMs / 86_400_000) * 86_400_000 : Math.floor(Date.now() / 86_400_000) * 86_400_000;
  const timeMin = new Date(dayMs - 86_400_000).toISOString().slice(0, 10) + "T00:00:00Z";
  const timeMax = new Date(dayMs + 6 * 86_400_000).toISOString().slice(0, 10) + "T23:59:59Z";
  const qs = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "16", timeMin, timeMax });
  const res = await googleGet(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${qs.toString()}`, sess.at);
  if (!res) return errorResponse(502, "google_upstream_error", cookies);
  if (res.status !== 200) return mapUpstream(res.status, cookies);
  const events = (isRecord(res.data) ? arr(res.data.items) : []).filter(isRecord).filter((e) => str(e.status) !== "cancelled").map((e) => {
    const st = isRecord(e.start) ? e.start : {}, en = isRecord(e.end) ? e.end : {}, stDt = str(st.dateTime), allDay = stDt.length === 0;
    return { id: str(e.id), title: str(e.summary), start: allDay ? str(st.date) : stDt, end: allDay ? str(en.date) : str(en.dateTime), allDay, location: str(e.location), htmlLink: str(e.htmlLink) };
  });
  return jsonResponse(200, { ok: true, readOnly: true, account: { email: sess.em, name: sess.nm }, events }, cookies);
}
function clearSessionResponse(secure: boolean): Response {
  return jsonResponse(200, statusPayload(null), [encodeCookie(SESS_COOKIE, null, secure), encodeCookie(PENDING_COOKIE, null, secure)]);
}
export async function GET(request: Request): Promise<Response> {
  const route = routePath(request), secure = isHttps(request);
  if (route === "status") return jsonResponse(200, statusPayload(readSession(request)));
  if (route === "auth/callback") return handleAuthCallback(request, secure);
  if (route === "gmail") return handleGmail(request, secure);
  if (route === "drive") return handleDrive(request, secure);
  if (route === "calendar") return handleCalendar(request, secure);
  return errorResponse(404, "not_found");
}
export async function POST(request: Request): Promise<Response> {
  const route = routePath(request), secure = isHttps(request);
  if (route === "auth/start") return handleAuthStart(request, secure);
  if (route === "disconnect") return clearSessionResponse(secure);
  return errorResponse(404, "not_found");
}
export async function DELETE(request: Request): Promise<Response> {
  if (routePath(request) !== "session") return errorResponse(404, "not_found");
  return clearSessionResponse(isHttps(request));
}
export async function PUT(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function PATCH(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, DELETE, OPTIONS", "Cache-Control": "no-store" } }); }
