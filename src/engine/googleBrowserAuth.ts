/**
 * Zero-env-var browser OAuth 2.0 (implicit token popup) for read-only Google Workspace.
 * Only the public OAuth Client ID is stored in localStorage; access tokens live strictly in RAM
 * and are cleared on disconnect or tab close. Zero client secret, zero server/Vercel env required.
 */
import type {
  GoogleCalendarPayload,
  GoogleDrivePayload,
  GoogleGmailPayload,
  GoogleService,
  GoogleStatusPayload,
} from "./googleBridgeClient";

export const GOOGLE_CLIENT_ID_KEY = "forma-google-client-id";
export const GOOGLE_CLIENT_ID_RE = /^[\w.-]{10,}\.apps\.googleusercontent\.com$/;
const SCOPE_MAP: Record<GoogleService, string> = {
  gmail: "https://www.googleapis.com/auth/gmail.readonly",
  drive: "https://www.googleapis.com/auth/drive.metadata.readonly",
  calendar: "https://www.googleapis.com/auth/calendar.readonly",
};
const ALL_SVCS: readonly GoogleService[] = ["gmail", "drive", "calendar"];
const MSG_TYPE = "forma:google-browser-auth";

interface BrowserSession {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly email: string;
  readonly name: string;
  readonly picture: string;
  readonly scopes: readonly GoogleService[];
}

let session: BrowserSession | null = null;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function isValidGoogleClientId(raw: string): boolean {
  return GOOGLE_CLIENT_ID_RE.test(raw.trim());
}

export function getSavedGoogleClientId(): string {
  if (typeof window === "undefined") return "";
  try {
    const raw = (window.localStorage.getItem(GOOGLE_CLIENT_ID_KEY) ?? "").trim();
    return isValidGoogleClientId(raw) ? raw : "";
  } catch { return ""; }
}

export function saveGoogleClientId(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) {
    try { window.localStorage.removeItem(GOOGLE_CLIENT_ID_KEY); } catch { /* ignore */ }
    return "";
  }
  if (!isValidGoogleClientId(clean)) return null;
  try { window.localStorage.setItem(GOOGLE_CLIENT_ID_KEY, clean); } catch { /* ignore */ }
  return clean;
}

export function getBrowserGoogleStatus(): GoogleStatusPayload | null {
  if (!session) return null;
  if (Date.now() >= session.expiresAt) { session = null; return null; }
  return {
    ok: true, readOnly: true, configured: true, connected: true,
    email: session.email, name: session.name, picture: session.picture, scopes: session.scopes,
  };
}

