import type { GoogleService } from "@/engine/googleBridgeClient";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";

export const DEMO_SERVICES = ["gmail", "drive", "calendar"] as const;

export const GOOGLE_TOOLS = [
  { id: "gmail", label: "Gmail", Icon: GmailIcon },
  { id: "drive", label: "Google Drive", Icon: GoogleDriveIcon },
  { id: "calendar", label: "Google Calendar", Icon: GoogleCalendarIcon },
] as const;

export function googleServicePrompt(id: GoogleService, fr: boolean): string {
  if (id === "gmail") return fr ? "Montre ma boîte mail" : "Show my inbox";
  if (id === "drive") return fr ? "Montre mes fichiers sur Drive" : "Show my recent docs on Drive";
  return fr ? "Montre mon agenda" : "Show my calendar";
}

export function resolveGoogleRedirectUri(nativeWebview: boolean): string {
  const rawOrigin = typeof window !== "undefined" ? `${window.location.origin}/` : "/";
  return nativeWebview || rawOrigin.startsWith("tauri://") || /^https?:\/\/tauri\.localhost(?:\/|$)/i.test(rawOrigin)
    ? "http://127.0.0.1:4319/api/google/auth/callback"
    : rawOrigin;
}

export function elementCenter(el?: HTMLElement | null, fallback?: HTMLElement | null): { x: number; y: number } {
  const r = (el ?? fallback)?.getBoundingClientRect();
  return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : { x: 640, y: 120 };
}

export function GoogleTriggerCluster() {
  return (
    <span className="gw-cluster" aria-hidden="true">
      <GoogleDriveIcon size={17} className="gw-icon-drive" />
      <GmailIcon size={20} className="gw-icon-gmail" />
      <GoogleCalendarIcon size={17} className="gw-icon-calendar" />
    </span>
  );
}

export function GoogleGIcon() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54v-3.1H1.25a12 12 0 0 0 0 10.74l4-3.1z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z" />
    </svg>
  );
}
