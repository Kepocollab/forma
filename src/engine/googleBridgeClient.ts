/**
 * Browser-side client for Forma's strict read-only Google Workspace OAuth bridge.
 * Targets `/api/google/*`, caches GET payloads for 15s, syncs connector links,
 * and broadcasts `forma:google-status-changed` across open widgets.
 */
import { isLinked, link, unlink } from "@/connectors/demo/links";

export type GoogleService = "gmail" | "drive" | "calendar";
export const ALL_GOOGLE_SERVICES: readonly GoogleService[] = ["gmail", "drive", "calendar"];
export const GOOGLE_STATUS_EVENT = "forma:google-status-changed";

export interface GoogleStatusPayload {
  readonly ok: true; readonly readOnly: true; readonly configured: boolean; readonly connected: boolean;
  readonly email: string; readonly name: string; readonly picture: string; readonly scopes: readonly GoogleService[];
}
export interface GoogleAuthStartPayload {
  readonly ok: true; readonly readOnly: true; readonly configured: boolean;
  readonly authUrl?: string; readonly error?: string;
}
export interface GoogleAccountRef { readonly email: string; readonly name: string; }
export interface GoogleGmailMessage {
  readonly id: string; readonly from: string; readonly subject: string; readonly snippet: string;
  readonly date: string; readonly unread: boolean; readonly folder: string; readonly hasAttachment: boolean;
}
export interface GoogleGmailPayload {
  readonly ok: true; readonly readOnly: true; readonly account: GoogleAccountRef;
  readonly messages: readonly GoogleGmailMessage[];
}
export interface GoogleDriveFile {
  readonly id: string; readonly name: string; readonly kind: string;
  readonly modified: string; readonly url: string; readonly owner: string;
}
export interface GoogleDrivePayload {
  readonly ok: true; readonly readOnly: true; readonly account: GoogleAccountRef;
  readonly files: readonly GoogleDriveFile[];
}
export interface GoogleCalendarEvent {
  readonly id: string; readonly title: string; readonly start: string; readonly end: string;
  readonly allDay: boolean; readonly location: string; readonly htmlLink: string;
}
export interface GoogleCalendarPayload {
  readonly ok: true; readonly readOnly: true; readonly account: GoogleAccountRef;
  readonly events: readonly GoogleCalendarEvent[];
}

const CACHE_TTL_MS = 15_000;
const MAX_CACHE = 32;
const dataCache = new Map<string, { readonly at: number; readonly payload: unknown }>();
let statusCache: { readonly at: number; readonly value: GoogleStatusPayload } | null = null;
let statusInFlight: Promise<GoogleStatusPayload | null> | null = null;

function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
function str(v: unknown): string { return typeof v === "string" ? v : ""; }
function isGoogleService(v: unknown): v is GoogleService { return v === "gmail" || v === "drive" || v === "calendar"; }

export function safeGoogleUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  try { const u = new URL(raw.trim()); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
}

export function clearGoogleBridgeCache(): void { dataCache.clear(); }

export function syncGoogleLinks(status: GoogleStatusPayload): void {
  if (typeof window === "undefined") return;
  for (const svc of ALL_GOOGLE_SERVICES) {
    const active = status.connected && status.scopes.includes(svc);
    if (active && !isLinked(svc)) link(svc);
    else if (!active && isLinked(svc)) unlink(svc);
  }
}

export function announceGoogleStatus(status: GoogleStatusPayload | null): GoogleStatusPayload | null {
  clearGoogleBridgeCache();
  statusCache = status === null ? null : { at: Date.now(), value: status };
  if (status !== null) {
    syncGoogleLinks(status);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(GOOGLE_STATUS_EVENT, { detail: status }));
  }
  return status;
}

