import type { LiveErrorInfo, LiveKeyConfig, LiveKeySource, LiveStatus } from "./types";

export const DEFAULT_LIVE_STATUS: LiveStatus = {
  available: false,
  provider: "none",
  model: "google/gemini-4-neon-free",
  models: [],
  source: "none",
};

/** `LiveStatus` plus the stateless-proxy marker served by `api/live.ts`. */
export type LiveStatusInfo = LiveStatus & { statelessProxy?: boolean };

export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const GATEWAY_DEFAULT_MODEL = "google/gemini-4-neon-free";
export const OPENAI_DEFAULT_MODEL = "gpt-4.1-mini";

/** A live gateway failure that keeps its machine-readable shape. */
export class LiveStreamError extends Error {
  readonly info: LiveErrorInfo;

  constructor(info: LiveErrorInfo) {
    super(info.message);
    this.name = "LiveStreamError";
    this.info = info;
  }
}

/** Reads `{ error: { type, message } }` preserving both strings verbatim. */
export function parseErrorPayload(raw: string): { type: string; message: string } | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null) return null;
    const error = (parsed as Record<string, unknown>).error;
    if (typeof error === "object" && error !== null) {
      const { type, message } = error as Record<string, unknown>;
      if (typeof message === "string" && message.length > 0) {
        return { type: typeof type === "string" ? type : "live_error", message };
      }
    }
    if (typeof error === "string" && error.length > 0) return { type: "live_error", message: error };
  } catch {
    return null;
  }
  return null;
}

function isSource(value: unknown): value is LiveKeySource {
  return value === "env" || value === "session" || value === "browser" || value === "none";
}

export function toLiveStatus(value: unknown): LiveStatusInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const { available, provider, model, models, source, statelessProxy } = value as Record<string, unknown>;
  if (typeof available !== "boolean" || typeof model !== "string") return null;
  if (provider !== "openui-gateway" && provider !== "openai-compatible" && provider !== "none") return null;
  if (!Array.isArray(models) || !models.every((item) => typeof item === "string")) return null;
  const resolved: LiveKeySource = isSource(source)
    ? source
    : available && provider !== "none"
      ? "env"
      : "none";
  const status: LiveStatusInfo = { available, provider, model, models, source: resolved };
  if (statelessProxy === true) status.statelessProxy = true;
  return status;
}

export function defaultModelFor(provider: LiveKeyConfig["provider"]): string {
  return provider === "openui-gateway" ? GATEWAY_DEFAULT_MODEL : OPENAI_DEFAULT_MODEL;
}

/** Public status for a RAM-only browser key (never includes the key itself). */
export function browserLiveStatus(config: LiveKeyConfig, source: LiveKeySource): LiveStatus {
  const model = config.model?.trim() || defaultModelFor(config.provider);
  return { available: true, provider: config.provider, model, models: [model], source };
}

export async function readHttpError(response: Response): Promise<LiveStreamError> {
  const raw = await response.text().catch(() => "");
  const parsed = parseErrorPayload(raw);
  if (parsed) return new LiveStreamError({ ...parsed, status: response.status });
  const message = raw.trim().length > 0 ? raw.trim() : `Live gateway rejected the request (HTTP ${response.status}).`;
  return new LiveStreamError({ type: "http_error", message, status: response.status });
}

const STATEMENT_LINE = /^\s*(?:\$[A-Za-z_][\w]*|[A-Za-z_][\w]*)\s*=/;

/**
 * Strips OpenUI Gateway (`cloud: true`) envelope markers from a streamed
 * program. The gateway wraps output in `]]>openui:content?...` /
 * `]]>openui:end` markers (optionally inside `<![CDATA[...]]>`), sometimes
 * glued to a statement with no newline — on its own line, at the end of a
 * statement line, or prefixed to the next statement (`]]>openui:endhead = …`).
 * Only the marker token is removed; every following statement is preserved.
 */
export function stripOpenUiEnvelope(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/<!\[CDATA\[/g, "")
    .replace(/\]\]>openui:(?:content|config|context|end)(?:\?[^\s\]]*)?/g, "")
    .replace(/\]\]>openui:[A-Za-z]+(?:\?[^\s\]]*)/g, "")
    .replace(/\]\]>/g, "")
    .replace(/^\s*"(?=\$?[A-Za-z_][\w]*\s*=)/gm, "");
}

/**
 * Extracts pure OpenUI Lang statements from a live model stream, stripping
 * Markdown code fences and any accidental prose before or after the program.
 */
export function extractOpenUiProgram(raw: string): string {
  const normalized = stripOpenUiEnvelope(raw);
  const fenceStart = normalized.indexOf("```");
  let body = normalized;
  if (fenceStart >= 0) {
    const firstBreak = normalized.indexOf("\n", fenceStart + 3);
    if (firstBreak < 0) return "";
    const afterOpen = normalized.slice(firstBreak + 1);
    const fenceEnd = afterOpen.indexOf("```");
    body = fenceEnd >= 0 ? afterOpen.slice(0, fenceEnd) : afterOpen;
  }
  const lines = body.split("\n");
  const start = lines.findIndex((line) => STATEMENT_LINE.test(line));
  if (start < 0) return "";
  const kept: string[] = [];
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("```")) break;
    if (STATEMENT_LINE.test(line)) {
      kept.push(line);
    } else if (i === lines.length - 1 && /^\$?[A-Za-z_][\w]*$/.test(trimmed)) {
      // Partial identifier still streaming on the final line.
      kept.push(line);
    }
  }
  return kept.join("\n");
}