export function clearBrowserGoogleSession(): void {
  const tok = session?.accessToken;
  session = null;
  if (tok && typeof fetch === "function") {
    void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok)}`, { method: "POST" }).catch(() => {});
  }
}

/** Handles OAuth hash callback inside the popup before React mounts. Returns true if handled. */
export function handleGoogleRedirectPopup(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
  if (!hash || (!hash.includes("access_token=") && !hash.includes("error="))) return false;
  const params = new URLSearchParams(hash);
  const accessToken = (params.get("access_token") ?? "").trim();
  const error = (params.get("error") ?? "").trim();
  if (!accessToken && !error) return false;
  const payload = {
    type: MSG_TYPE,
    ok: accessToken.length > 0 && !error,
    accessToken,
    expiresIn: Number(params.get("expires_in") ?? "3600") || 3600,
    scope: params.get("scope") ?? "",
    state: params.get("state") ?? "",
    error,
  };
  try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* ignore */ }
  if (window.opener && typeof window.opener.postMessage === "function") {
    try { window.opener.postMessage(payload, window.location.origin); } catch { /* ignore */ }
    window.close();
    return true;
  }
  return false;
}

function parseScopes(raw: string, fallback: readonly GoogleService[]): GoogleService[] {
  const out: GoogleService[] = [];
  if (raw.includes("gmail.readonly")) out.push("gmail");
  if (raw.includes("drive.metadata.readonly") || raw.includes("drive.readonly")) out.push("drive");
  if (raw.includes("calendar.readonly")) out.push("calendar");
  return out.length > 0 ? out : [...fallback];
}

function randomNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function redirectOrigin(): string {
  return `${window.location.origin}/`;
}

async function googleGet(url: string, token: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      method: "GET", cache: "no-store", ...(signal ? { signal } : {}),
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) { session = null; return null; }
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    return isObj(raw) ? raw : null;
  } catch { return null; }
}

export async function startBrowserGoogleAuth(
  clientId: string,
  services: readonly GoogleService[] = ALL_SVCS,
): Promise<{ readonly ok: boolean; readonly status?: GoogleStatusPayload; readonly error?: string }> {
  const cid = clientId.trim();
  if (!isValidGoogleClientId(cid)) return { ok: false, error: "invalid_client_id" };
  if (typeof window === "undefined") return { ok: false, error: "unavailable" };

  const state = randomNonce();
  const scope = ["openid", "email", "profile", ...services.map((s) => SCOPE_MAP[s])].join(" ");
  const qs = new URLSearchParams({
    client_id: cid, redirect_uri: redirectOrigin(), response_type: "token", scope, state,
    include_granted_scopes: "true", prompt: "select_account consent",
  });
  const w = 520, h = 640;
  const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - w) / 2));
  const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - h) / 2));
  const popup = window.open(`https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`, "forma_google_oauth", `width=${w},height=${h},left=${left},top=${top},popup=yes`);
  if (!popup) return { ok: false, error: "popup_blocked" };
  popup.focus?.();

  const authRes = await new Promise<{ ok: boolean; token: string; expiresIn: number; scope: string; error?: string }>((resolve) => {
    let settled = false;
    const done = (r: { ok: boolean; token: string; expiresIn: number; scope: string; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMsg);
      window.clearInterval(poll);
      window.clearTimeout(timer);
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (!isObj(e.data) || e.data.type !== MSG_TYPE || str(e.data.state) !== state) return;
      done({
        ok: e.data.ok === true && str(e.data.accessToken).length > 0,
        token: str(e.data.accessToken),
        expiresIn: typeof e.data.expiresIn === "number" ? e.data.expiresIn : 3600,
        scope: str(e.data.scope),
        ...(str(e.data.error) ? { error: str(e.data.error) } : {}),
      });
    };
    const poll = window.setInterval(() => { if (popup.closed) done({ ok: false, token: "", expiresIn: 0, scope: "", error: "closed" }); }, 350);
    const timer = window.setTimeout(() => done({ ok: false, token: "", expiresIn: 0, scope: "", error: "timeout" }), 300_000);
    window.addEventListener("message", onMsg);
  });

  if (!authRes.ok || !authRes.token) return { ok: false, error: authRes.error ?? "cancelled" };
  const info = await googleGet("https://www.googleapis.com/oauth2/v2/userinfo", authRes.token);
  if (!info) return { ok: false, error: "userinfo_failed" };
  session = {
    accessToken: authRes.token,
    expiresAt: Date.now() + Math.max(60, authRes.expiresIn - 30) * 1000,
    email: str(info.email).slice(0, 160),
    name: str(info.name).slice(0, 120),
    picture: str(info.picture).slice(0, 320),
    scopes: parseScopes(authRes.scope, services),
  };
  const status = getBrowserGoogleStatus();
  return status ? { ok: true, status } : { ok: false, error: "session_failed" };
}

function driveKind(mime: string): string {
  if (mime === "application/vnd.google-apps.folder") return "folder";
  if (mime === "application/vnd.google-apps.document" || mime.includes("wordprocessing") || mime.includes("msword")) return "doc";
  if (mime === "application/vnd.google-apps.spreadsheet" || mime.includes("spreadsheet") || mime.includes("ms-excel")) return "sheet";
  if (mime === "application/vnd.google-apps.presentation" || mime.includes("presentation") || mime.includes("powerpoint")) return "slide";
  if (mime === "application/pdf") return "pdf";
  return mime.startsWith("image/") ? "image" : "file";
}

export async function fetchBrowserGmail(query = "", signal?: AbortSignal): Promise<GoogleGmailPayload | null> {
  const s = getBrowserGoogleStatus();
  if (!s || !session) return null;
  const tok = session.accessToken, q = query.trim();
  const list = await googleGet(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10${q ? `&q=${encodeURIComponent(q)}` : ""}`, tok, signal);
  if (!list) return null;
  const ids = arr(list.messages).filter(isObj).map((m) => str(m.id)).filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 8);
  const details = await Promise.all(ids.map((id) => googleGet(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Content-Type`, tok, signal)));
  const messages = details.filter((m): m is Record<string, unknown> => m !== null).map((m) => {
    const payload = isObj(m.payload) ? m.payload : {}, headers = arr(payload.headers).filter(isObj);
    const hdr = (n: string): string => str(headers.find((h) => str(h.name).toLowerCase() === n)?.value);
    const labels = arr(m.labelIds).map(str);
    const folder = labels.includes("SENT") ? "sent" : labels.includes("DRAFT") ? "drafts" : labels.includes("SPAM") ? "spam" : labels.includes("TRASH") ? "trash" : labels.includes("INBOX") ? "inbox" : "archive";
    const hasAttachment = labels.includes("HAS_ATTACHMENT") || hdr("content-type").toLowerCase().includes("multipart/mixed") || arr(payload.parts).some((p) => isObj(p) && str(p.filename).length > 0);
    return { id: str(m.id), from: hdr("from"), subject: hdr("subject"), snippet: str(m.snippet), date: hdr("date"), unread: labels.includes("UNREAD"), folder, hasAttachment };
  });
  return { ok: true, readOnly: true, account: { email: s.email, name: s.name }, messages };
}

export async function fetchBrowserDrive(query = "", signal?: AbortSignal): Promise<GoogleDrivePayload | null> {
  const s = getBrowserGoogleStatus();
  if (!s || !session) return null;
  const q = query.trim();
  const filter = q ? `trashed = false and name contains '${q.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : "trashed = false";
  const qs = new URLSearchParams({ pageSize: "14", orderBy: "modifiedTime desc", fields: "files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))", q: filter });
  const data = await googleGet(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, session.accessToken, signal);
  if (!data) return null;
  const files = arr(data.files).filter(isObj).map((f) => {
    const first = arr(f.owners)[0];
    return { id: str(f.id), name: str(f.name), kind: driveKind(str(f.mimeType)), modified: str(f.modifiedTime), url: str(f.webViewLink), owner: isObj(first) ? str(first.displayName) : "" };
  });
  return { ok: true, readOnly: true, account: { email: s.email, name: s.name }, files };
}

export async function fetchBrowserCalendar(day?: string, signal?: AbortSignal): Promise<GoogleCalendarPayload | null> {
  const s = getBrowserGoogleStatus();
  if (!s || !session) return null;
  const rawDay = day?.trim() ?? "";
  const baseMs = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? Date.parse(`${rawDay}T00:00:00Z`) : Date.now();
  const dayMs = Math.floor((Number.isFinite(baseMs) ? baseMs : Date.now()) / 86_400_000) * 86_400_000;
  const timeMin = new Date(dayMs - 86_400_000).toISOString().slice(0, 10) + "T00:00:00Z";
  const timeMax = new Date(dayMs + 6 * 86_400_000).toISOString().slice(0, 10) + "T23:59:59Z";
  const qs = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "16", timeMin, timeMax });
  const data = await googleGet(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${qs.toString()}`, session.accessToken, signal);
  if (!data) return null;
  const events = arr(data.items).filter(isObj).filter((e) => str(e.status) !== "cancelled").map((e) => {
    const st = isObj(e.start) ? e.start : {}, en = isObj(e.end) ? e.end : {}, stDt = str(st.dateTime), allDay = stDt.length === 0;
    return { id: str(e.id), title: str(e.summary), start: allDay ? str(st.date) : stDt, end: allDay ? str(en.date) : str(en.dateTime), allDay, location: str(e.location), htmlLink: str(e.htmlLink) };
  });
  return { ok: true, readOnly: true, account: { email: s.email, name: s.name }, events };
}
