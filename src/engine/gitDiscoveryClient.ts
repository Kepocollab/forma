/**
 * Client for local PC Git repo auto-discovery (`/api/git/discover`, `/api/git/select`)
 * and 1-click GitHub account connection (`/api/github/oauth/start`, `/api/github/oauth/poll`).
 */
import { isNativeWebview } from "@/utils/nativeFetch";
import { clearGitBridgeCache, GITHUB_STATUS_EVENT, type GitHubConnectionStatus } from "./gitBridgeClient";

export interface LocalGitRepo {
  readonly name: string;
  readonly branch: string;
  readonly path: string;
  readonly displayPath: string;
  readonly remoteRepo: string;
  readonly dirtyCount: number;
  readonly active: boolean;
}

export interface GitDiscoverPayload {
  readonly activePath: string;
  readonly repos: readonly LocalGitRepo[];
}

export type GitHubOAuthStartResult =
  | { readonly mode: "connected"; readonly status: GitHubConnectionStatus }
  | { readonly mode: "device"; readonly userCode: string; readonly verificationUri: string; readonly interval: number }
  | { readonly mode: "manual" }
  | null;

export type GitHubOAuthPollResult =
  | { readonly mode: "connected"; readonly status: GitHubConnectionStatus }
  | { readonly mode: "pending" }
  | { readonly mode: "expired" };

export const GIT_REPO_EVENT = "forma:git-repo-changed";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (o: Record<string, unknown>, k: string): string => (typeof o[k] === "string" ? (o[k] as string) : "");

let discoverUnavailable = false;

export function isLocalGitHost(): boolean {
  if (isNativeWebview()) return true;
  if (typeof window === "undefined") return false;
  const h = window.location.hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

function toStatus(v: unknown): GitHubConnectionStatus | null {
  if (!isObj(v) || v.ok !== true || v.readOnly !== true) return null;
  return {
    ok: true, readOnly: true, connected: v.connected === true,
    username: str(v, "username"), defaultRepo: str(v, "defaultRepo"),
    hasToken: v.hasToken === true, hasEnvToken: v.hasEnvToken === true,
  };
}

function announceGitHub(status: GitHubConnectionStatus): GitHubConnectionStatus {
  clearGitBridgeCache();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(GITHUB_STATUS_EVENT, { detail: status }));
  return status;
}

export async function discoverLocalGitRepos(signal?: AbortSignal, force = false): Promise<GitDiscoverPayload | null> {
  if (!isLocalGitHost()) return null;
  if (!force && discoverUnavailable) return null;
  try {
    const res = await fetch("/api/git/discover", { method: "GET", redirect: "error", cache: "no-store", headers: { Accept: "application/json" }, ...(signal ? { signal } : {}) });
    if (res.status === 404 || res.status === 405 || res.status === 501) { discoverUnavailable = true; return null; }
    if (!res.ok) return null;
    discoverUnavailable = false;
    const raw: unknown = JSON.parse(await res.text());
    if (!isObj(raw) || raw.ok !== true || !Array.isArray(raw.repos)) return null;
    const repos: LocalGitRepo[] = raw.repos.filter(isObj).map((r) => ({
      name: str(r, "name") || "repo",
      branch: str(r, "branch") || "HEAD",
      path: str(r, "path"),
      displayPath: str(r, "displayPath") || str(r, "path"),
      remoteRepo: str(r, "remoteRepo"),
      dirtyCount: typeof r.dirtyCount === "number" && Number.isFinite(r.dirtyCount) ? r.dirtyCount : 0,
      active: r.active === true,
    })).filter((r) => r.path.length > 0);
    return { activePath: str(raw, "activePath"), repos };
  } catch {
    return null;
  }
}

export async function selectLocalGitRepo(repoPath: string): Promise<{ repoName: string; branch: string; activePath: string } | null> {
  try {
    const res = await fetch("/api/git/select", {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ path: repoPath }),
    });
    if (!res.ok) return null;
    const raw: unknown = JSON.parse(await res.text());
    if (!isObj(raw) || raw.ok !== true) return null;
    const detail = { repoName: str(raw, "repoName"), branch: str(raw, "branch"), activePath: str(raw, "activePath") };
    clearGitBridgeCache();
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(GIT_REPO_EVENT, { detail }));
    return detail;
  } catch {
    return null;
  }
}

export async function startGitHubOAuth(opts?: { preferBrowser?: boolean }): Promise<GitHubOAuthStartResult> {
  try {
    const res = await fetch("/api/github/oauth/start", {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ preferBrowser: opts?.preferBrowser === true }),
    });
    if (!res.ok) return null;
    const raw: unknown = JSON.parse(await res.text());
    if (!isObj(raw) || raw.ok !== true) return null;
    const mode = str(raw, "mode");
    if (mode === "connected") {
      const status = toStatus(raw.status);
      return status ? { mode: "connected", status: announceGitHub(status) } : null;
    }
    if (mode === "device") {
      const userCode = str(raw, "userCode"), verificationUri = str(raw, "verificationUri") || "https://github.com/login/device";
      const interval = typeof raw.interval === "number" && raw.interval >= 5 ? raw.interval : 5;
      return userCode ? { mode: "device", userCode, verificationUri, interval } : { mode: "manual" };
    }
    return { mode: "manual" };
  } catch {
    return null;
  }
}

export async function pollGitHubOAuth(): Promise<GitHubOAuthPollResult> {
  try {
    const res = await fetch("/api/github/oauth/poll", { method: "POST", redirect: "error", cache: "no-store", headers: { Accept: "application/json" } });
    if (!res.ok) return { mode: "expired" };
    const raw: unknown = JSON.parse(await res.text());
    if (!isObj(raw) || raw.ok !== true) return { mode: "expired" };
    if (str(raw, "mode") === "connected") {
      const status = toStatus(raw.status);
      return status ? { mode: "connected", status: announceGitHub(status) } : { mode: "expired" };
    }
    return { mode: "pending" };
  } catch {
    return { mode: "expired" };
  }
}