function toStatus(raw: unknown): GoogleStatusPayload | null {
  if (!isRecord(raw) || raw.ok !== true || raw.readOnly !== true) return null;
  const scopes = Array.isArray(raw.scopes) ? raw.scopes.filter(isGoogleService) : [];
  return {
    ok: true, readOnly: true, configured: raw.configured === true, connected: raw.connected === true,
    email: str(raw.email), name: str(raw.name), picture: str(raw.picture), scopes,
  };
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  try {
    const res = await fetch(url, {
      redirect: "error", cache: "no-store", credentials: "same-origin", ...init,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
    if (!res.ok) return null;
    const raw = await res.text();
    return raw.length > 0 ? (JSON.parse(raw) as unknown) : null;
  } catch { return null; }
}

async function fetchCached<T extends { readonly ok: true; readonly readOnly: true }>(url: string, signal?: AbortSignal): Promise<T | null> {
  const hit = dataCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.payload as T;
  const parsed = await fetchJson(url, { method: "GET", ...(signal ? { signal } : {}) });
  if (!isRecord(parsed) || parsed.ok !== true || parsed.readOnly !== true) return null;
  if (!dataCache.has(url) && dataCache.size >= MAX_CACHE) {
    const first = dataCache.keys().next().value;
    if (first !== undefined) dataCache.delete(first);
  }
  dataCache.set(url, { at: Date.now(), payload: parsed });
  return parsed as unknown as T;
}

export async function fetchGoogleStatus(signal?: AbortSignal, force = false): Promise<GoogleStatusPayload | null> {
  if (!force && statusCache && Date.now() - statusCache.at < CACHE_TTL_MS) return statusCache.value;
  if (!force && signal === undefined && statusInFlight) return statusInFlight;
  const load = (async (): Promise<GoogleStatusPayload | null> => {
    const status = toStatus(await fetchJson("/api/google/status", { method: "GET", ...(signal ? { signal } : {}) }));
    if (status) { statusCache = { at: Date.now(), value: status }; syncGoogleLinks(status); }
    return status;
  })();
  if (signal !== undefined) return load;
  statusInFlight = load;
  try { return await load; } finally { if (statusInFlight === load) statusInFlight = null; }
}

export function subscribeGoogleScope(svc: GoogleService, onChange: (connected: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let alive = true;
  const ac = new AbortController();
  const apply = (s: GoogleStatusPayload | null) => { if (alive && s) onChange(s.connected && s.scopes.includes(svc)); };
  void fetchGoogleStatus(ac.signal).then(apply);
  const onSt = (e: Event) => {
    const d = (e as CustomEvent<GoogleStatusPayload>).detail;
    if (d) apply(d); else void fetchGoogleStatus(undefined, true).then(apply);
  };
  window.addEventListener(GOOGLE_STATUS_EVENT, onSt);
  return () => { alive = false; ac.abort(); window.removeEventListener(GOOGLE_STATUS_EVENT, onSt); };
}

export async function startGoogleAuth(services: readonly GoogleService[] = ALL_GOOGLE_SERVICES): Promise<GoogleAuthStartPayload | null> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const raw = await fetchJson("/api/google/auth/start", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ services, origin }),
  });
  if (!isRecord(raw) || raw.ok !== true || raw.readOnly !== true) return null;
  return {
    ok: true, readOnly: true, configured: raw.configured === true,
    ...(typeof raw.authUrl === "string" ? { authUrl: raw.authUrl } : {}),
    ...(typeof raw.error === "string" ? { error: raw.error } : {}),
  };
}

export async function disconnectGoogle(): Promise<GoogleStatusPayload | null> {
  return announceGoogleStatus(toStatus(await fetchJson("/api/google/disconnect", { method: "POST" })));
}

export function openGoogleAuthPopup(authUrl: string): Promise<{ readonly ok: boolean; readonly error?: string }> {
  return new Promise((resolve) => {
    const safe = safeGoogleUrl(authUrl);
    if (!safe || typeof window === "undefined") { resolve({ ok: false, error: "invalid_url" }); return; }
    const w = 520, h = 640;
    const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - w) / 2));
    const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - h) / 2));
    const popup = window.open(safe, "forma_google_oauth", `width=${w},height=${h},left=${left},top=${top},popup=yes`);
    if (!popup) { resolve({ ok: false, error: "popup_blocked" }); return; }
    popup.focus?.();
    let settled = false;
    const finish = (res: { readonly ok: boolean; readonly error?: string }) => {
      if (settled) return;
      settled = true; window.removeEventListener("message", onMsg); window.clearInterval(poll); window.clearTimeout(timer); resolve(res);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.source !== popup && e.origin !== window.location.origin) return;
      if (!isRecord(e.data) || e.data.type !== "forma:google-auth") return;
      finish({ ok: e.data.ok === true, ...(typeof e.data.error === "string" ? { error: e.data.error } : {}) });
    };
    const poll = window.setInterval(() => { if (popup.closed) finish({ ok: true }); }, 350);
    const timer = window.setTimeout(() => finish({ ok: false, error: "timeout" }), 300_000);
    window.addEventListener("message", onMsg);
  });
}

export async function fetchGoogleGmail(query = "", signal?: AbortSignal): Promise<GoogleGmailPayload | null> {
  const q = query.trim();
  return fetchCached<GoogleGmailPayload>(q ? `/api/google/gmail?q=${encodeURIComponent(q)}` : "/api/google/gmail", signal);
}
export async function fetchGoogleDrive(query = "", signal?: AbortSignal): Promise<GoogleDrivePayload | null> {
  const q = query.trim();
  return fetchCached<GoogleDrivePayload>(q ? `/api/google/drive?q=${encodeURIComponent(q)}` : "/api/google/drive", signal);
}
export async function fetchGoogleCalendar(day?: string, signal?: AbortSignal): Promise<GoogleCalendarPayload | null> {
  const d = day?.trim() ?? "";
  return fetchCached<GoogleCalendarPayload>(d ? `/api/google/calendar?day=${encodeURIComponent(d)}` : "/api/google/calendar", signal);
}
