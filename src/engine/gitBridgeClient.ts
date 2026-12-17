/**
 * Browser-side client for Forma's strict read-only Git & GitHub bridges.
 * Every call targets `/api/git/*` or `/api/github/*` (never `api.github.com` directly),
 * caches responses for 15s, and returns `null` cleanly on HTTP or network errors.
 */
export interface GitStatusFile { readonly path: string; readonly code: string; readonly staged: boolean; readonly unstaged: boolean; readonly plus: number; readonly minus: number; }
export interface GitShortCommit { readonly sha: string; readonly subject: string; }
export interface GitStatusPayload {
  readonly ok: true; readonly readOnly: true; readonly repoName: string; readonly branch: string;
  readonly remoteRepo: string; readonly isClean: boolean; readonly files: readonly GitStatusFile[];
  readonly ahead: number; readonly behind: number;
  readonly aheadCommits: readonly GitShortCommit[]; readonly behindCommits: readonly GitShortCommit[];
  readonly conflictCount: number;
}
export interface GitLogEntry { readonly sha: string; readonly shortSha: string; readonly when: string; readonly author: string; readonly subject: string; readonly files: number; readonly plus: number; readonly minus: number; }
export interface GitLogPayload { readonly ok: true; readonly readOnly: true; readonly repoName: string; readonly branch: string; readonly entries: readonly GitLogEntry[]; }
export interface GitBranchEntry { readonly name: string; readonly current: boolean; readonly sha: string; readonly when: string; readonly subject: string; }
export interface GitBranchesPayload { readonly ok: true; readonly readOnly: true; readonly repoName: string; readonly active: string; readonly branches: readonly GitBranchEntry[]; }
export interface GitDiffLine { readonly kind: "ctx" | "ins" | "del"; readonly text: string; }
export interface GitDiffFile { readonly path: string; readonly plus: number; readonly minus: number; readonly redacted?: boolean; readonly lines: readonly GitDiffLine[]; }
export interface GitDiffPayload { readonly ok: true; readonly readOnly: true; readonly repoName: string; readonly branch: string; readonly files: readonly GitDiffFile[]; }
export interface GitConflictItem { readonly id: string; readonly file: string; readonly mine: string; readonly theirs: string; readonly both: string; }
export interface GitConflictsPayload { readonly ok: true; readonly readOnly: true; readonly repoName: string; readonly branch: string; readonly items: readonly GitConflictItem[]; }
export interface GitHubLangStat { readonly name: string; readonly pct: number; }
export interface GitHubPrItem { readonly number: number; readonly title: string; readonly author: string; readonly head: string; readonly base: string; readonly draft: boolean; readonly url: string; readonly updatedAt: string; }
export interface GitHubIssueItem { readonly number: number; readonly title: string; readonly labels: readonly string[]; readonly author: string; readonly url: string; readonly updatedAt: string; }
export interface GitHubCheckItem { readonly name: string; readonly status: string; readonly conclusion: string; readonly url: string; readonly updatedAt: string; }
export interface GitHubOverviewPayload {
  readonly ok: true; readonly readOnly: true; readonly repo: string; readonly description: string;
  readonly stars: number; readonly forks: number; readonly openIssues: number;
  readonly defaultBranch: string; readonly htmlUrl: string; readonly latestVersion: string;
  readonly languages: readonly GitHubLangStat[]; readonly pulls: readonly GitHubPrItem[];
  readonly issues: readonly GitHubIssueItem[]; readonly checks: readonly GitHubCheckItem[];
}
export interface GitHubPrDiffPayload { readonly ok: true; readonly readOnly: true; readonly repo: string; readonly number: number; readonly files: readonly GitDiffFile[]; }

const OWNER_REPO_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const CACHE_TTL_MS = 15_000;
const MAX_CACHE = 64;

interface CacheEntry { readonly at: number; readonly payload: unknown; }
const cache = new Map<string, CacheEntry>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isOwnerRepo(raw: string | undefined): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!OWNER_REPO_RE.test(trimmed)) return false;
  const [owner, repo] = trimmed.split("/");
  return owner !== "." && owner !== ".." && repo !== "." && repo !== "..";
}

export function clearGitBridgeCache(): void {
  cache.clear();
}

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (entry === undefined) return null;
  if (Date.now() - entry.at >= CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.payload as T;
}

