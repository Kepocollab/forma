import { mergeStatements } from "@openuidev/react-lang";
import { streamBrowserCompletion } from "./browserLive";
import { buildRepairPrompt, guardDestructivePatch, normalizeOpenUiSyntax, sanitizeOpenUiOutput, validateOpenUiProgram, PATCH_MODE_ADDENDUM, type OpenUiValidation } from "./liveRepair";
import { buildMetrics } from "./metrics"; import { asksForVerticalDays, hasVerticalDayControl, MISSING_DAY_MEASURE } from "./verticalIntent";
import { DEFAULT_LIVE_STATUS, LiveStreamError, browserLiveStatus, parseErrorPayload, readHttpError, toLiveStatus, type LiveStatusInfo } from "./liveShared";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream, SseIdleTimeout } from "./sse";
import { appendPayload, type StreamedProgram } from "./streamClient";
import { abortError, countLines, fetchWithTimeout, hasUsableProgram, localInstallation, markBackendProbe, now } from "./transport";
import { disableServerWorkspacesForSession, isServerWorkspacesDisabledForSession } from "./workspaceStore";
import type { EngineSource, LiveErrorInfo, LiveKeyConfig } from "./types";
export { DEFAULT_LIVE_STATUS, LiveStreamError };
export type { LiveKeyConfig, LiveStatusInfo };
const LIVE_SCENARIO_ID = "live";
const LIVE_CONNECT_TIMEOUT_MS = 15000;
const CONFIG_TIMEOUT_MS = 2500;
const HEADER_TITLE = /SurfaceHeader\(\s*"((?:[^"\\]|\\.)*)"/;
const MAX_LIVE_STATE_CHARS = 2000;
/** One-click BYOK key for the static web demo. Kept strictly in page RAM. */
let browserSessionKey: LiveKeyConfig | null = null;
export function hasSessionLiveKey(): boolean { return browserSessionKey !== null; }
export interface LiveStreamOptions {
  prompt: string;
  currentCode?: string;
  model?: string;
  signal: AbortSignal;
  systemAddendum?: string;
  onChunk: LiveChunkHandler;
  onRepair?: () => void; onMeta?: (meta: { scenarioId: string; title: string; engine: EngineSource }) => void;
}

export interface LivePatchOptions {
  patchId: string; label?: string; instruction?: string; prompt?: string;
  currentCode: string; liveState?: Record<string, unknown>; model?: string;
  signal: AbortSignal; onChunk?: (patchCode: string) => void; onRepair?: () => void;
}

export interface StreamedLivePatch {
  patchCode: string;
  mergedCode: string;
}

type LiveChunkHandler = (fullCode: string, lines: number, engine: EngineSource, ttfcMs: number | null) => void;

