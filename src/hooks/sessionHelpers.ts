import type { ActionEvent } from "@openuidev/react-lang";
import { applyMatrixOverridesToCode } from "./matrixStateCode";

export type FormaActionEvent = Omit<ActionEvent, "type" | "params" | "humanFriendlyMessage"> & {
  readonly type: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly humanFriendlyMessage?: string;
};

export interface PatchSurfacePayload {
  readonly patchId: string;
  readonly label?: string;
  readonly instruction?: string;
}

export interface ContinueConversationPayload {
  readonly prompt: string;
  readonly context?: unknown;
}

export interface ActionHandlers {
  readonly lang?: "fr" | "en";
  readonly notify?: (message: string) => void;
  readonly openUrl?: (url: string) => void;
  readonly patchSurface?: (payload: PatchSurfacePayload) => void;
  readonly continueConversation?: (payload: ContinueConversationPayload) => void;
}

function readStringParam(params: Readonly<Record<string, unknown>> | undefined, key: string): string {
  const raw = params?.[key];
  return typeof raw === "string" ? raw.trim() : "";
}

function isSafeHttpUrl(url: string): boolean {
  if (!url.startsWith("https://") && !url.startsWith("http://")) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function dispatchAction(event: FormaActionEvent, handlers: ActionHandlers): void {
  const fr = handlers.lang ? handlers.lang === "fr" : isFrenchLanguageSelected();
  if (event.type === "CopySummary") {
    const title = readStringParam(event.params, "title");
    const body = readStringParam(event.params, "body");
    const text = title ? (body ? `${title}: ${body}` : title) : body;
    if (!text) return;
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      handlers.notify?.(fr ? "Copie impossible." : "Copy unavailable.");
      return;
    }
    try {
      void Promise.resolve(clipboard.writeText(text)).then(
        () => handlers.notify?.(fr ? "Résumé copié." : "Summary copied."),
        () => handlers.notify?.(fr ? "Copie impossible." : "Copy failed."),
      );
    } catch {
      handlers.notify?.(fr ? "Copie impossible." : "Copy failed.");
    }
    return;
  }
  if (event.type === "open_url") {
    const url = readStringParam(event.params, "url");
    if (!isSafeHttpUrl(url)) return;
    if (handlers.openUrl) handlers.openUrl(url);
    else if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  if (event.type === "PatchSurface") {
    const patchId = readStringParam(event.params, "patchId");
    if (!patchId) return;
    const label = readStringParam(event.params, "label") || undefined;
    const instruction = readStringParam(event.params, "instruction") || undefined;
    handlers.patchSurface?.({
      patchId,
      ...(label ? { label } : {}),
      ...(instruction ? { instruction } : {}),
    });
    return;
  }
  if (event.type === "continue_conversation") {
    const human = typeof event.humanFriendlyMessage === "string" ? event.humanFriendlyMessage.trim() : "";
    const prompt = (human || readStringParam(event.params, "message")).trim();
    if (!prompt) return;
    const context = event.params?.context;
    handlers.continueConversation?.({
      prompt,
      ...(context !== undefined ? { context } : {}),
    });
  }
}

export function applyStateOverridesToCode(
  code: string,
  overrides: Record<string, unknown> | undefined,
  opts?: { readonly includeMatrixBoard?: boolean },
): string {
  if (!overrides) return code;
  const entries = Object.entries(overrides).map(([rawKey, raw]) => {
    const key = rawKey.startsWith("$") ? rawKey : `$${rawKey}`;
    return [key, raw, rawKey.startsWith("$")] as const;
  }).filter(([key, , hadDollar]) => /^\$[a-zA-Z_]\w*$/.test(key) && (hadDollar || new RegExp(`\\${key}\\b`).test(code)));
  let next = code;
  const missing: string[] = [];
  for (const [key, raw] of entries) {
    // User-written correspondence lives only in the local store, never in the inspector or model prompt.
    if (key === "$quoteReply" || key.startsWith("$ledger")) continue;
    const value = typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw
      ? (raw as { value: unknown }).value
      : raw;
    let literal: string | null = null;
    if (typeof value === "number" && Number.isFinite(value)) literal = String(value);
    else if (typeof value === "boolean") literal = value ? "true" : "false";
    else if (typeof value === "string") literal = JSON.stringify(value);
    if (literal === null) continue;
    const escaped = key.replace("$", "\\$");
    const rx = new RegExp(`^${escaped}\\s*=\\s*[^\\n]+$`, "m");
    if (rx.test(next)) next = next.replace(rx, () => `${key} = ${literal}`);
    else if (new RegExp(`${escaped}\\b`).test(next)) missing.push(`${key} = ${literal}`);
  }
  if (missing.length > 0) {
    const lines = next.split("\n");
    const rootIdx = lines.findIndex((line) => /^\s*root\s*=/.test(line));
    lines.splice(rootIdx >= 0 ? rootIdx + 1 : 0, 0, ...missing);
    next = lines.join("\n");
  }
  return opts?.includeMatrixBoard === false ? next : applyMatrixOverridesToCode(next, overrides);
}

export function readSavedLiveModel(): string | null {
  try { return typeof localStorage !== "undefined" ? localStorage.getItem("forma-live-model") : null; } catch { return null; }
}

export function saveLiveModelChoice(model: string): void {
  try { localStorage.setItem("forma-live-model", model); } catch { /* ignore */ }
}

export function isFrenchLanguageSelected(): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("forma-language");
      if (saved === "fr") return true;
      if (saved === "en") return false;
    }
  } catch { /* ignore */ }
  return typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language.toLowerCase().startsWith("fr");
}
