/**
 * Stateless read-only GitHub REST v3 proxy for deployed environments (Vercel Node.js runtime).
 * Per-visitor session & OAuth Device Flow state live strictly in HttpOnly SameSite=Lax cookies
 * (zero cross-user leakage, survives cold starts, never readable by browser JS).
 */
const GH_BASE = "https://api.github.com", CACHE_TTL_MS = 300_000, MAX_CACHE = 64, MAX_DIFF_LINES = 45;
const REPO_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/, LOGIN_RE = /^[A-Za-z0-9-]{1,39}$/, TOKEN_RE = /^[\x20-\x7E]{8,256}$/;
const SESS_COOKIE = "forma_gh_sess", DEV_COOKIE = "forma_gh_dev";

interface GhSession { username: string; defaultRepo: string; token: string }
interface DevPending { clientId: string; deviceCode: string }
const cache = new Map<string, { at: number; body: string }>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const bool = (v: unknown): boolean => v === true;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isValidRepo = (repo: string): boolean => {
  if (!REPO_RE.test(repo)) return false;
  const [owner, name] = repo.split("/");
  return owner !== "." && owner !== ".." && name !== "." && name !== "..";
};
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
function encodeCookie(name: string, val: unknown, secure: boolean, maxAge = 86_400): string {
  const body = val === null ? "" : Buffer.from(JSON.stringify(val), "utf8").toString("base64url");
  return `${name}=${body}; Path=/api/github; HttpOnly; SameSite=Lax; Max-Age=${val === null ? 0 : maxAge}${secure ? "; Secure" : ""}`;
}
function readSession(req: Request): GhSession {
  const raw = decodeCookie<Record<string, unknown>>(parseCookies(req)[SESS_COOKIE]);
  if (!isRecord(raw)) return { username: "", defaultRepo: "", token: "" };
  const u = str(raw.u).trim(), r = str(raw.r).trim(), t = str(raw.t).trim();
  return { username: LOGIN_RE.test(u) ? u : "", defaultRepo: isValidRepo(r) ? r : "", token: TOKEN_RE.test(t) ? t : "" };
}
function readDevice(req: Request): DevPending | null {
  const raw = decodeCookie<Record<string, unknown>>(parseCookies(req)[DEV_COOKIE]);
  if (!isRecord(raw)) return null;
  const c = str(raw.c).trim(), d = str(raw.d).trim();
  return c && d ? { clientId: c, deviceCode: d } : null;
}
function jsonResponse(status: number, payload: unknown, setCookies: readonly string[] = []): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  for (const c of setCookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(payload), { status, headers });
}
const errorResponse = (status: number, code: string, cookies: readonly string[] = []): Response => jsonResponse(status, { ok: false, error: code }, cookies);
function cacheGet(key: string): string | null {
  const e = cache.get(key);
  if (!e) return null;
  if (Date.now() - e.at >= CACHE_TTL_MS) { cache.delete(key); return null; }
  return e.body;
}
function cachePut(key: string, body: string): void {
  const now = Date.now();
  for (const [k, e] of cache) if (now - e.at >= CACHE_TTL_MS) cache.delete(k);
  if (!cache.has(key) && cache.size >= MAX_CACHE) { const oldest = cache.keys().next().value; if (oldest !== undefined) cache.delete(oldest); }
  cache.set(key, { at: now, body });
}
function routePath(request: Request): string {
  const url = new URL(request.url);
  let pathname = url.pathname;
  if (pathname === "/api/github" || pathname === "/api/github/") {
    const fwd = request.headers.get("x-forwarded-uri") ?? request.headers.get("x-original-url") ?? request.headers.get("x-invoke-path") ?? "";
    const param = url.searchParams.get("path") ?? url.searchParams.get("path*") ?? "";
    if (fwd.startsWith("/api/github/")) pathname = fwd.split("?")[0] ?? pathname;
    else if (param.length > 0) pathname = `/api/github/${param.replace(/^\/+/, "")}`;
  }
  return pathname.startsWith("/api/github/") ? pathname.slice("/api/github/".length).replace(/\/+$/, "") : "";
}
const effectiveToken = (sess: GhSession): string => (sess.token.length > 0 ? sess.token : (process.env.GITHUB_TOKEN ?? "").trim());
function statusPayload(sess: GhSession): Record<string, unknown> {
  return {
    ok: true, readOnly: true, connected: sess.username.length > 0 || sess.defaultRepo.length > 0 || sess.token.length > 0,
    username: sess.username, defaultRepo: sess.defaultRepo, hasToken: sess.token.length > 0, hasEnvToken: (process.env.GITHUB_TOKEN ?? "").trim().length > 0,
  };
}
async function ghGet(subpath: string, token: string): Promise<{ status: number; data: unknown } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`${GH_BASE}${subpath}`, {
      method: "GET", redirect: "error", signal: controller.signal,
      headers: { "User-Agent": "forma-studio", Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const raw = await res.text();
    const safe = token ? raw.split(token).join("[redacted]") : raw;
    let data: unknown = null;
    try { data = safe ? (JSON.parse(safe) as unknown) : null; } catch { data = null; }
    return { status: res.status, data };
  } catch { return null; } finally { clearTimeout(timer); }
}
const mapUpstreamError = (status: number): Response => status === 403 || status === 429 ? errorResponse(429, "github_rate_limited") : status === 404 ? errorResponse(404, "github_repo_not_found") : errorResponse(502, "github_upstream_error");
function parseLanguages(data: unknown): Array<{ name: string; pct: number }> {
  if (!isRecord(data)) return [];
  const pairs = Object.entries(data).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > 0);
  const total = pairs.reduce((acc, [, b]) => acc + b, 0);
  if (total <= 0) return [];
  pairs.sort((a, b) => b[1] - a[1]);
  return pairs.slice(0, 6).map(([name, bytes]) => ({ name, pct: Math.round((bytes / total) * 1000) / 10 }));
}
function parsePatchLines(patch: string): Array<{ kind: "ctx" | "ins" | "del"; text: string }> {
  if (!patch) return [];
  return patch.split(/\r?\n/).filter((l) => !l.startsWith("diff ") && !l.startsWith("index ") && !l.startsWith("--- ") && !l.startsWith("+++ ")).slice(0, MAX_DIFF_LINES).map((l) =>
    l.startsWith("+") ? { kind: "ins", text: l.slice(1) } : l.startsWith("-") ? { kind: "del", text: l.slice(1) } : l.startsWith(" ") ? { kind: "ctx", text: l.slice(1) } : { kind: "ctx", text: l },
  );
}
async function handleOverview(repo: string, sess: GhSession): Promise<Response> {
  if (!isValidRepo(repo)) return errorResponse(400, "invalid_repo");
  const tok = effectiveToken(sess), key = `overview:${sess.username}:${repo}`, hit = cacheGet(key);
  if (hit && !sess.token) return new Response(hit, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const [rRepo, rLang, rPulls, rIssues, rRuns, rRel] = await Promise.all([
    ghGet(`/repos/${repo}`, tok), ghGet(`/repos/${repo}/languages`, tok), ghGet(`/repos/${repo}/pulls?state=open&per_page=8`, tok),
    ghGet(`/repos/${repo}/issues?state=open&per_page=10`, tok), ghGet(`/repos/${repo}/actions/runs?per_page=6`, tok), ghGet(`/repos/${repo}/releases/latest`, tok),
  ]);
  if (!rRepo) return errorResponse(502, "github_upstream_error");
  if (rRepo.status !== 200) return mapUpstreamError(rRepo.status);
  for (const r of [rLang, rPulls, rIssues]) if (r && (r.status === 403 || r.status === 429)) return errorResponse(429, "github_rate_limited");
  const meta = isRecord(rRepo.data) ? rRepo.data : {};
  const pulls = (rPulls?.status === 200 ? arr(rPulls.data) : []).filter(isRecord).map((p) => ({
    number: num(p.number), title: str(p.title), author: isRecord(p.user) ? str(p.user.login) : "",
    head: isRecord(p.head) ? str(p.head.ref) : "", base: isRecord(p.base) ? str(p.base.ref) : "", draft: bool(p.draft), url: str(p.html_url), updatedAt: str(p.updated_at),
  }));
  const issues = (rIssues?.status === 200 ? arr(rIssues.data) : []).filter(isRecord).filter((i) => !("pull_request" in i)).map((i) => ({
    number: num(i.number), title: str(i.title), labels: arr(i.labels).filter(isRecord).map((l) => str(l.name)).filter(Boolean),
    author: isRecord(i.user) ? str(i.user.login) : "", url: str(i.html_url), updatedAt: str(i.updated_at),
  }));
  const runsRaw = rRuns?.status === 200 && isRecord(rRuns.data) ? arr(rRuns.data.workflow_runs) : [];
  const checks = runsRaw.filter(isRecord).map((c) => ({ name: str(c.name), status: str(c.status), conclusion: str(c.conclusion), url: str(c.html_url), updatedAt: str(c.updated_at) }));
  const payload = {
    ok: true, readOnly: true, repo, description: str(meta.description), stars: num(meta.stargazers_count), forks: num(meta.forks_count),
    openIssues: num(meta.open_issues_count), defaultBranch: str(meta.default_branch), htmlUrl: str(meta.html_url),
    latestVersion: rRel?.status === 200 && isRecord(rRel.data) ? str(rRel.data.tag_name) : "",
    languages: rLang?.status === 200 ? parseLanguages(rLang.data) : [], pulls, issues, checks,
  };
  if (!sess.token) cachePut(key, JSON.stringify(payload));
  return jsonResponse(200, payload);
}
async function handlePrDiff(repo: string, rawNum: string, sess: GhSession): Promise<Response> {
  if (!isValidRepo(repo)) return errorResponse(400, "invalid_repo");
  const numVal = /^[1-9]\d*$/.test(rawNum) ? Number(rawNum) : 0;
  if (!Number.isSafeInteger(numVal) || numVal <= 0) return errorResponse(400, "invalid_pr_number");
  const res = await ghGet(`/repos/${repo}/pulls/${numVal}/files?per_page=8`, effectiveToken(sess));
  if (!res) return errorResponse(502, "github_upstream_error");
  if (res.status !== 200) return mapUpstreamError(res.status);
  const files = arr(res.data).filter(isRecord).map((f) => ({ path: str(f.filename), plus: num(f.additions), minus: num(f.deletions), lines: parsePatchLines(str(f.patch)) }));
  return jsonResponse(200, { ok: true, readOnly: true, repo, number: numVal, files });
}
async function handleRepos(rawUser: string, sess: GhSession): Promise<Response> {
  if (rawUser && !LOGIN_RE.test(rawUser)) return errorResponse(400, "invalid_username");
  const tok = effectiveToken(sess), target = rawUser || sess.username;
  const subpath = tok && !rawUser ? "/user/repos?sort=updated&per_page=20&affiliation=owner,collaborator,organization_member" : target ? `/users/${target}/repos?sort=updated&per_page=16` : "";
  if (!subpath) return errorResponse(400, "invalid_username");
  const res = await ghGet(subpath, tok);
  if (!res) return errorResponse(502, "github_upstream_error");
  if (res.status !== 200) return mapUpstreamError(res.status);
  const repos = arr(res.data).filter(isRecord).slice(0, 20).map((r) => ({
    fullName: str(r.full_name), name: str(r.name), description: str(r.description), stars: num(r.stargazers_count),
    language: str(r.language), updatedAt: str(r.updated_at), htmlUrl: str(r.html_url), isPrivate: bool(r.private),
  }));
  return jsonResponse(200, { ok: true, readOnly: true, repos });
}
function applyConfig(raw: unknown, sess: GhSession, secure: boolean): Response {
  if (!isRecord(raw)) return errorResponse(400, "invalid_json");
  let username = str(raw.username).trim().replace(/^https?:\/\/github\.com\//i, "").replace(/^@/, "").replace(/\/+$/, "");
  let defaultRepo = str(raw.defaultRepo).trim();
  const token = str(raw.token).trim(), hadUser = "username" in raw;
  if (username.includes("/")) { defaultRepo = username; username = username.split("/")[0] ?? ""; }
  if (username && !LOGIN_RE.test(username)) return errorResponse(400, "invalid_username");
  if (defaultRepo && !isValidRepo(defaultRepo)) return errorResponse(400, "invalid_repo");
  if (token && !TOKEN_RE.test(token)) return errorResponse(400, "invalid_token");
  const next: GhSession = {
    username: hadUser ? username : sess.username,
    defaultRepo: "defaultRepo" in raw || (hadUser && defaultRepo) ? defaultRepo : hadUser ? "" : sess.defaultRepo,
    token: "token" in raw ? token : sess.token,
  };
  return jsonResponse(200, statusPayload(next), [encodeCookie(SESS_COOKIE, { u: next.username, r: next.defaultRepo, t: next.token }, secure)]);
}
async function postGitHubForm(url: string, params: Record<string, string>): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "forma-studio" },
      body: new URLSearchParams(params).toString(),
    });
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    return isRecord(raw) ? raw : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
async function handleOAuthStart(secure: boolean): Promise<Response> {
  const clientId = (process.env.FORMA_GITHUB_CLIENT_ID ?? "").trim();
  if (!clientId) return jsonResponse(200, { ok: true, readOnly: true, mode: "manual" });
  const resp = await postGitHubForm("https://github.com/login/device/code", { client_id: clientId, scope: "read:user repo" });
  const deviceCode = str(resp?.device_code).trim(), userCode = str(resp?.user_code).trim();
  const verificationUri = str(resp?.verification_uri).trim() || "https://github.com/login/device";
  if (!deviceCode || !userCode) return errorResponse(502, "github_oauth_failed");
  const cookie = encodeCookie(DEV_COOKIE, { c: clientId, d: deviceCode }, secure, 900);
  return jsonResponse(200, { ok: true, readOnly: true, mode: "device", userCode, verificationUri, interval: Math.max(5, num(resp?.interval) || 5) }, [cookie]);
}
async function handleOAuthPoll(req: Request, secure: boolean): Promise<Response> {
  const pending = readDevice(req);
  if (!pending) return errorResponse(400, "no_pending_oauth");
  const resp = await postGitHubForm("https://github.com/login/oauth/access_token", {
    client_id: pending.clientId, device_code: pending.deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  const tok = str(resp?.access_token).trim();
  if (tok && TOKEN_RE.test(tok)) {
    const me = await ghGet("/user", tok);
    const login = me?.status === 200 && isRecord(me.data) ? str(me.data.login).trim() : "";
    if (!login || !LOGIN_RE.test(login)) return errorResponse(401, "github_auth_invalid", [encodeCookie(DEV_COOKIE, null, secure)]);
    const next: GhSession = { username: login, defaultRepo: "", token: tok };
    return jsonResponse(200, { ok: true, readOnly: true, mode: "connected", status: statusPayload(next) }, [
      encodeCookie(SESS_COOKIE, { u: login, r: "", t: tok }, secure), encodeCookie(DEV_COOKIE, null, secure),
    ]);
  }
  const err = str(resp?.error) || "authorization_pending";
  if (err === "authorization_pending" || err === "slow_down") return jsonResponse(200, { ok: true, readOnly: true, mode: "pending" });
  return errorResponse(400, "github_oauth_expired", [encodeCookie(DEV_COOKIE, null, secure)]);
}
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url), route = routePath(request), sess = readSession(request);
  const repo = (url.searchParams.get("repo") ?? "").trim();
  if (route === "status") return jsonResponse(200, statusPayload(sess));
  if (route === "repos") return handleRepos((url.searchParams.get("user") ?? "").trim(), sess);
  if (route === "overview") return handleOverview(repo, sess);
  if (route === "pr-diff") return handlePrDiff(repo, (url.searchParams.get("number") ?? "").trim(), sess);
  return errorResponse(404, "not_found");
}
export async function POST(request: Request): Promise<Response> {
  const route = routePath(request), secure = isHttps(request);
  if (route === "oauth/start") return handleOAuthStart(secure);
  if (route === "oauth/poll") return handleOAuthPoll(request, secure);
  if (route !== "config") return errorResponse(404, "not_found");
  let raw: unknown = null;
  try { raw = (await request.json()) as unknown; } catch { return errorResponse(400, "invalid_json"); }
  return applyConfig(raw, readSession(request), secure);
}
export async function DELETE(request: Request): Promise<Response> {
  if (routePath(request) !== "config") return errorResponse(404, "not_found");
  const secure = isHttps(request), empty: GhSession = { username: "", defaultRepo: "", token: "" };
  return jsonResponse(200, statusPayload(empty), [encodeCookie(SESS_COOKIE, null, secure), encodeCookie(DEV_COOKIE, null, secure)]);
}
export async function PUT(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function PATCH(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, DELETE, OPTIONS", "Cache-Control": "no-store" } }); }
