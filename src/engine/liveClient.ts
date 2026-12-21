import { postLiveRequest, postApproved, postCreation, changedDestination } from "./liveWire";
import { streamBrowserCompletion } from "./browserLive";
import { buildRepairPrompt, normalizeOpenUiSyntax, validateOpenUiProgram } from "./liveRepair";
import { appendVisionNote, attachmentExtra, hasBlockingErrors, MAX_PATCH_ADDENDUM_CHARS, parseErrorAfterRepair, patchBodyExtra, runSurgicalLivePatch, stripImageAttachments, withVisionTextFallback } from "./livePatchHelpers";
import { buildMetrics } from "./metrics";
import { DEFAULT_LIVE_STATUS, LiveStreamError, browserLiveStatus, parseErrorPayload, readHttpError, readReviewedRoute, extractTitleFromOpenUi, browserRoute, toLiveStatus, type LiveStatusInfo } from "./liveShared";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream, SseIdleTimeout } from "./sse";
import { appendPayload, type StreamedProgram } from "./localStream";
import { abortError, countLines, createStreamCoalescer, disableServerWorkspacesForSession, fetchWithTimeout, hasUsableProgram, isServerWorkspacesDisabledForSession, localInstallation, markBackendProbe, now, statusProbeTimeoutMs } from "./transport";
import type { LiveAttachmentPart, LiveKeyConfig } from "./types";
import { withConnectors } from "@/connectors/demo/registry";
export { DEFAULT_LIVE_STATUS, LiveStreamError, extractTitleFromOpenUi };
export type { LiveKeyConfig, LiveStatusInfo };
const LIVE_SCENARIO_ID = "live";
const CONFIG_TIMEOUT_MS = 2500;
/** One-click BYOK key for the static web demo. Kept strictly in page RAM. */
let browserSessionKey: LiveKeyConfig | null = null;
export function hasSessionLiveKey(): boolean { return browserSessionKey !== null; }
export function getSessionLiveKey(): LiveKeyConfig | null { return browserSessionKey; }
let nextLiveAttachments: LiveAttachmentPart[] | null = null;
/** One-shot handoff: attaches files/images to the very next live stream request. */
export function setNextLiveAttachments(parts: readonly LiveAttachmentPart[] | null): void { nextLiveAttachments = parts && parts.length > 0 ? parts.map((part) => ({ ...part })) : null; }
function consumeNextLiveAttachments(): LiveAttachmentPart[] | undefined { const parts = nextLiveAttachments ?? undefined; nextLiveAttachments = null; return parts; }
type LiveRequestOptions = Omit<LiveStreamOptions, "attachments"> & { attachments?: readonly LiveAttachmentPart[] };
import type { LiveStreamOptions, LivePatchOptions, StreamedLivePatch } from "./liveOptions";
export type { LiveStreamOptions, LivePatchOptions, StreamedLivePatch };
function configSignal(): AbortSignal { return new AbortController().signal; }
function isStaticDeployStatus(status: number): boolean { return status === 404 || status === 405 || status === 501; } function isHtmlResponse(response: Response): boolean { return response.headers.get("content-type")?.toLowerCase().includes("text/html") === true; }
function isAbortError(error: unknown): boolean { return error instanceof Error && error.name === "AbortError"; }
function parseJson(raw: string): unknown { try { return JSON.parse(raw); } catch { return null; } }
/** The Rust workspaces backend is available only when the deploy is NOT the stateless Vercel proxy. */
function markRustBackendAvailable(): void { if (!isServerWorkspacesDisabledForSession()) markBackendProbe(true); }
/** Only loopback Rust installations have a configuration API. Hosted keys stay in the tab until a live request. */
export async function configureLiveKey(config: LiveKeyConfig): Promise<LiveStatusInfo> {
  const apiKey = config.apiKey.trim();
  if (apiKey.length === 0) throw new Error("An API key is required.");
  const safeConfig: LiveKeyConfig = { apiKey, provider: config.provider, ...(config.baseUrl?.trim() ? { baseUrl: config.baseUrl.trim() } : {}), ...(config.model?.trim() ? { model: config.model.trim() } : {}) };
  if (!localInstallation()) { browserSessionKey = safeConfig; return browserLiveStatus(safeConfig, "browser"); }
  try {
    const init: RequestInit = { method: "POST", redirect:"error", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(safeConfig) };
    const response = await fetchWithTimeout("/api/live/config", init, configSignal(), CONFIG_TIMEOUT_MS);
    const raw = await response.text().catch(() => "");
    const parsed = toLiveStatus(parseJson(raw));
    if (response.ok && parsed) { browserSessionKey = null; if (parsed.statelessProxy === true) disableServerWorkspacesForSession(); else markRustBackendAvailable(); return { ...parsed, source: "session" }; }
    const error = parseErrorPayload(raw);
    if (error && !isStaticDeployStatus(response.status)) { if (parsed?.statelessProxy === true) disableServerWorkspacesForSession(); else markRustBackendAvailable(); throw new LiveStreamError({ ...error, status: response.status }); }
  } catch (error) { if (error instanceof LiveStreamError) throw error; }
  browserSessionKey = safeConfig; markBackendProbe(false);
  return browserLiveStatus(safeConfig, "browser");
}
export async function clearLiveKey(): Promise<LiveStatusInfo> {
  browserSessionKey = null;
  if (!localInstallation()) return fetchLiveStatus();
  try {
    const response = await fetchWithTimeout("/api/live/config", { method: "DELETE", redirect:"error", headers: { Accept: "application/json" } }, configSignal(), CONFIG_TIMEOUT_MS);
    if (response.ok) { const parsed = toLiveStatus(await response.json().catch(() => null)); if (parsed) return parsed; }
  } catch { /* Static deploy: no server to clear, the RAM key is already gone. */ }
  return fetchLiveStatus();
}
async function probeLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  if (signal?.aborted) return DEFAULT_LIVE_STATUS;
  try {
    const response = await fetchWithTimeout("/api/live/status", { method: "GET", redirect:"error", cache:"no-store" }, signal ?? new AbortController().signal, statusProbeTimeoutMs());
    if (!response.ok) { if (isStaticDeployStatus(response.status)) disableServerWorkspacesForSession(); else markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
    const rawParsed = toLiveStatus(await response.json());
    const parsed: LiveStatusInfo = rawParsed ?? DEFAULT_LIVE_STATUS;
    if (parsed.statelessProxy === true) disableServerWorkspacesForSession(); else if (rawParsed !== null) markRustBackendAvailable(); else markBackendProbe(false);
    return parsed;
  } catch { markBackendProbe(false); return DEFAULT_LIVE_STATUS; }
}
export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatusInfo> {
  const status = await probeLiveStatus(signal);
  if (browserSessionKey === null) return status;
  const browser:LiveStatusInfo=browserLiveStatus(browserSessionKey, "browser");
  if (status.statelessProxy) browser.statelessProxy=true;
  return browser;
}
/** Browser-only direct provider stream, reusing the live title contract. */
async function streamBrowserProgram(
  config: LiveKeyConfig,
  options: LiveStreamOptions,
  attachments?: readonly LiveAttachmentPart[],
  mode?: "surface" | "patch",
  patchMeta?: Pick<LivePatchOptions, "patchId" | "label" | "instruction" | "liveState">,
): Promise<StreamedProgram> {
  const startedAt = now();
  let announced: string | null = null;
  const announce = (code: string): string => {
    const title = extractTitleFromOpenUi(code, options.prompt);
    if (announced !== title) { announced = title; options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" }); }
    return title;
  };
  const result = await streamBrowserCompletion({
    config, prompt: options.prompt, currentCode: options.currentCode, signal: options.signal, approved: options.reviewedSelection, mode,
    ...(patchMeta ?? {}),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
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
  const strict=options.reviewedSelection || options.approvedCreation;
  let confirmed=false;
  let raw = ""; let cleaned = ""; let ttfcMs: number | null = null; let metaTitle: string | null = null;
  const announce = (title: string): void => { if (metaTitle === title) return; metaTitle = title; options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" }); };
  const flush = createStreamCoalescer((body, ttfc) => {
    if (ttfcMs === null) { ttfcMs = ttfc; announce(extractTitleFromOpenUi(body, options.prompt)); }
    options.onChunk(body, countLines(body), "live-gateway", ttfc);
  });
  try {
    await readSseStream(body, (frame) => {
      if (frame.event === "ping") return;
      if (isDoneFrame(frame)) {
        const end=strict ? parseJson(frame.data) : undefined;
        confirmed=frame.event==="done" && !!end && typeof end==="object" && Object.keys(end).length===1 && "ok" in end && end.ok===true;
        return false;
      }
      const message = readFrameError(frame);
      if (message !== null) {
        if (!strict && hasUsableProgram(cleaned)) flush(cleaned, startedAt, true);
        throw new LiveStreamError(parseErrorPayload(frame.data) ?? { type: "stream_error", message });
      }
      const payload = parseSseFrame(frame);
      raw = appendPayload(raw, payload.delta, payload.full, payload.lineMode);
      cleaned = normalizeOpenUiSyntax(raw);
      if (!hasUsableProgram(cleaned)) return;
      flush(cleaned, startedAt, false);
    }, options.signal);
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (!strict && hasUsableProgram(cleaned)) flush(cleaned, startedAt, true);
    if (error instanceof LiveStreamError) throw error;
    const aborted = isAbortError(error) || error instanceof SseIdleTimeout;
    throw new LiveStreamError({ type: aborted ? "timeout" : "stream_error", message: aborted ? "The live stream stalled." : "The live stream failed." });
  }
  if (strict && !confirmed) throw new LiveStreamError({type:"stream_error",message:"Incomplete response."});
  if (!hasUsableProgram(cleaned)) throw new LiveStreamError({ type: "empty_stream", message: "The live model returned no usable OpenUI program." });
  const code = cleaned.trimEnd();
  flush(code, startedAt, true);
  const title = extractTitleFromOpenUi(code, options.prompt);
  announce(title);
  return { code, metrics: buildMetrics("live-gateway", code, ttfcMs, startedAt), title, scenarioId: LIVE_SCENARIO_ID };
}
const exhaustedVisionErrors = new WeakSet<LiveStreamError>();
class ExhaustedVisionError extends Error {
  readonly original: LiveStreamError;
  constructor(original: LiveStreamError) { super(original.message); this.original = original; }
}
async function readProxyHttpError(response: Response): Promise<LiveStreamError> {
  const err = await readHttpError(response);
  if (response.headers.get("x-forma-vision-retried") === "1") exhaustedVisionErrors.add(err);
  return err;
}
async function withProxyVisionFallback<T>(
  attachments: readonly LiveAttachmentPart[] | undefined,
  run: (nextAttachments: readonly LiveAttachmentPart[] | undefined, visionNote: string | undefined) => Promise<T>,
): Promise<T> {
  try {
    return await withVisionTextFallback(attachments, async (nextAttachments, visionNote) => {
      try { return await run(nextAttachments, visionNote); }
      catch (error) {
        if (error instanceof LiveStreamError && exhaustedVisionErrors.has(error)) throw new ExhaustedVisionError(error);
        throw error;
      }
    });
  } catch (error) {
    if (error instanceof ExhaustedVisionError) throw error.original;
    throw error;
  }
}
/** Proxy-first browser-key stream; null only when no proxy answers. */
async function tryProxyStream(options: LiveStreamOptions, byok: LiveKeyConfig, extra?: Record<string, unknown>): Promise<StreamedProgram | null> {
  const startedAt = now();
  let response: Response;
  try { response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal, byok, extra); }
  catch (error) {
    if (options.signal.aborted) throw abortError();
    if (error instanceof LiveStreamError && (error.info.type === "network_error" || error.info.type === "timeout")) return null;
    throw error;
  }
  if (isStaticDeployStatus(response.status) || isHtmlResponse(response)) { disableServerWorkspacesForSession(); void response.body?.cancel().catch(() => undefined); return null; }
  if (!response.ok) throw await readProxyHttpError(response);
  return consumeLiveSse(response, options, startedAt);
}
/** One unvalidated live turn; browser keys try the proxy, then the provider. */
async function streamLiveOnce(input: LiveRequestOptions): Promise<StreamedProgram> {
  const { attachments, ...options } = input;
  const browserKey = browserSessionKey;
  const extra = attachmentExtra(attachments);
  if (options.approvedCreation) {
    if (browserKey || options.reviewedSelection || options.approvedVariant || options.model!==undefined ||
        options.currentCode!==undefined || options.systemAddendum!==undefined) throw changedDestination();
    const started=now();
    const response=await postCreation(options.prompt,options.approvedCreation,options.signal);
    return consumeLiveSse(response,options,started);
  }
  if (options.reviewedSelection || options.approvedVariant) {
    const target=options.approvedVariant;
    if (!target || !options.reviewedSelection) throw changedDestination();
    if (browserKey) {
      if (browserRoute(browserKey)!==target) throw changedDestination();
      if (extra) { const proxied = await tryProxyStream({ ...options, model: target.model }, browserKey, extra); if (proxied !== null) return proxied; }
      return streamBrowserProgram(browserKey,{...options,currentCode:undefined,systemAddendum:undefined},attachments);
    }
    const started=now();
    if (extra) {
      const route = readReviewedRoute(target);
      if (!route) throw changedDestination();
      const response = await postLiveRequest(options.prompt, undefined, route.model, options.signal, undefined, extra);
      if (!response.ok) throw await readHttpError(response);
      return consumeLiveSse(response, options, started);
    }
    const response=await postApproved(options.prompt,target,options.signal);
    if (!response.ok) throw await readHttpError(response);
    return consumeLiveSse(response,options,started);
  }
  if (browserKey !== null) {
    const proxied = await withProxyVisionFallback(attachments, (nextAttachments, visionNote) => {
      const nextExtra = attachmentExtra(nextAttachments);
      const nextAddendum = appendVisionNote(options.systemAddendum, visionNote);
      const nextOptions: LiveStreamOptions = nextAddendum !== undefined ? { ...options, systemAddendum: nextAddendum } : options;
      const sent = nextAddendum ? { ...nextExtra, systemAddendum: nextAddendum } : nextExtra;
      return tryProxyStream(nextOptions, browserKey, sent);
    });
    if (proxied !== null) return proxied;
    return streamBrowserProgram(browserKey, options, attachments);
  }
  return withProxyVisionFallback(attachments, async (nextAttachments, visionNote) => {
    const nextExtra = attachmentExtra(nextAttachments);
    const nextAddendum = appendVisionNote(options.systemAddendum, visionNote);
    const nextOptions: LiveStreamOptions = nextAddendum !== undefined ? { ...options, systemAddendum: nextAddendum } : options;
    const sent = nextAddendum ? { ...nextExtra, systemAddendum: nextAddendum } : nextExtra;
    const startedAt = now();
    // The server honours a STRICT addendum too (the desktop notebook relies on it).
    const response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal, undefined, sent);
    if (!response.ok) throw await readProxyHttpError(response);
    return consumeLiveSse(response, nextOptions, startedAt);
  });
}
/** Explicit excerpts are one-shot. Ordinary requests get one buffered repair for blocking errors. */
export async function streamLiveOpenUi(options: LiveStreamOptions): Promise<StreamedProgram> {
  const consumed = consumeNextLiveAttachments();
  const explicit = options.attachments && options.attachments.length > 0 ? options.attachments.map((part) => ({ ...part })) : undefined;
  const mergedAttachments = explicit ?? consumed;
  const skipConnectors = Boolean(mergedAttachments?.some((part) => part.purpose === "lasso") || options.systemAddendum?.trimStart().startsWith("STRICT:"));
  // Linked (demo) accounts travel read-only with workspace prompts, never Lasso/STRICT captures.
  const mailed = skipConnectors ? options : { ...options, prompt: withConnectors(options.prompt) };
  const request: LiveRequestOptions = mergedAttachments ? { ...mailed, attachments: mergedAttachments } : mailed;
  const first = await streamLiveOnce(request.reviewedSelection ? { ...request, currentCode: undefined } : request);
  const validation = validateOpenUiProgram(first.code);
  if (options.signal.aborted || !hasBlockingErrors(validation)) return first;
  if (options.reviewedSelection) throw new LiveStreamError({ type: "parse_error", message: "The response is incomplete. Review the selection before retrying." });
  options.onRepair?.();
  let repaired: StreamedProgram;
  try {
    repaired = await streamLiveOnce({ ...request, attachments: stripImageAttachments(request.attachments), approvedCreation: undefined, prompt: buildRepairPrompt(options.prompt, first.code, validation.errors), currentCode: first.code, onChunk: () => undefined, onMeta: () => undefined });
  } catch {
    if (options.signal.aborted) throw abortError();
    throw parseErrorAfterRepair();
  }
  const repairedValidation = validateOpenUiProgram(repaired.code);
  if (!repairedValidation.ok && hasBlockingErrors(repairedValidation)) throw parseErrorAfterRepair();
  options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title: repaired.title, engine: "live-gateway" });
  options.onChunk(repaired.code, countLines(repaired.code), "live-gateway", repaired.metrics.ttfcMs);
  return repaired;
}
async function streamLivePatchOnce(options: LivePatchOptions, patchPrompt: string, contextCode: string): Promise<string> {
  const browserKey = browserSessionKey;
  const toAdapter = (add?: string): LiveStreamOptions => ({ prompt: patchPrompt, currentCode: contextCode, model: options.model, signal: options.signal, ...(add ? { systemAddendum: add } : {}), onChunk: (code) => options.onChunk?.(code) });
  if (browserKey !== null) {
    const proxied = await withProxyVisionFallback(options.attachments, (nextAttachments, visionNote) => {
      const nextAddendum = appendVisionNote(options.systemAddendum, visionNote, MAX_PATCH_ADDENDUM_CHARS);
      return tryProxyStream(toAdapter(nextAddendum), browserKey, patchBodyExtra(options, nextAttachments, nextAddendum));
    });
    if (proxied !== null) return proxied.code;
    return (await streamBrowserProgram(browserKey, toAdapter(options.systemAddendum), options.attachments, "patch", { patchId: options.patchId, label: options.label, instruction: options.instruction, liveState: options.liveState })).code;
  }
  return withProxyVisionFallback(options.attachments, async (nextAttachments, visionNote) => {
    const nextAddendum = appendVisionNote(options.systemAddendum, visionNote, MAX_PATCH_ADDENDUM_CHARS);
    const startedAt = now();
    const response = await postLiveRequest(patchPrompt, contextCode, options.model, options.signal, undefined, patchBodyExtra(options, nextAttachments, nextAddendum));
    if (!response.ok) throw await readProxyHttpError(response);
    return (await consumeLiveSse(response, toAdapter(nextAddendum), startedAt)).code;
  });
}
/** Surgical live patch: mergeStatements, anti-effacement guard, validate, then one silent buffered repair when blocking/destructive. */
export function streamLivePatch(options: LivePatchOptions): Promise<StreamedLivePatch> {
  return runSurgicalLivePatch(options, streamLivePatchOnce);
}
