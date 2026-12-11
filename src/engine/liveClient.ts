import { streamBrowserCompletion } from "./browserLive";
import { buildMetrics } from "./metrics";
import { DEFAULT_LIVE_STATUS, LiveStreamError, browserLiveStatus, extractOpenUiProgram, parseErrorPayload, readHttpError, toLiveStatus, type LiveStatusInfo } from "./liveShared";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream } from "./sse";
import { appendPayload, type StreamedProgram } from "./streamClient";
import { abortError, countLines, fetchWithTimeout, hasUsableProgram, markBackendProbe, now } from "./transport";
import type { EngineSource, LiveKeyConfig } from "./types";

export { DEFAULT_LIVE_STATUS, LiveStreamError };
export type { LiveKeyConfig, LiveStatusInfo };

const LIVE_SCENARIO_ID = "live";
const LIVE_CONNECT_TIMEOUT_MS = 15000;
const CONFIG_TIMEOUT_MS = 2500;
const HEADER_TITLE = /SurfaceHeader\(\s*"((?:[^"\\]|\\.)*)"/;

/**
 * One-click BYOK key for the static web demo. Kept strictly in page RAM:
 * never localStorage, never sessionStorage, never logged, never serialized.
 */
let browserSessionKey: LiveKeyConfig | null = null;

export function hasSessionLiveKey(): boolean { return browserSessionKey !== null; }

export interface LiveStreamOptions {
  prompt: string;
  currentCode?: string;
  model?: string;
  signal: AbortSignal;
  onChunk: LiveChunkHandler;
  onMeta?: (meta: { scenarioId: string; title: string; engine: EngineSource }) => void;
}

type LiveChunkHandler = (fullCode: string, lines: number, engine: EngineSource, ttfcMs: number | null) => void;

function configSignal(): AbortSignal { return new AbortController().signal; }
function isStaticDeployStatus(status: number): boolean { return status === 404 || status === 405 || status === 501; }
function parseJson(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

/**
 * Stores the key in Rust RAM when the local server is reachable, otherwise in
 * this tab's memory so a static Vercel / GitHub Pages demo still streams.
 */
export async function configureLiveKey(config: LiveKeyConfig): Promise<LiveStatusInfo> {
  const apiKey = config.apiKey.trim();
  if (apiKey.length === 0) throw new Error("An API key is required.");
  const safeConfig: LiveKeyConfig = { apiKey, provider: config.provider, ...(config.baseUrl?.trim() ? { baseUrl: config.baseUrl.trim() } : {}), ...(config.model?.trim() ? { model: config.model.trim() } : {}) };

  try {
    const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(safeConfig) };
    const response = await fetchWithTimeout("/api/live/config", init, configSignal(), CONFIG_TIMEOUT_MS);
    const raw = await response.text().catch(() => "");
    const parsed = toLiveStatus(parseJson(raw));
    if (response.ok && parsed) {
      browserSessionKey = null;
      markBackendProbe(true);
      return { ...parsed, source: "session" };
    }
    const error = parseErrorPayload(raw);
    if (error && !isStaticDeployStatus(response.status)) {
      markBackendProbe(true);
      throw new LiveStreamError({ ...error, status: response.status });
    }
  } catch (error) {
    if (error instanceof LiveStreamError) throw error;
  }

  browserSessionKey = safeConfig;
  markBackendProbe(false);
  return browserLiveStatus(safeConfig, "browser");
}

/** Forgets the session key in both places and reports fresh public status. */
export async function clearLiveKey(): Promise<LiveStatusInfo> {
  browserSessionKey = null;
  try {
    const response = await fetchWithTimeout("/api/live/config", { method: "DELETE", headers: { Accept: "application/json" } }, configSignal(), CONFIG_TIMEOUT_MS);
    if (response.ok) {
      const parsed = toLiveStatus(await response.json().catch(() => null));
      if (parsed) return parsed;
    }
  } catch {
    // Static deploy: no server to clear, the RAM key is already gone.
  }
  return fetchLiveStatus();
}

async function probeLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  if (signal?.aborted) return DEFAULT_LIVE_STATUS;
  try {
    const fallback = new AbortController().signal;
    const response = await fetchWithTimeout("/api/live/status", { method: "GET" }, signal ?? fallback);
    if (!response.ok) { markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
    const parsed: LiveStatusInfo = toLiveStatus(await response.json()) ?? DEFAULT_LIVE_STATUS;
    // A stateless proxy proves live streaming exists, not a Rust backend.
    markBackendProbe(parsed.statelessProxy !== true);
    return parsed;
  } catch { markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
}

/** Safe health probe; falls back to the RAM browser key when Rust is absent. */
export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  const status = await probeLiveStatus(signal);
  if (browserSessionKey !== null && !status.available) {
    const browser = browserLiveStatus(browserSessionKey, "browser");
    return status.statelessProxy === true ? { ...browser, statelessProxy: true } : browser;
  }
  return status;
}