function putCached(key: string, payload: unknown): void {
  const now = Date.now();
  for (const [k, entry] of cache) {
    if (now - entry.at >= CACHE_TTL_MS) cache.delete(k);
  }
  if (!cache.has(key) && cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: now, payload });
}

function gitUrl(endpoint: string, repoPath?: string): string {
  const clean = typeof repoPath === "string" ? repoPath.trim() : "";
  return clean.length > 0
    ? `/api/git/${endpoint}?repo=${encodeURIComponent(clean)}`
    : `/api/git/${endpoint}`;
}

async function fetchCached<T extends { readonly ok: true; readonly readOnly: true }>(
  url: string,
  signal?: AbortSignal,
): Promise<T | null> {
  const hit = getCached<T>(url);
  if (hit !== null) return hit;
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json" },
      ...(signal !== undefined ? { signal } : {}),
    });
    if (!response.ok) return null;
    const raw = await response.text();
    if (raw.length === 0) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.ok !== true || parsed.readOnly !== true) return null;
    putCached(url, parsed);
    return parsed as unknown as T;
  } catch {
    return null;
  }
}

export async function fetchGitStatus(signal?: AbortSignal, repoPath?: string): Promise<GitStatusPayload | null> {
  return fetchCached<GitStatusPayload>(gitUrl("status", repoPath), signal);
}

export async function fetchGitLog(signal?: AbortSignal, repoPath?: string): Promise<GitLogPayload | null> {
  return fetchCached<GitLogPayload>(gitUrl("log", repoPath), signal);
}

export async function fetchGitBranches(signal?: AbortSignal, repoPath?: string): Promise<GitBranchesPayload | null> {
  return fetchCached<GitBranchesPayload>(gitUrl("branches", repoPath), signal);
}

export async function fetchGitDiff(signal?: AbortSignal, repoPath?: string): Promise<GitDiffPayload | null> {
  return fetchCached<GitDiffPayload>(gitUrl("diff", repoPath), signal);
}

export async function fetchGitConflicts(signal?: AbortSignal, repoPath?: string): Promise<GitConflictsPayload | null> {
  return fetchCached<GitConflictsPayload>(gitUrl("conflicts", repoPath), signal);
}

export async function fetchGitHubOverview(repo: string, signal?: AbortSignal): Promise<GitHubOverviewPayload | null> {
  const clean = repo.trim();
  if (!isOwnerRepo(clean)) return null;
  return fetchCached<GitHubOverviewPayload>(`/api/github/overview?repo=${encodeURIComponent(clean)}`, signal);
}

export async function fetchGitHubPrDiff(
  repo: string,
  number: number,
  signal?: AbortSignal,
): Promise<GitHubPrDiffPayload | null> {
  const clean = repo.trim();
  if (!isOwnerRepo(clean) || !Number.isSafeInteger(number) || number <= 0) return null;
  return fetchCached<GitHubPrDiffPayload>(
    `/api/github/pr-diff?repo=${encodeURIComponent(clean)}&number=${number}`,
    signal,
  );
}

/** RAM-only GitHub connection state reported by `/api/github/status` (a token is never echoed). */
export interface GitHubConnectionStatus { readonly ok: true; readonly readOnly: true; readonly connected: boolean; readonly username: string; readonly defaultRepo: string; readonly hasToken: boolean; readonly hasEnvToken: boolean; }
/** One repository of the connected account, as listed by `/api/github/repos`. */
export interface GitHubUserRepo { readonly fullName: string; readonly name: string; readonly description: string; readonly stars: number; readonly language: string; readonly updatedAt: string; readonly htmlUrl: string; readonly isPrivate: boolean; }

export const GITHUB_STATUS_EVENT = "forma:github-status-changed";
const GITHUB_LOGIN_RE = /^[A-Za-z0-9-]{1,39}$/;
let githubStatusCache: { readonly at: number; readonly value: GitHubConnectionStatus } | null = null;
let githubStatusInFlight: Promise<GitHubConnectionStatus | null> | null = null;

function toGitHubStatus(value: unknown): GitHubConnectionStatus | null {
  if (!isRecord(value) || value.ok !== true || value.readOnly !== true) return null;
  const text = (key: string): string => { const v = value[key]; return typeof v === "string" ? v : ""; };
  return { ok: true, readOnly: true, connected: value.connected === true, username: text("username"), defaultRepo: text("defaultRepo"), hasToken: value.hasToken === true, hasEnvToken: value.hasEnvToken === true };
}