function configSignal(): AbortSignal { return new AbortController().signal; }
function isStaticDeployStatus(status: number): boolean { return status === 404 || status === 405 || status === 501; } function isHtmlResponse(response: Response): boolean { return response.headers.get("content-type")?.toLowerCase().includes("text/html") === true; }
function isAbortError(error: unknown): boolean { return error instanceof Error && error.name === "AbortError"; }
function parseJson(raw: string): unknown { try { return JSON.parse(raw); } catch { return null; } }
/** Render-breaking errors only; orphaned dead statements still render the root fine. */
function hasBlockingErrors(validation: OpenUiValidation): boolean { return validation.errors.some((entry) => !entry.startsWith("orphaned:")); }
/** The Rust workspaces backend is available only when the deploy is NOT the stateless Vercel proxy. */
function markRustBackendAvailable(): void { if (!isServerWorkspacesDisabledForSession()) markBackendProbe(true); }
function parseErrorAfterRepair(): LiveStreamError { return new LiveStreamError({ type: "parse_error", message: "Live model returned invalid OpenUI Lang after auto-repair. Retry or switch model.", retryable: true } as LiveErrorInfo & { retryable: boolean }); }
/** Only loopback Rust installations have a configuration API. Hosted keys stay in the tab until a live request. */
export async function configureLiveKey(config: LiveKeyConfig): Promise<LiveStatusInfo> {
  const apiKey = config.apiKey.trim();
  if (apiKey.length === 0) throw new Error("An API key is required.");
  const safeConfig: LiveKeyConfig = { apiKey, provider: config.provider, ...(config.baseUrl?.trim() ? { baseUrl: config.baseUrl.trim() } : {}), ...(config.model?.trim() ? { model: config.model.trim() } : {}) };
  if (!localInstallation()) {
    browserSessionKey = safeConfig;
    return browserLiveStatus(safeConfig, "browser");
  }
  try {
    const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(safeConfig) };
    const response = await fetchWithTimeout("/api/live/config", init, configSignal(), CONFIG_TIMEOUT_MS);
    const raw = await response.text().catch(() => "");
    const parsed = toLiveStatus(parseJson(raw));
    if (response.ok && parsed) { browserSessionKey = null; if (parsed.statelessProxy === true) disableServerWorkspacesForSession(); else markRustBackendAvailable(); return { ...parsed, source: "session" }; }
    const error = parseErrorPayload(raw);
    if (error && !isStaticDeployStatus(response.status)) { if (parsed?.statelessProxy === true) disableServerWorkspacesForSession(); else markRustBackendAvailable(); throw new LiveStreamError({ ...error, status: response.status }); }
  } catch (error) {
    if (error instanceof LiveStreamError) throw error;
  }
  browserSessionKey = safeConfig;
  markBackendProbe(false);
  return browserLiveStatus(safeConfig, "browser");
}
export async function clearLiveKey(): Promise<LiveStatusInfo> {
  browserSessionKey = null;
  if (!localInstallation()) return fetchLiveStatus();
  try {
    const response = await fetchWithTimeout("/api/live/config", { method: "DELETE", headers: { Accept: "application/json" } }, configSignal(), CONFIG_TIMEOUT_MS);
    if (response.ok) { const parsed = toLiveStatus(await response.json().catch(() => null)); if (parsed) return parsed; }
  } catch { /* Static deploy: no server to clear, the RAM key is already gone. */ }
  return fetchLiveStatus();
}

