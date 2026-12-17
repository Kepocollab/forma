import { postLiveRequest, postApproved, postCreation, changedDestination } from "./liveWire";
import { readReviewedLiteral } from "./reviewedLiteral";
import { mergeStatements } from "@openuidev/react-lang";
import { streamBrowserCompletion } from "./browserLive";
import { buildRepairPrompt, guardDestructivePatch, normalizeOpenUiSyntax, sanitizeOpenUiOutput, validateOpenUiProgram, PATCH_MODE_ADDENDUM, type OpenUiValidation } from "./liveRepair";
import { buildMetrics } from "./metrics";
import { creationCheck, afterUnsuccessfulRepair } from "./creationCheck";
import { DEFAULT_LIVE_STATUS, LiveStreamError, browserLiveStatus, parseErrorPayload, readHttpError, readReviewedRoute, extractTitleFromOpenUi, browserRoute, toLiveStatus, type LiveStatusInfo } from "./liveShared";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream, SseIdleTimeout } from "./sse";
import { appendPayload, type StreamedProgram } from "./streamClient";
import { abortError, countLines, createStreamCoalescer, fetchWithTimeout, hasUsableProgram, localInstallation, markBackendProbe, now, statusProbeTimeoutMs } from "./transport";
import { disableServerWorkspacesForSession, isServerWorkspacesDisabledForSession } from "./workspaceStore";
import type { LiveAttachmentPart, LiveErrorInfo, LiveKeyConfig, ReviewedRoute } from "./types";
import { withConnectors } from "@/connectors/demo/registry";
export { DEFAULT_LIVE_STATUS, LiveStreamError, extractTitleFromOpenUi };
export type { LiveKeyConfig, LiveStatusInfo };
const LIVE_SCENARIO_ID = "live";
const CONFIG_TIMEOUT_MS = 2500;
const MAX_LIVE_STATE_CHARS = 6000;
/** One-click BYOK key for the static web demo. Kept strictly in page RAM. */
let browserSessionKey: LiveKeyConfig | null = null;
export function hasSessionLiveKey(): boolean { return browserSessionKey !== null; }
let nextLiveAttachments: LiveAttachmentPart[] | null = null;
/** One-shot handoff: attaches files/images to the very next live stream request. */
export function setNextLiveAttachments(parts: readonly LiveAttachmentPart[] | null): void { nextLiveAttachments = parts && parts.length > 0 ? parts.map((part) => ({ ...part })) : null; }
function consumeNextLiveAttachments(): LiveAttachmentPart[] | undefined { const parts = nextLiveAttachments ?? undefined; nextLiveAttachments = null; return parts; }
type LiveRequestOptions = LiveStreamOptions & { attachments?: LiveAttachmentPart[] };
function attachmentExtra(attachments?: LiveAttachmentPart[]): Record<string, unknown> | undefined { return attachments && attachments.length > 0 ? { attachments } : undefined; }
function promptWithTextAttachments(prompt: string, attachments?: LiveAttachmentPart[]): string {
  const blocks = (attachments ?? []).filter((part) => part.kind === "text" && part.text?.trim()).map((part) => `--- [${part.label}] ---\n${part.text}`);
  return blocks.length > 0 ? `${prompt}\n\n${blocks.join("\n\n")}` : prompt;
}
import type { LiveStreamOptions, LivePatchOptions, StreamedLivePatch } from "./liveOptions";
export type { LiveStreamOptions, LivePatchOptions, StreamedLivePatch };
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
export async function streamReviewedLiteral(input:{value:string;instruction:string}, signal:AbortSignal, route:ReviewedRoute):Promise<string> {
  if (signal.aborted) throw abortError();
  if (browserSessionKey) throw changedDestination();
  return readReviewedLiteral(await postApproved(input,route,signal), signal);
}
/** Browser-only direct provider stream, reusing the live title contract. */
async function streamBrowserProgram(config: LiveKeyConfig, options: LiveStreamOptions, attachments?: LiveAttachmentPart[]): Promise<StreamedProgram> {
  const startedAt = now();
  let announced: string | null = null;
  const announce = (code: string): string => {
    const title = extractTitleFromOpenUi(code, options.prompt);
    if (announced !== title) { announced = title; options.onMeta?.({ scenarioId: LIVE_SCENARIO_ID, title, engine: "live-gateway" }); }
    return title;
  };
  const result = await streamBrowserCompletion({
    config, prompt: promptWithTextAttachments(options.prompt, attachments), currentCode: options.currentCode, signal: options.signal, approved:options.reviewedSelection,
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
  if (!response.ok) throw await readHttpError(response);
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
    const proxied = await tryProxyStream(options, browserKey, extra);
    if (proxied !== null) return proxied;
    return streamBrowserProgram(browserKey, options, attachments);
  }
  const startedAt = now();
  // The server honours a STRICT addendum too (the desktop notebook relies on it).
  const sent = options.systemAddendum ? { ...extra, systemAddendum: options.systemAddendum } : extra;
  const response = await postLiveRequest(options.prompt, options.currentCode, options.model, options.signal, undefined, sent);
  if (!response.ok) throw await readHttpError(response);
  return consumeLiveSse(response, options, startedAt);
}
/** Explicit excerpts are one-shot. Ordinary requests get one buffered repair for blocking errors. */
export async function streamLiveOpenUi(options: LiveStreamOptions): Promise<StreamedProgram> {
  const consumed = consumeNextLiveAttachments();
  // Linked (demo) accounts travel read-only with the questions that are about them.
  const mailed = { ...options, prompt: withConnectors(options.prompt) };
  const request: LiveRequestOptions = consumed ? { ...mailed, attachments: consumed } : mailed;
  const first = await streamLiveOnce(request.reviewedSelection ? { ...request, currentCode: undefined } : request);
  const check = creationCheck(options.prompt, options.reviewedSelection);
  const validation = check(first.code);
  if (options.signal.aborted || !hasBlockingErrors(validation)) return first;
  if (options.reviewedSelection) throw new LiveStreamError({ type: "parse_error", message: "The response is incomplete. Review the selection before retrying." });
  options.onRepair?.();
  let repaired: StreamedProgram;
  try {
    repaired = await streamLiveOnce({ ...request, approvedCreation: undefined, prompt: buildRepairPrompt(options.prompt, first.code, validation.errors), currentCode: first.code, onChunk: () => undefined, onMeta: () => undefined });
  } catch {
    if (options.signal.aborted) throw abortError();
    throw afterUnsuccessfulRepair(validation.errors);
  }
  const repairedValidation = check(repaired.code);
  if (!repairedValidation.ok && hasBlockingErrors(repairedValidation)) throw afterUnsuccessfulRepair(repairedValidation.errors);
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
  const guard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction, liveState: options.liveState });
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
      const repairedGuard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction, liveState: options.liveState });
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
