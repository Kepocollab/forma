import { buildMetrics } from "./metrics";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream } from "./sse";
import { appendPayload, type StreamedProgram } from "./streamClient";
import { abortError, countLines, fetchWithTimeout, hasUsableProgram, now } from "./transport";
import type { EngineSource, LiveErrorInfo, LiveStatus } from "./types";

export const DEFAULT_LIVE_STATUS: LiveStatus = { available: false, provider: "none", model: "openai/gpt-4.1-mini", models: [] };

const LIVE_SCENARIO_ID = "live";
const LIVE_CONNECT_TIMEOUT_MS = 15000;
const HEADER_TITLE = /SurfaceHeader\(\s*"((?:[^"\\]|\\.)*)"/;
const FENCE = /^\s*```[a-zA-Z0-9_-]*\r?\n|\r?\n```\s*$/g;

/** A live gateway failure that keeps its machine-readable shape. */
export class LiveStreamError extends Error {
  readonly info: LiveErrorInfo;

  constructor(info: LiveErrorInfo) {
    super(info.message);
    this.name = "LiveStreamError";
    this.info = info;
  }
}

type LiveChunkHandler = (fullCode: string, lines: number, engine: EngineSource, ttfcMs: number | null) => void;

/** Reads `{ error: { type, message } }` preserving both strings verbatim. */
function parseErrorPayload(raw: string): { type: string; message: string } | null {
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

function toLiveStatus(value: unknown): LiveStatus | null {
  if (typeof value !== "object" || value === null) return null;
  const { available, provider, model, models } = value as Record<string, unknown>;
  if (typeof available !== "boolean" || typeof model !== "string") return null;
  if (provider !== "openui-gateway" && provider !== "openai-compatible" && provider !== "none") return null;
  if (!Array.isArray(models) || !models.every((item) => typeof item === "string")) return null;
  return { available, provider, model, models };
}

/** Safe health probe; any failure or malformed shape reports unavailable. */
export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatus> {
  if (signal?.aborted) return DEFAULT_LIVE_STATUS;
  try {
    const fallback = new AbortController().signal;
    const response = await fetchWithTimeout("/api/live/status", { method: "GET" }, signal ?? fallback);
    if (!response.ok) return DEFAULT_LIVE_STATUS;
    return toLiveStatus(await response.json()) ?? DEFAULT_LIVE_STATUS;
  } catch {
    return DEFAULT_LIVE_STATUS;
  }
}

/** First SurfaceHeader title, else a trimmed slice of the prompt. */
export function extractTitleFromOpenUi(code: string, fallbackPrompt: string): string {
  const match = HEADER_TITLE.exec(code);
  if (match?.[1]) return match[1].replace(/\\"/g, '"');
  const fallback = fallbackPrompt.trim().replace(/\s+/g, " ");
  if (fallback.length === 0) return "Live surface";
  return fallback.length <= 48 ? fallback : `${fallback.slice(0, 47).trimEnd()}…`;
}

async function postLiveRequest(prompt: string, currentCode: string | undefined, model: string | undefined, signal: AbortSignal): Promise<Response> {
  try {
    return await fetchWithTimeout("/api/live", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ prompt, currentCode: currentCode ?? null, model: model ?? null }),
    }, signal, LIVE_CONNECT_TIMEOUT_MS);
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (isAbortError(error)) throw new LiveStreamError({ type: "timeout", message: "The live gateway did not respond in time." });
    throw new LiveStreamError({ type: "network_error", message: "Could not reach the live gateway." });
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

async function readHttpError(response: Response): Promise<LiveStreamError> {
  const raw = await response.text().catch(() => "");
  const parsed = parseErrorPayload(raw);
  if (parsed) return new LiveStreamError({ ...parsed, status: response.status });
  const message = raw.trim().length > 0 ? raw.trim() : `Live gateway rejected the request (HTTP ${response.status}).`;
  return new LiveStreamError({ type: "http_error", message, status: response.status });
}

/**
 * Streams one program from `/api/live`, forwarding accumulated OpenUI Lang on
 * every usable chunk and mapping every failure to a `LiveStreamError`.
 */
export async function streamLiveOpenUi(options: {
  prompt: string;
  currentCode?: string;
  model?: string;
  signal: AbortSignal;
  onChunk: LiveChunkHandler;
  onMeta?: (meta: { scenarioId: string; title: string; engine: EngineSource }) => void;
}): Promise<StreamedProgram> {
  const startedAt = now();
  const response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal);
  if (!response.ok) throw await readHttpError(response);
  if (!response.body) throw new LiveStreamError({ type: "empty_response", message: "The live gateway returned no stream." });

  let raw = "";
  let cleaned = "";
  let ttfcMs: number | null = null;
  let metaTitle: string | null = null;
  const announce = (title: string): void => {
    if (metaTitle === title) return;
    metaTitle = title;
    options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" });
  };

  try {
    await readSseStream(response.body, (frame) => {
      if (isDoneFrame(frame)) return;
      const message = readFrameError(frame);
      if (message !== null) throw new LiveStreamError(parseErrorPayload(frame.data) ?? { type: "stream_error", message });
      const payload = parseSseFrame(frame);
      raw = appendPayload(raw, payload.delta, payload.full, payload.lineMode);
      cleaned = raw.replace(FENCE, "");
      if (!hasUsableProgram(cleaned)) return;
      if (ttfcMs === null) {
        ttfcMs = Math.round(now() - startedAt);
        announce(extractTitleFromOpenUi(cleaned, options.prompt));
      }
      options.onChunk(cleaned, countLines(cleaned), "live-gateway", ttfcMs);
    }, options.signal);
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (error instanceof LiveStreamError) throw error;
    throw new LiveStreamError({
      type: isAbortError(error) ? "timeout" : "stream_error",
      message: isAbortError(error) ? "The live stream stalled." : "The live stream failed.",
    });
  }

  if (!hasUsableProgram(cleaned)) {
    throw new LiveStreamError({ type: "empty_stream", message: "The live model returned no usable OpenUI program." });
  }
  const code = cleaned.trimEnd();
  const title = extractTitleFromOpenUi(code, options.prompt);
  announce(title);
  return { code, metrics: buildMetrics("live-gateway", code, ttfcMs, startedAt), title, scenarioId: LIVE_SCENARIO_ID };
}