function toUserRepo(value: unknown): GitHubUserRepo | null {
  if (!isRecord(value)) return null;
  const fullName = typeof value.fullName === "string" ? value.fullName.trim() : "";
  if (!isOwnerRepo(fullName)) return null;
  const name = typeof value.name === "string" && value.name.length > 0 ? value.name : (fullName.split("/")[1] ?? fullName);
  return {
    fullName, name, isPrivate: value.isPrivate === true,
    description: typeof value.description === "string" ? value.description : "",
    stars: typeof value.stars === "number" && Number.isFinite(value.stars) ? value.stars : 0,
    language: typeof value.language === "string" ? value.language : "",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
    htmlUrl: typeof value.htmlUrl === "string" ? value.htmlUrl : "",
  };
}

function announceGitHubStatus(status: GitHubConnectionStatus | null): GitHubConnectionStatus | null {
  clearGitBridgeCache();
  githubStatusCache = status === null ? null : { at: Date.now(), value: status };
  if (status !== null && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(GITHUB_STATUS_EVENT, { detail: status }));
  return status;
}

export async function fetchGitHubStatus(signal?: AbortSignal, force = false): Promise<GitHubConnectionStatus | null> {
  if (!force && githubStatusCache !== null && Date.now() - githubStatusCache.at < CACHE_TTL_MS) return githubStatusCache.value;
  if (!force && signal === undefined && githubStatusInFlight !== null) return githubStatusInFlight;
  const load = (async (): Promise<GitHubConnectionStatus | null> => {
    try {
      const response = await fetch("/api/github/status", { method: "GET", redirect: "error", cache: "no-store", headers: { Accept: "application/json" }, ...(signal !== undefined ? { signal } : {}) });
      if (!response.ok) return null;
      const status = toGitHubStatus(JSON.parse(await response.text()) as unknown);
      if (status !== null) githubStatusCache = { at: Date.now(), value: status };
      return status;
    } catch { return null; }
  })();
  if (signal !== undefined) return load;
  githubStatusInFlight = load;
  try { return await load; } finally { if (githubStatusInFlight === load) githubStatusInFlight = null; }
}

async function sendGitHubConfig(method: "POST" | "DELETE", body?: string): Promise<GitHubConnectionStatus | null> {
  try {
    const response = await fetch("/api/github/config", {
      method, redirect: "error", cache: "no-store",
      headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body } : {}),
    });
    if (!response.ok) return null;
    return announceGitHubStatus(toGitHubStatus(JSON.parse(await response.text()) as unknown));
  } catch { return null; }
}

/** Connects the user's own GitHub account (RAM only); announces `forma:github-status-changed`. */
export async function configureGitHubConnection(opts: { username?: string; defaultRepo?: string; token?: string }): Promise<GitHubConnectionStatus | null> {
  const payload: { username?: string; defaultRepo?: string; token?: string } = {};
  if (opts.username !== undefined) payload.username = opts.username.trim();
  if (opts.defaultRepo !== undefined) payload.defaultRepo = opts.defaultRepo.trim();
  if (opts.token !== undefined) payload.token = opts.token.trim();
  return sendGitHubConfig("POST", JSON.stringify(payload));
}

/** Clears the RAM-only GitHub connection; announces `forma:github-status-changed`. */
export async function disconnectGitHubConnection(): Promise<GitHubConnectionStatus | null> {
  return sendGitHubConfig("DELETE");
}

export async function fetchGitHubUserRepos(user?: string, signal?: AbortSignal): Promise<readonly GitHubUserRepo[] | null> {
  const clean = user?.trim() ?? "";
  if (clean.length > 0 && !GITHUB_LOGIN_RE.test(clean)) return null;
  const url = clean.length > 0 ? `/api/github/repos?user=${encodeURIComponent(clean)}` : "/api/github/repos";
  const hit = getCached<readonly GitHubUserRepo[]>(url);
  if (hit !== null) return hit;
  try {
    const response = await fetch(url, { method: "GET", redirect: "error", cache: "no-store", headers: { Accept: "application/json" }, ...(signal !== undefined ? { signal } : {}) });
    if (!response.ok) return null;
    const raw = JSON.parse(await response.text()) as unknown;
    if (!isRecord(raw) || raw.ok !== true || !Array.isArray(raw.repos)) return null;
    const repos = raw.repos.map(toUserRepo).filter((r): r is GitHubUserRepo => r !== null);
    putCached(url, repos);
    return repos;
  } catch { return null; }
}
