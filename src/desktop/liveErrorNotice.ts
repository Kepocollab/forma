/* Clear live-provider error classification, fallback cards, and toast notifications. */
import { buildFallbackProgram } from "@/engine/outilsCatalog";
import { LiveStreamError } from "@/engine/liveShared";
import type { LiveErrorInfo } from "@/engine/types";
import type { FormaToastData } from "@/components/studio/FormaToast";

export const LIVE_ERROR_EVENT = "forma:live-error";
export const OPEN_LIVE_SETTINGS_EVENT = "forma:open-live-settings";

export type LiveErrorKind = "quota" | "auth" | "provider";

const QUOTA_TYPE_RE = /^(?:promotion_blocked|rate_limited|limit_exceeded|insufficient_quota|quota_exceeded)$/i;
const QUOTA_MSG_RE = /\b429\b|promotion_blocked|free-model requests|quota|rate[_ -]?limit|daily[_ -]?limit|too[_ -]?many[_ -]?requests|insufficient[_ -]?credits/i;
const AUTH_TYPE_RE = /^(?:byok_key_rejected|invalid_api_key|authentication_error|permission_error|missing_api_key)$/i;
const PROVIDER_TYPE_RE = /^(?:timeout|upstream_error|upstream_timeout|upstream_format|stream_error|stream_interrupted|empty_stream|empty_response|live_error|http_error)$/i;

export function toLiveErrorInfo(error: unknown): LiveErrorInfo | null {
  if (error instanceof LiveStreamError) return error.info;
  if (typeof error === "object" && error !== null) {
    const rec = error as Record<string, unknown>;
    if (typeof rec.type === "string" && typeof rec.message === "string") {
      const status = typeof rec.status === "number" ? rec.status : undefined;
      return status !== undefined ? { type: rec.type, message: rec.message, status } : { type: rec.type, message: rec.message };
    }
  }
  return null;
}

/** Classifies explicit `/api/live` HTTP or in-stream SSE `event: error` failures; returns null for plain offline disconnects. */
export function classifyLiveError(error: unknown): LiveErrorKind | null {
  const info = toLiveErrorInfo(error);
  if (!info) return null;
  if (info.status === 429 || QUOTA_TYPE_RE.test(info.type) || QUOTA_MSG_RE.test(info.message)) return "quota";
  if (info.status === 401 || info.status === 403 || AUTH_TYPE_RE.test(info.type)) return "auth";
  if ((info.status !== undefined && info.status >= 500) || PROVIDER_TYPE_RE.test(info.type)) return "provider";
  return null;
}

/** Builds a clean `OutilFallback` OpenUI card for HTTP and SSE `event: error` failures instead of masking them as static templates. */
export function formatLiveErrorFallback(error: unknown, lang: "fr" | "en"): string | null {
  const info = toLiveErrorInfo(error);
  const kind = classifyLiveError(info);
  if (!info || !kind) return null;
  const fr = lang === "fr";
  const code = info.status ? ` (${info.status})` : "";
  if (kind === "quota") {
    return buildFallbackProgram(
      fr ? "Quota IA atteint (429)" : "AI quota reached (429)",
      fr ? "Limite quotidienne atteinte. Ajoute une clé API dans Réglages ou réessaie." : "Daily AI quota reached. Add an API key in Settings or retry.",
      lang,
    );
  }
  if (kind === "auth") {
    return buildFallbackProgram(
      fr ? `Clé refusée${code}` : `Key rejected${code}`,
      fr ? "Vérifie ou ajoute ta clé API dans Réglages puis réessaie." : "Check or add your API key in Settings, then retry.",
      lang,
    );
  }
  const cleanMsg = info.message.trim().slice(0, 180);
  const note = cleanMsg && !/^\{/.test(cleanMsg)
    ? cleanMsg
    : fr ? "Le fournisseur IA a renvoyé une erreur. Réessaie ou change de clé dans Réglages." : "The AI provider returned an error. Retry or switch key in Settings.";
  return buildFallbackProgram(fr ? `Service IA indisponible${code}` : `AI service unavailable${code}`, note, lang);
}

/** Concise one-line toast message explaining degraded local mode or inviting a key in Settings. */
export function liveErrorToastMessage(error: unknown, lang: "fr" | "en", degradedLocal: boolean): string | null {
  const kind = classifyLiveError(error);
  if (!kind) return null;
  const fr = lang === "fr";
  if (kind === "quota") {
    return degradedLocal
      ? (fr ? "Quota IA atteint (429) — mode local actif. Ajoute une clé dans Réglages." : "AI quota reached (429) — local mode active. Add a key in Settings.")
      : (fr ? "Quota IA atteint (429) — ajoute une clé dans Réglages." : "AI quota reached (429) — add a key in Settings.");
  }
  if (kind === "auth") {
    return degradedLocal
      ? (fr ? "Clé IA refusée — mode local actif. Vérifie Réglages." : "AI key rejected — local mode active. Check Settings.")
      : (fr ? "Clé IA refusée — vérifie ta clé dans Réglages." : "AI key rejected — check your key in Settings.");
  }
  return degradedLocal
    ? (fr ? "IA indisponible — mode local actif. Ajoute une clé dans Réglages." : "AI unavailable — local mode active. Add a key in Settings.")
    : (fr ? "Erreur du fournisseur IA — réessaie ou ouvre Réglages." : "AI provider error — retry or open Settings.");
}

export function openLiveSettings(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_LIVE_SETTINGS_EVENT));
}

export function notifyLiveError(error: unknown, lang: "fr" | "en", degradedLocal = false): boolean {
  const message = liveErrorToastMessage(error, lang, degradedLocal);
  if (!message || typeof window === "undefined") return false;
  window.dispatchEvent(new CustomEvent(LIVE_ERROR_EVENT, { detail: { message, lang, degradedLocal } }));
  return true;
}

export function makeLiveErrorToastData(message: string, lang: "fr" | "en"): FormaToastData {
  return {
    id: Date.now(),
    message,
    tone: "warn",
    durationMs: 7500,
    actionLabel: lang === "fr" ? "Réglages" : "Settings",
    onAction: openLiveSettings,
  };
}
