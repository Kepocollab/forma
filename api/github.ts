/**
 * Stateless read-only GitHub REST v3 proxy for static deployments (Vercel Node.js runtime).
 * Mirrors engine-rs/src/github.rs: same routes, TTL cache, validation and JSON payloads.
 */
const GH_BASE = "https://api.github.com";
const CACHE_TTL_MS = 300_000;
const MAX_CACHE = 64;
const MAX_DIFF_LINES = 45;
const REPO_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const LOGIN_RE = /^[A-Za-z0-9-]{1,39}$/;
const TOKEN_RE = /^[\x20-\x7E]{8,256}$/;

interface CacheEntry { at: number; body: string }
const cache = new Map<string, CacheEntry>();
const runtimeConfig = { username: "", defaultRepo: "", token: "" };
let pendingDevice: { clientId: string; deviceCode: string } | null = null;
function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
function str(v: unknown): string { return typeof v === "string" ? v : ""; }
function num(v: unknown): number { return typeof v === "number" && Number.isFinite(v) ? v : 0; }
function bool(v: unknown): boolean { return v === true; }
function arr(v: unknown): unknown[] { return Array.isArray(v) ? v : []; }
function isValidRepo(repo: string): boolean {
  if (!REPO_RE.test(repo)) return false;
  const [owner, name] = repo.split("/");
  return owner !== "." && owner !== ".." && name !== "." && name !== "..";
}
function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function errorResponse(status: number, code: string): Response { return jsonResponse(status, { ok: false, error: code }); }
function cacheGet(key: string): string | null {
  const entry = cache.get(key);
  if (entry === undefined) return null;
  if (Date.now() - entry.at >= CACHE_TTL_MS) { cache.delete(key); return null; }
  return entry.body;
}
function cachePut(key: string, body: string): void {
  const now = Date.now();
  for (const [k, e] of cache) if (now - e.at >= CACHE_TTL_MS) cache.delete(k);
  if (!cache.has(key) && cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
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
function effectiveToken(): string {
  return runtimeConfig.token.length > 0 ? runtimeConfig.token : (process.env.GITHUB_TOKEN ?? "").trim();
}
function statusPayload(): Record<string, unknown> {
  return {
    ok: true,
    readOnly: true,
    connected: runtimeConfig.username.length > 0 || runtimeConfig.defaultRepo.length > 0 || runtimeConfig.token.length > 0,
    username: runtimeConfig.username,
    defaultRepo: runtimeConfig.defaultRepo,
    hasToken: runtimeConfig.token.length > 0,
    hasEnvToken: (process.env.GITHUB_TOKEN ?? "").trim().length > 0,
  };
}
async function ghGet(subpath: string): Promise<{ status: number; data: unknown } | null> {
  const token = effectiveToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`${GH_BASE}${subpath}`, {
      method: "GET",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "User-Agent": "forma-studio",
        Accept: "application/vnd.github+json",
        ...(token.length > 0 ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const raw = await res.text();
    const safe = token.length > 0 ? raw.split(token).join("[redacted]") : raw;
    let data: unknown = null;
    try { data = safe.length > 0 ? (JSON.parse(safe) as unknown) : null; } catch { data = null; }
    return { status: res.status, data };
  } catch { return null; } finally { clearTimeout(timer); }
}
function mapUpstreamError(status: number): Response {
  if (status === 403 || status === 429) return errorResponse(429, "github_rate_limited");
  if (status === 404) return errorResponse(404, "github_repo_not_found");
  return errorResponse(502, "github_upstream_error");
}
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
  return patch
    .split(/\r?\n/)
    .filter((l) => !l.startsWith("diff ") && !l.startsWith("index ") && !l.startsWith("--- ") && !l.startsWith("+++ "))
    .slice(0, MAX_DIFF_LINES)
    .map((l) => {
      if (l.startsWith("+")) return { kind: "ins", text: l.slice(1) };
      if (l.startsWith("-")) return { kind: "del", text: l.slice(1) };
      if (l.startsWith("@@")) return { kind: "ctx", text: l };
      if (l.startsWith(" ")) return { kind: "ctx", text: l.slice(1) };
      return { kind: "ctx", text: l };
    });
}
async function handleOverview(repo: string): Promise<Response> {
  if (!isValidRepo(repo)) return errorResponse(400, "invalid_repo");
  const key = `overview:${repo}`;
  const hit = cacheGet(key);
  if (hit !== null) return new Response(hit, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const [rRepo, rLang, rPulls, rIssues, rRuns, rRel] = await Promise.all([
    ghGet(`/repos/${repo}`),
    ghGet(`/repos/${repo}/languages`),
    ghGet(`/repos/${repo}/pulls?state=open&per_page=8`),
    ghGet(`/repos/${repo}/issues?state=open&per_page=10`),
    ghGet(`/repos/${repo}/actions/runs?per_page=6`),
    ghGet(`/repos/${repo}/releases/latest`),
  ]);
  if (rRepo === null) return errorResponse(502, "github_upstream_error");
  if (rRepo.status !== 200) return mapUpstreamError(rRepo.status);
  for (const r of [rLang, rPulls, rIssues]) {
    if (r !== null && (r.status === 403 || r.status === 429)) return errorResponse(429, "github_rate_limited");
  }
  const meta = isRecord(rRepo.data) ? rRepo.data : {};
  const languages = rLang?.status === 200 ? parseLanguages(rLang.data) : [];
  const pulls = (rPulls?.status === 200 ? arr(rPulls.data) : []).filter(isRecord).map((p) => ({
    number: num(p.number), title: str(p.title),
    author: isRecord(p.user) ? str(p.user.login) : "",
    head: isRecord(p.head) ? str(p.head.ref) : "",
    base: isRecord(p.base) ? str(p.base.ref) : "",
    draft: bool(p.draft), url: str(p.html_url), updatedAt: str(p.updated_at),
  }));
  const issues = (rIssues?.status === 200 ? arr(rIssues.data) : []).filter(isRecord).filter((i) => !("pull_request" in i)).map((i) => ({
    number: num(i.number), title: str(i.title),
    labels: arr(i.labels).filter(isRecord).map((l) => str(l.name)).filter((s) => s.length > 0),
    author: isRecord(i.user) ? str(i.user.login) : "",
    url: str(i.html_url), updatedAt: str(i.updated_at),
  }));
  const runsRaw = rRuns?.status === 200 && isRecord(rRuns.data) ? arr(rRuns.data.workflow_runs) : [];
  const checks = runsRaw.filter(isRecord).map((c) => ({
    name: str(c.name), status: str(c.status), conclusion: str(c.conclusion), url: str(c.html_url), updatedAt: str(c.updated_at),
  }));
  const latestVersion = rRel?.status === 200 && isRecord(rRel.data) ? str(rRel.data.tag_name) : "";
  const payload = {
    ok: true, readOnly: true, repo, description: str(meta.description),
    stars: num(meta.stargazers_count), forks: num(meta.forks_count), openIssues: num(meta.open_issues_count),
    defaultBranch: str(meta.default_branch), htmlUrl: str(meta.html_url), latestVersion,
    languages, pulls, issues, checks,
  };
  cachePut(key, JSON.stringify(payload));
  return jsonResponse(200, payload);
}
async function handlePrDiff(repo: string, rawNum: string): Promise<Response> {
  if (!isValidRepo(repo)) return errorResponse(400, "invalid_repo");
  const numVal = /^[1-9]\d*$/.test(rawNum) ? Number(rawNum) : 0;
  if (!Number.isSafeInteger(numVal) || numVal <= 0) return errorResponse(400, "invalid_pr_number");
  const key = `pr-diff:${repo}:${numVal}`;
  const hit = cacheGet(key);
  if (hit !== null) return new Response(hit, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const res = await ghGet(`/repos/${repo}/pulls/${numVal}/files?per_page=8`);
  if (res === null) return errorResponse(502, "github_upstream_error");
  if (res.status !== 200) return mapUpstreamError(res.status);
  const files = arr(res.data).filter(isRecord).map((f) => ({
    path: str(f.filename), plus: num(f.additions), minus: num(f.deletions), lines: parsePatchLines(str(f.patch)),
  }));
  const payload = { ok: true, readOnly: true, repo, number: numVal, files };
  cachePut(key, JSON.stringify(payload));
  return jsonResponse(200, payload);
}
async function handleRepos(rawUser: string): Promise<Response> {
  if (rawUser.length > 0 && !LOGIN_RE.test(rawUser)) return errorResponse(400, "invalid_username");
  const target = rawUser.length > 0 ? rawUser : runtimeConfig.username;
  const subpath = effectiveToken().length > 0 && rawUser.length === 0
    ? "/user/repos?sort=updated&per_page=20&affiliation=owner,collaborator,organization_member"
    : target.length > 0 ? `/users/${target}/repos?sort=updated&per_page=16` : "";
  if (subpath.length === 0) return errorResponse(400, "invalid_username");
  const key = `repos:${subpath}`;
  const hit = cacheGet(key);
  if (hit !== null) return new Response(hit, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const res = await ghGet(subpath);
  if (res === null) return errorResponse(502, "github_upstream_error");
  if (res.status !== 200) return mapUpstreamError(res.status);
  const repos = arr(res.data).filter(isRecord).slice(0, 20).map((r) => ({
    fullName: str(r.full_name), name: str(r.name), description: str(r.description), stars: num(r.stargazers_count),
    language: str(r.language), updatedAt: str(r.updated_at), htmlUrl: str(r.html_url), isPrivate: bool(r.private),
  }));
  const payload = { ok: true, readOnly: true, repos };
  cachePut(key, JSON.stringify(payload));
  return jsonResponse(200, payload);
}
function applyConfig(raw: unknown): Response {
  if (!isRecord(raw)) return errorResponse(400, "invalid_json");
  let username = str(raw.username).trim();
  let defaultRepo = str(raw.defaultRepo).trim();
  const token = str(raw.token).trim();
  const hadUser = "username" in raw;
  if (username.includes("/")) {
    defaultRepo = username;
    username = username.split("/")[0] ?? "";
  }
  if (username.length > 0 && !LOGIN_RE.test(username)) return errorResponse(400, "invalid_username");
  if (defaultRepo.length > 0 && !isValidRepo(defaultRepo)) return errorResponse(400, "invalid_repo");
  if (token.length > 0 && !TOKEN_RE.test(token)) return errorResponse(400, "invalid_token");
  if (hadUser) runtimeConfig.username = username;
  if ("defaultRepo" in raw || (hadUser && defaultRepo.length > 0)) runtimeConfig.defaultRepo = defaultRepo;
  if ("token" in raw) runtimeConfig.token = token;
  return jsonResponse(200, statusPayload());
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const route = routePath(request);
  const repo = (url.searchParams.get("repo") ?? "").trim();
  if (route === "status") return jsonResponse(200, statusPayload());
  if (route === "repos") return handleRepos((url.searchParams.get("user") ?? "").trim());
  if (route === "overview") return handleOverview(repo);
  if (route === "pr-diff") return handlePrDiff(repo, (url.searchParams.get("number") ?? "").trim());
  return errorResponse(404, "not_found");
}
async function postGitHubForm(url: string, params: Record<string, string>): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      method: "POST", redirect: "error",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "forma-studio" },
      body: new URLSearchParams(params).toString(),
    });
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    return isRecord(raw) ? raw : null;
  } catch { return null; }
}
async function handleOAuthStart(): Promise<Response> {
  const clientId = (process.env.FORMA_GITHUB_CLIENT_ID ?? "").trim();
  if (!clientId) return jsonResponse(200, { ok: true, readOnly: true, mode: "manual" });
  const resp = await postGitHubForm("https://github.com/login/device/code", { client_id: clientId, scope: "read:user repo" });
  const deviceCode = str(resp?.device_code).trim(), userCode = str(resp?.user_code).trim();
  const verificationUri = str(resp?.verification_uri).trim() || "https://github.com/login/device";
  if (!deviceCode || !userCode) return errorResponse(502, "github_oauth_failed");
  pendingDevice = { clientId, deviceCode };
  return jsonResponse(200, { ok: true, readOnly: true, mode: "device", userCode, verificationUri, interval: Math.max(5, num(resp?.interval) || 5) });
}
async function handleOAuthPoll(): Promise<Response> {
  if (!pendingDevice) return errorResponse(400, "no_pending_oauth");
  const resp = await postGitHubForm("https://github.com/login/oauth/access_token", {
    client_id: pendingDevice.clientId, device_code: pendingDevice.deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  const tok = str(resp?.access_token).trim();
  if (tok && TOKEN_RE.test(tok)) {
    pendingDevice = null;
    runtimeConfig.token = tok;
    const me = await ghGet("/user");
    const login = me?.status === 200 && isRecord(me.data) ? str(me.data.login).trim() : "";
    if (!login || !LOGIN_RE.test(login)) { runtimeConfig.token = ""; return errorResponse(401, "github_auth_invalid"); }
    runtimeConfig.username = login; runtimeConfig.defaultRepo = ""; cache.clear();
    return jsonResponse(200, { ok: true, readOnly: true, mode: "connected", status: statusPayload() });
  }
  const err = str(resp?.error) || "authorization_pending";
  if (err === "authorization_pending" || err === "slow_down") return jsonResponse(200, { ok: true, readOnly: true, mode: "pending" });
  pendingDevice = null;
  return errorResponse(400, "github_oauth_expired");
}
export async function POST(request: Request): Promise<Response> {
  const route = routePath(request);
  if (route === "oauth/start") return handleOAuthStart();
  if (route === "oauth/poll") return handleOAuthPoll();
  if (route !== "config") return errorResponse(404, "not_found");
  let raw: unknown = null;
  try { raw = (await request.json()) as unknown; } catch { return errorResponse(400, "invalid_json"); }
  return applyConfig(raw);
}
export async function DELETE(request: Request): Promise<Response> {
  if (routePath(request) !== "config") return errorResponse(404, "not_found");
  runtimeConfig.username = "";
  runtimeConfig.defaultRepo = "";
  runtimeConfig.token = "";
  cache.clear();
  return jsonResponse(200, statusPayload());
}
export async function PUT(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function PATCH(): Promise<Response> { return errorResponse(405, "method_not_allowed"); }
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, DELETE, OPTIONS", "Cache-Control": "no-store" } }); }