/** First SurfaceHeader title, else a trimmed slice of the prompt. */
export function extractTitleFromOpenUi(code: string, fallbackPrompt: string): string {
  const match = HEADER_TITLE.exec(code);
  if (match?.[1]) return match[1].replace(/\\"/g, '"');
  const fallback = fallbackPrompt.trim().replace(/\s+/g, " ");
  if (fallback.length === 0) return "Live surface";
  return fallback.length <= 48 ? fallback : `${fallback.slice(0, 47).trimEnd()}…`;
}

async function postLiveRequest(prompt: string, currentCode: string | undefined, model: string | undefined, signal: AbortSignal, byok?: LiveKeyConfig | null): Promise<Response> {
  try {
    const body = { prompt, currentCode: currentCode ?? null, model: model ?? null, ...(byok ? { byok } : {}) };
    const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) };
    const response = await fetchWithTimeout("/api/live", init, signal, LIVE_CONNECT_TIMEOUT_MS);
    if (!isStaticDeployStatus(response.status)) markBackendProbe(true);
    return response;
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (isAbortError(error)) throw new LiveStreamError({ type: "timeout", message: "The live gateway did not respond in time." });
    throw new LiveStreamError({ type: "network_error", message: "Could not reach the live gateway." });
  }
}

function isHtmlResponse(response: Response): boolean { return response.headers.get("content-type")?.toLowerCase().includes("text/html") === true; }
function isAbortError(error: unknown): boolean { return error instanceof Error && error.name === "AbortError"; }

/** Browser-only direct provider stream, reusing the live title contract. */
async function streamBrowserProgram(config: LiveKeyConfig, options: LiveStreamOptions): Promise<StreamedProgram> {
  const startedAt = now();
  let announced: string | null = null;
  const announce = (code: string): string => {
    const title = extractTitleFromOpenUi(code, options.prompt);
    if (announced !== title) {
      announced = title;
      options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" });
    }
    return title;
  };

  const result = await streamBrowserCompletion({
    config,
    prompt: options.prompt,
    currentCode: options.currentCode,
    signal: options.signal,
    onCode: (code, ttfcMs) => {
      announce(code);
      options.onChunk(code, countLines(code), "live-gateway", ttfcMs);
    },
  });
  const title = announce(result.code);
  return {
    code: result.code,
    metrics: buildMetrics("live-gateway", result.code, result.ttfcMs, startedAt),
    title,
    scenarioId: LIVE_SCENARIO_ID,
  };
}

/** Consumes one Forma SSE response (Rust bridge or stateless proxy). */
async function consumeLiveSse(response: Response, options: LiveStreamOptions, startedAt: number): Promise<StreamedProgram> {
  if (!response.body) throw new LiveStreamError({ type: "empty_response", message: "The live gateway returned no stream." });
  const body = response.body;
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
    await readSseStream(body, (frame) => {
      if (isDoneFrame(frame)) return;
      const message = readFrameError(frame);
      if (message !== null) throw new LiveStreamError(parseErrorPayload(frame.data) ?? { type: "stream_error", message });
      const payload = parseSseFrame(frame);
      raw = appendPayload(raw, payload.delta, payload.full, payload.lineMode);
      cleaned = extractOpenUiProgram(raw);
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
    const aborted = isAbortError(error);
    throw new LiveStreamError({ type: aborted ? "timeout" : "stream_error", message: aborted ? "The live stream stalled." : "The live stream failed." });
  }

  if (!hasUsableProgram(cleaned)) {
    throw new LiveStreamError({ type: "empty_stream", message: "The live model returned no usable OpenUI program." });
  }
  const code = cleaned.trimEnd();
  const title = extractTitleFromOpenUi(code, options.prompt);
  announce(title);
  return { code, metrics: buildMetrics("live-gateway", code, ttfcMs, startedAt), title, scenarioId: LIVE_SCENARIO_ID };
}

/** Proxy-first browser-key stream; null only when no proxy answers. */
async function tryProxyStream(options: LiveStreamOptions, byok: LiveKeyConfig): Promise<StreamedProgram | null> {
  const startedAt = now();
  let response: Response;
  try {
    response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal, byok);
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (error instanceof LiveStreamError && (error.info.type === "network_error" || error.info.type === "timeout")) return null;
    throw error;
  }
  if (isStaticDeployStatus(response.status) || isHtmlResponse(response)) {
    markBackendProbe(false);
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.ok) throw await readHttpError(response);
  return consumeLiveSse(response, options, startedAt);
}

/** Rust bridge stream; browser keys try the proxy, then the provider. */
export async function streamLiveOpenUi(options: LiveStreamOptions): Promise<StreamedProgram> {
  const browserKey = browserSessionKey;
  if (browserKey !== null) {
    const proxied = await tryProxyStream(options, browserKey);
    if (proxied !== null) return proxied;
    return streamBrowserProgram(browserKey, options);
  }

  const startedAt = now();
  const response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal);
  if (!response.ok) throw await readHttpError(response);
  return consumeLiveSse(response, options, startedAt);
}