async function probeLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  if (signal?.aborted) return DEFAULT_LIVE_STATUS;
  try {
    const response = await fetchWithTimeout("/api/live/status", { method: "GET" }, signal ?? new AbortController().signal);
    if (!response.ok) { if (isStaticDeployStatus(response.status)) disableServerWorkspacesForSession(); else markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
    const rawParsed = toLiveStatus(await response.json());
    const parsed: LiveStatusInfo = rawParsed ?? DEFAULT_LIVE_STATUS;
    if (parsed.statelessProxy === true) disableServerWorkspacesForSession();
    else if (rawParsed !== null) markRustBackendAvailable();
    else markBackendProbe(false);
    return parsed;
  } catch { markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
}
export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  const status = await probeLiveStatus(signal);
  if (browserSessionKey !== null) {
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

async function postLiveRequest(prompt: string, currentCode: string | undefined, model: string | undefined, signal: AbortSignal, byok?: LiveKeyConfig | null, extra?: Record<string, unknown>): Promise<Response> {
  try {
    const body = { prompt, currentCode: currentCode ?? null, model: model ?? null, ...(extra ?? {}), ...(byok ? { byok } : {}) };
    const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) };
    const response = await fetchWithTimeout("/api/live", init, signal, LIVE_CONNECT_TIMEOUT_MS);
    // A 200 here proves only the streaming proxy (Rust OR stateless Vercel): never mark the /api/workspaces backend available from it.
    return response;
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (isAbortError(error)) throw new LiveStreamError({ type: "timeout", message: "The live gateway did not respond in time." });
    throw new LiveStreamError({ type: "network_error", message: "Could not reach the live gateway." });
  }
}
/** Browser-only direct provider stream, reusing the live title contract. */
async function streamBrowserProgram(config: LiveKeyConfig, options: LiveStreamOptions): Promise<StreamedProgram> {
  const startedAt = now();
  let announced: string | null = null;
  const announce = (code: string): string => {
    const title = extractTitleFromOpenUi(code, options.prompt);
    if (announced !== title) { announced = title; options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" }); }
    return title;
  };
  const result = await streamBrowserCompletion({
    config, prompt: options.prompt, currentCode: options.currentCode, signal: options.signal,
    ...(options.systemAddendum ? { systemAddendum: options.systemAddendum } : {}),
    onCode: (code, ttfcMs) => { announce(code); options.onChunk(code, countLines(code), "live-gateway", ttfcMs); },
  });
  const title = announce(result.code);
  return { code: result.code, metrics: buildMetrics("live-gateway", result.code, result.ttfcMs, startedAt), title, scenarioId: LIVE_SCENARIO_ID };
}
/** Consumes one Forma SSE response (Rust bridge or stateless proxy). */
async function consumeLiveSse(response: Response, options: LiveStreamOptions, startedAt: number): Promise<StreamedProgram> {
  if (!response.body) throw new LiveStreamError({ type: "empty_response", message: "The live gateway returned no stream." });
  const body = response.body;
  let raw = ""; let cleaned = ""; let ttfcMs: number | null = null; let metaTitle: string | null = null;
  const announce = (title: string): void => { if (metaTitle === title) return; metaTitle = title; options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" }); };
  try {
    await readSseStream(body, (frame) => {
      if (isDoneFrame(frame)) return false;
      const message = readFrameError(frame);
      if (message !== null) throw new LiveStreamError(parseErrorPayload(frame.data) ?? { type: "stream_error", message });
      const payload = parseSseFrame(frame);
      raw = appendPayload(raw, payload.delta, payload.full, payload.lineMode);
      cleaned = normalizeOpenUiSyntax(raw);
      if (!hasUsableProgram(cleaned)) return;
      if (ttfcMs === null) { ttfcMs = Math.round(now() - startedAt); announce(extractTitleFromOpenUi(cleaned, options.prompt)); }
      options.onChunk(cleaned, countLines(cleaned), "live-gateway", ttfcMs);
    }, options.signal);
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (error instanceof LiveStreamError) throw error;
    const aborted = isAbortError(error) || error instanceof SseIdleTimeout;
    throw new LiveStreamError({ type: aborted ? "timeout" : "stream_error", message: aborted ? "The live stream stalled." : "The live stream failed." });
  }
  if (!hasUsableProgram(cleaned)) throw new LiveStreamError({ type: "empty_stream", message: "The live model returned no usable OpenUI program." });
  const code = cleaned.trimEnd();
  const title = extractTitleFromOpenUi(code, options.prompt);
  announce(title);
  return { code, metrics: buildMetrics("live-gateway", code, ttfcMs, startedAt), title, scenarioId: LIVE_SCENARIO_ID };
}
/** Proxy-first browser-key stream; null only when no proxy answers. */
async function tryProxyStream(options: LiveStreamOptions, byok: LiveKeyConfig, extra?: Record<string, unknown>): Promise<StreamedProgram | null> {
  const startedAt = now();
  let response: Response;
  try {
    response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal, byok, extra);
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (error instanceof LiveStreamError && (error.info.type === "network_error" || error.info.type === "timeout")) return null;
    throw error;
  }
  if (isStaticDeployStatus(response.status) || isHtmlResponse(response)) {
    disableServerWorkspacesForSession();
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.ok) throw await readHttpError(response);
  return consumeLiveSse(response, options, startedAt);
}
/** One unvalidated live turn; browser keys try the proxy, then the provider. */
async function streamLiveOnce(options: LiveStreamOptions): Promise<StreamedProgram> {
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
/**
 * Streams a full live surface and validates it with the real parser. Only a
 * blocking verdict earns one buffered repair. Only a valid result is shared;
 * orphaned-only programs render fine and skip repair.
 */
export async function streamLiveOpenUi(options: LiveStreamOptions): Promise<StreamedProgram> {
  const first = await streamLiveOnce(options);
  const vertical = asksForVerticalDays(options.prompt);
  const check = (code: string) => {
    const result = validateOpenUiProgram(code);
    return vertical && !hasVerticalDayControl(code) ? { ok: false, errors: [...result.errors, MISSING_DAY_MEASURE] } : result;
  };
  const validation = check(first.code);
  if (options.signal.aborted || !hasBlockingErrors(validation)) return first;
  options.onRepair?.();
  let repaired: StreamedProgram;
  try {
    repaired = await streamLiveOnce({ ...options, prompt: buildRepairPrompt(options.prompt, first.code, validation.errors), currentCode: first.code, onChunk: () => undefined, onMeta: () => undefined });
  } catch {
    if (options.signal.aborted) throw abortError();
    throw parseErrorAfterRepair();
  }
  const repairedValidation = check(repaired.code);
  if (!repairedValidation.ok && hasBlockingErrors(repairedValidation)) throw parseErrorAfterRepair();
  options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title: repaired.title, engine: "live-gateway" });
  options.onChunk(repaired.code, countLines(repaired.code), "live-gateway", repaired.metrics.ttfcMs);
  return repaired;
}

function serializeLiveState(liveState: Record<string, unknown> | undefined): string {
  if (!liveState || Object.keys(liveState).length === 0) return "";
  const json = JSON.stringify(liveState);
  return json.length <= MAX_LIVE_STATE_CHARS ? json : `${json.slice(0, MAX_LIVE_STATE_CHARS)}…`;
}

function patchInstructionText(options: LivePatchOptions): string { return options.instruction?.trim() || options.label?.trim() || options.prompt?.trim() || options.patchId; }

function composePatchPrompt(options: LivePatchOptions): string {
  const stateText = serializeLiveState(options.liveState);
  const parts = ["Patch the current surface in place.", `Patch id: ${options.patchId}`, `Instruction: ${patchInstructionText(options)}`];
  if (stateText.length > 0) parts.push(`Live $state: ${stateText}`);
  parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child).");
  return parts.join("\n");
}

function patchBodyExtra(options: LivePatchOptions): Record<string, unknown> { return { mode: "patch", patchId: options.patchId, label: options.label ?? null, instruction: options.instruction ?? null, liveState: options.liveState ?? null }; }

async function streamLivePatchOnce(options: LivePatchOptions, patchPrompt: string, contextCode: string): Promise<string> {
  const adapter: LiveStreamOptions = {
    prompt: patchPrompt, currentCode: contextCode, model: options.model, signal: options.signal,
    systemAddendum: PATCH_MODE_ADDENDUM, onChunk: (code) => options.onChunk?.(code),
  };
  const browserKey = browserSessionKey;
  if (browserKey !== null) {
    const proxied = await tryProxyStream(adapter, browserKey, patchBodyExtra(options));
    if (proxied !== null) return proxied.code;
    return (await streamBrowserProgram(browserKey, adapter)).code;
  }
  const startedAt = now();
  const response = await postLiveRequest(patchPrompt, contextCode, options.model, options.signal, undefined, patchBodyExtra(options));
  if (!response.ok) throw await readHttpError(response);
  return (await consumeLiveSse(response, adapter, startedAt)).code;
}
/** Surgical live patch: mergeStatements, anti-effacement guard, validate, then one silent buffered repair when blocking/destructive. */
export async function streamLivePatch(options: LivePatchOptions): Promise<StreamedLivePatch> {
  const instruction = patchInstructionText(options);
  let patchCode = sanitizeOpenUiOutput(await streamLivePatchOnce(options, composePatchPrompt(options), options.currentCode));
  let mergedCode = mergeStatements(sanitizeOpenUiOutput(options.currentCode), patchCode, "root");
  const guard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction });
  ({ patchCode, mergedCode } = guard);
  const validation = validateOpenUiProgram(mergedCode);
  const needsRepair = !options.signal.aborted && !guard.repaired && (guard.shouldRepair || hasBlockingErrors(validation));
  if (needsRepair) {
    options.onRepair?.();
    const repairErrors = guard.shouldRepair ? [...new Set([...guard.errors, ...validation.errors])] : validation.errors;
    try {
      const retry = buildRepairPrompt(instruction, patchCode, repairErrors, { mode: "patch" });
      patchCode = sanitizeOpenUiOutput(await streamLivePatchOnce({ ...options, instruction: retry, onChunk: undefined }, retry, options.currentCode));
      mergedCode = mergeStatements(sanitizeOpenUiOutput(options.currentCode), patchCode, "root");
      const repairedGuard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction });
      ({ patchCode, mergedCode } = repairedGuard);
      const repairedValidation = validateOpenUiProgram(mergedCode);
      if (repairedGuard.shouldRepair || (!repairedValidation.ok && hasBlockingErrors(repairedValidation))) throw parseErrorAfterRepair();
      options.onChunk?.(patchCode);
    } catch (error) {
      if (options.signal.aborted) throw abortError();
      if (error instanceof LiveStreamError && error.info.type === "parse_error") throw error;
      throw parseErrorAfterRepair();
    }
  }
  return { patchCode, mergedCode };
}
