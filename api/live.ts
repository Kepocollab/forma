import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkServerRateLimit, extractClientIp, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS } from "./rateLimit.js";
import { streamUpstream, type StreamMeta } from "../server/liveSse.js";
import { describeReviewedRoute, describeReviewedRoutes, hasDuplicateKeys, parseApprovedEdit, parseApprovedVariant, parseReviewedRequest, sameReviewedRoute, type ReviewedRoute } from "../server/reviewedLive.js";
import { curatedModelsForBase, DEFAULT_MODELS, ENV_FALLBACKS, GATEWAY_BASE_URL, GATEWAY_DEFAULT_MODEL, isOpenCodeBase, isThesysGatewayBase, OPENAI_BASE_URL, OPENAI_DEFAULT_MODEL, OPENCODE_DEFAULT_MODEL, openCodeSessionHeaders, reasoningEffortFor } from "../server/providerModels.js";

export { DEFAULT_MODELS, GATEWAY_DEFAULT_MODEL };
const MAX_HISTORY = 6;
const MAX_CODE_CHARS = 8000;
const MAX_PROMPT_CHARS = 16000;
const MAX_TITLE_CHARS = 160;
const MAX_ERROR_CHARS = 400;
const MAX_ATTACHMENTS = 6;
const MAX_ATTACHMENT_TEXT_CHARS = 24_000;
const MAX_ATTACHMENT_IMAGE_CHARS = 2_500_000;
const IMAGE_DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
type Provider = "openui-gateway" | "openai-compatible" | "none";
type ChatProvider = Exclude<Provider, "none">;
export interface LiveStatusPayload { ok: true; available: boolean; provider: Provider; model: string; models: string[]; source: "env" | "none"; statelessProxy: true; reviewedRoute?: ReviewedRoute; reviewedRoutes?: Record<string, ReviewedRoute>; supportsApprovedVariant?: true; supportsApprovedField?: true; supportsApprovedEdit?: true; supportsCreationRevision?: true }
interface EnvLike { OPENCODE_API_KEY?: string; OPENCODE_BASE_URL?: string; THESYS_API_KEY?: string; OPENUI_API_KEY?: string; OPENAI_API_KEY?: string; OPENROUTER_API_KEY?: string; DEEPSEEK_API_KEY?: string; GEMINI_API_KEY?: string; ANTHROPIC_API_KEY?: string; GROQ_API_KEY?: string; MISTRAL_API_KEY?: string; OPENUI_BASE_URL?: string; OPENUI_MODEL?: string; FORMA_OPENUI_MODEL?: string; FORMA_HONOR_OPENUI_MODEL?: string; FORMA_LIVE_MODELS?: string; OPENUI_ALLOWED_MODELS?: string }
interface ResolvedConfig { apiKey: string; provider: ChatProvider; baseUrl: string; defaultModel: string; models?: string[]; byok?: boolean }
type ChatContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
interface ChatMessage { role: "system" | "user" | "assistant"; content: string | ChatContentPart[] }
interface CleanAttachment { label: string; dataUrl?: string; text?: string }
/** Strictly validates optional `attachments` from the request body (max 6, safe image data URLs, clipped text). */
function readAttachments(value: unknown): CleanAttachment[] {
  if (!Array.isArray(value)) return [];
  const out: CleanAttachment[] = [];
  for (const raw of value.slice(0, MAX_ATTACHMENTS)) {
    if (!isRecord(raw)) continue;
    const label = clip(cleanString(raw.label).replace(/[\r\n]+/g, " "), 80) || "Attachment";
    const kind = cleanString(raw.kind);
    const url = typeof raw.dataUrl === "string" ? raw.dataUrl.trim() : "";
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    if (kind === "image" && url.length > 0 && url.length <= MAX_ATTACHMENT_IMAGE_CHARS && IMAGE_DATA_URL.test(url)) out.push({ label, dataUrl: url });
    else if (kind === "text" && text.length > 0) out.push({ label, text: clip(text, MAX_ATTACHMENT_TEXT_CHARS) });
  }
  return out;
}
function cleanString(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function clip(text: string, limit: number): string { return text.length <= limit ? text : `${text.slice(0, limit)}…`; }
/** Server-key allowlist: FORMA_LIVE_MODELS / OPENUI_ALLOWED_MODELS, else curated flash models for the active provider. */
function serverAllowlist(env: EnvLike, defaultModel: string, baseUrl = GATEWAY_BASE_URL): string[] {
  const raw = cleanString(env.FORMA_LIVE_MODELS) || cleanString(env.OPENUI_ALLOWED_MODELS);
  const listed = raw.split(",").map((model) => model.trim()).filter((model) => model.length > 0);
  const curated = curatedModelsForBase(baseUrl);
  const models = listed.length > 0 ? listed : curated.length > 0 ? curated : (defaultModel ? [] : [...DEFAULT_MODELS]);
  if (defaultModel.length > 0 && !models.includes(defaultModel)) models.unshift(defaultModel);
  return models;
}
function trimBase(base: string): string { return base.replace(/\/+$/, ""); }
function jsonResponse(status: number, payload: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}
function errorResponse(status: number, type: string, message: string): Response { return jsonResponse(status, { ok: false, error: { type, message } }); }
function availableStatus(provider: ChatProvider, model: string, models: string[]): LiveStatusPayload { return { ok: true, available: true, provider, model, models, source: "env", statelessProxy: true }; }
function isPublicIpv4(host: string): boolean {
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)) return false;
  if ((a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0)) return false;
  return !((a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0));
}
/** SSRF guard for caller BYOK bases: public https hosts only (no private/internal names). */
export function isPublicHttpsBaseUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return false; }
  if (url.protocol !== "https:" || url.username.length > 0 || url.password.length > 0) return false;
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
  if (host.length === 0 || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.includes(":")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isPublicIpv4(host);
  return host.includes(".") && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host);
}
function resolveFromEnv(env: EnvLike): { status: LiveStatusPayload; config: ResolvedConfig | null } {
  const get = (key: keyof EnvLike): string => cleanString(env[key]);
  const requested = get("OPENUI_MODEL"), customBase = get("OPENUI_BASE_URL"), opencode = get("OPENCODE_API_KEY");
  const opencodeBase = get("OPENCODE_BASE_URL") || (customBase.length > 0 && isOpenCodeBase(customBase) ? customBase : "");
  if (opencode.length > 0 && opencodeBase.length > 0 && isPublicHttpsBaseUrl(opencodeBase)) {
    const baseUrl = trimBase(opencodeBase), models = [OPENCODE_DEFAULT_MODEL];
    return { status: availableStatus("openai-compatible", OPENCODE_DEFAULT_MODEL, models), config: { apiKey: opencode, provider: "openai-compatible", baseUrl, defaultModel: OPENCODE_DEFAULT_MODEL, models } };
  }
  const thesys = get("THESYS_API_KEY");
  if (thesys.length > 0) {
    const custom = customBase.length > 0 && !isThesysGatewayBase(customBase) ? customBase : null;
    const provider: ChatProvider = custom === null ? "openui-gateway" : "openai-compatible";
    const model = get("FORMA_OPENUI_MODEL") || requested || GATEWAY_DEFAULT_MODEL;
    const baseUrl = trimBase(custom ?? (customBase.length > 0 ? customBase : GATEWAY_BASE_URL));
    const models = serverAllowlist(env, model, baseUrl);
    return { status: availableStatus(provider, model, models), config: { apiKey: thesys, provider, baseUrl, defaultModel: model, models } };
  }
  const openai = get("OPENUI_API_KEY") || get("OPENAI_API_KEY");
  if (openai.length > 0) {
    const model = requested.length > 0 ? requested : OPENAI_DEFAULT_MODEL;
    const baseUrl = trimBase(customBase.length > 0 ? customBase : OPENAI_BASE_URL);
    const models = serverAllowlist(env, model, baseUrl);
    return { status: availableStatus("openai-compatible", model, models), config: { apiKey: openai, provider: "openai-compatible", baseUrl, defaultModel: model, models } };
  }
  for (const [key, fallbackBase, fallbackModel] of ENV_FALLBACKS) {
    const apiKey = get(key); if (apiKey.length === 0) continue;
    const model = requested.length > 0 ? requested : fallbackModel, baseUrl = trimBase(customBase.length > 0 ? customBase : fallbackBase);
    const models = serverAllowlist(env, model, baseUrl);
    return { status: availableStatus("openai-compatible", model, models), config: { apiKey, provider: "openai-compatible", baseUrl, defaultModel: model, models } };
  }
  const status: LiveStatusPayload = { ok: true, available: false, provider: "none", model: "", models: serverAllowlist(env, "", GATEWAY_BASE_URL), source: "none", statelessProxy: true };
  return { status, config: null };
}
/** Public status payload for `GET /api/live` — never contains a key. */
export function buildLiveStatus(env: EnvLike): LiveStatusPayload {
  const { status, config } = resolveFromEnv(env);
  const reviewedRoute = config ? describeReviewedRoute(config) : undefined;
  const reviewedRoutes = config ? describeReviewedRoutes(config, status.models) : undefined;
  return { ...status, supportsApprovedVariant: true, supportsApprovedField: true, supportsApprovedEdit: true, supportsCreationRevision: true, ...(reviewedRoute ? { reviewedRoute } : {}), ...(reviewedRoutes ? { reviewedRoutes } : {}) };
}
type PromptKind = ChatProvider | "reviewed" | "approved-edit-direct" | "approved-edit-cloud";
const promptCache = new Map<PromptKind, string>();
function readSystemPrompt(provider: PromptKind): string {
  const cached = promptCache.get(provider);
  if (cached !== undefined) return cached;
  const file = provider === "reviewed" ? "reviewed-prompt.txt" : provider === "openui-gateway" ? "cloud-prompt.txt" : "direct-prompt.txt";
  const text = provider === "approved-edit-cloud" || provider === "approved-edit-direct"
    ? readSystemPrompt(provider === "approved-edit-cloud" ? "openui-gateway" : "openai-compatible") + "\n\n" + readFileSync(join(process.cwd(), "engine-rs/prompts", "approved-edit-prompt.txt"), "utf8")
    : readFileSync(join(process.cwd(), "engine-rs/prompts", file), "utf8");
  promptCache.set(provider, text);
  return text;
}
const PATCH_ADDENDUM = [
  "PATCH MODE — surgical refinement of the current surface (the previous assistant message).",
  "Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. `root = Surface([...])` or its board line, if you add a child reference) so the host can merge them into the living surface in place.",
  "NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing `$state` variable names across all 36 Outils unless you intentionally add new ones.",
  "NEVER drop untouched children from `root = Surface([...])`. When refining an existing block, patch its existing variable names in place: update `WeightedMatrix` criteria/candidates by their existing statement names (keeping untouched `MatrixCriterion`/`MatrixCandidate` rows), `BudgetSplit` slices by their existing `BudgetSlice` names, `NotebookBoard` lines in place, and any `ChecklistBoard`/`TimelineBoard`/`DataTable` row under its existing statement name, id, and `$binding`.",
  "Do not reattach a patched child row to `root`.",
  "Match the user domain and units verbatim, and keep every statement on a single line.",
].join("\n");
function isPatchMode(record: Record<string, unknown>): boolean { return cleanString(record.mode) === "patch"; }
function serializeLiveState(value: unknown): string {
  if (!isRecord(value) || Object.keys(value).length === 0) return "";
  return clip(JSON.stringify(value), 6000);
}
function patchUserMessage(record: Record<string, unknown>, prompt: string): string {
  const instruction = cleanString(record.instruction) || cleanString(record.label) || prompt;
  const parts = [`Patch the current surface in place: ${instruction}`];
  const patchId = cleanString(record.patchId), stateText = serializeLiveState(record.liveState);
  if (patchId.length > 0) parts.push(`Patch id: ${patchId}`);
  if (stateText.length > 0) parts.push(`Live $state: ${stateText}`);
  parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child), with no fences or prose.");
  return parts.join("\n");
}
function buildMessages(record: Record<string, unknown>, prompt: string, system: string): ChatMessage[] {
  const patch = isPatchMode(record), add = cleanString(record.systemAddendum);
  const sys = !patch && add.startsWith("STRICT:") ? add : patch ? `${system}\n\n${PATCH_ADDENDUM}` : add ? `${system}\n\n${add}` : system;
  const messages: ChatMessage[] = [{ role: "system", content: sys }];
  if (Array.isArray(record.history)) {
    for (const item of record.history.slice(-MAX_HISTORY)) {
      if (!isRecord(item)) continue;
      const role = cleanString(item.role);
      const content = cleanString(item.content);
      if ((role === "user" || role === "assistant") && content.length > 0) messages.push({ role, content: clip(content, MAX_CODE_CHARS) });
    }
  }
  const currentCode = cleanString(record.currentCode);
  if (currentCode.length > 0) messages.push({ role: "assistant", content: clip(currentCode, MAX_CODE_CHARS) });
  const attachments = readAttachments(record.attachments);
  let userText = patch ? patchUserMessage(record, prompt) : prompt;
  const textBlocks = attachments.filter((item) => item.text !== undefined).map((item) => `--- [${item.label}] ---\n${item.text}`);
  if (textBlocks.length > 0) userText = `${userText}\n\n${textBlocks.join("\n\n")}`;
  const imageUrls = attachments.flatMap((item) => (item.dataUrl ? [item.dataUrl] : []));
  const content: string | ChatContentPart[] = imageUrls.length > 0
    ? [{ type: "text", text: userText }, ...imageUrls.map((url): ChatContentPart => ({ type: "image_url", image_url: { url } }))]
    : userText;
  messages.push({ role: "user", content });
  return messages;
}
async function upstreamErrorResponse(upstream: Response): Promise<Response> {
  const status = upstream.status >= 100 && upstream.status < 600 ? upstream.status : 502;
  const raw = (await upstream.text().catch(() => "")).trim();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed) && parsed.error !== undefined && parsed.error !== null) return jsonResponse(status, { ok: false, error: parsed.error });
  } catch { /* Synthesize the upstream_error payload below. */ }
  const message = raw.length > 0 ? clip(`Upstream provider returned HTTP ${status}: ${raw}`, MAX_ERROR_CHARS) : `Upstream provider returned HTTP ${status} without a body.`;
  return errorResponse(status, "upstream_error", message);
}
const UPSTREAM_TIMEOUT_MS = 58_000;
const MAX_ADDENDUM_CHARS = 24_000;
/** 58s upstream guard kept live through SSE body consumption (under vercel.json maxDuration: 60). */
function upstreamSignal(requestSignal: AbortSignal): { signal: AbortSignal; isTimedOut: () => boolean; cleanup: () => void } {
  let timedOut = false;
  const controller = new AbortController();
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, UPSTREAM_TIMEOUT_MS);
  const forward = (): void => controller.abort();
  if (requestSignal.aborted) controller.abort(); else requestSignal.addEventListener("abort", forward, { once: true });
  const cleanup = (): void => { clearTimeout(timer); requestSignal.removeEventListener("abort", forward); };
  const timeoutSig = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) : undefined;
  const signal = typeof AbortSignal.any === "function" ? AbortSignal.any([requestSignal, controller.signal, ...(timeoutSig ? [timeoutSig] : [])]) : controller.signal;
  return { signal, isTimedOut: () => timedOut || Boolean(timeoutSig?.aborted), cleanup };
}
function resolveRequestConfig(record: Record<string, unknown>): ResolvedConfig | Response {
  const byok = isRecord(record.byok) ? record.byok : null;
  const byokKey = byok === null ? "" : cleanString(byok.apiKey);
  if (byokKey.length > 512) return errorResponse(400, "invalid_api_key", "apiKey must be a non-empty string under 512 characters.");
  if (byokKey.length > 0) {
    const providerRaw = cleanString(byok?.provider);
    if (providerRaw.length > 0 && providerRaw !== "openui-gateway" && providerRaw !== "openai-compatible") return errorResponse(400, "invalid_provider", "provider must be openui-gateway or openai-compatible.");
    const provider: ChatProvider = providerRaw === "openai-compatible" ? "openai-compatible" : "openui-gateway";
    const baseRaw = cleanString(byok?.baseUrl);
    if (baseRaw.length > 0 && !isPublicHttpsBaseUrl(baseRaw)) return errorResponse(400, "invalid_base_url", "baseUrl must be a public https:// URL.");
    const fallbackBase = provider === "openui-gateway" ? GATEWAY_BASE_URL : OPENAI_BASE_URL;
    const fallbackModel = provider === "openui-gateway" ? GATEWAY_DEFAULT_MODEL : OPENAI_DEFAULT_MODEL;
    const model = cleanString(record.model) || cleanString(byok?.model) || fallbackModel;
    return { apiKey: byokKey, provider, baseUrl: trimBase(baseRaw.length > 0 ? baseRaw : fallbackBase), defaultModel: model, byok: true };
  }
  const envConfig = resolveFromEnv(process.env).config;
  if (envConfig === null) return errorResponse(503, "missing_api_key", "No live API key is configured. Set THESYS_API_KEY or OPENAI_API_KEY, or paste a key in Forma.");
  const requestedModel = cleanString(record.model);
  if (requestedModel.length > 0 && !(envConfig.models ?? []).includes(requestedModel)) return errorResponse(400, "invalid_model", "Requested model is not in the server allowlist.");
  return { ...envConfig, defaultModel: requestedModel.length > 0 ? requestedModel : envConfig.defaultModel };
}

/** `GET /api/live` — also serves `/api/live/status` via the Vercel rewrite. */
export async function GET(): Promise<Response> { return jsonResponse(200, buildLiveStatus(process.env)); }
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, OPTIONS", "Cache-Control": "no-store" } }); }

/** `POST /api/live` — streams one OpenUI program through the stateless proxy. */
export async function POST(request: Request): Promise<Response> {
  let rawBody: string, parsedBody: unknown;
  try { rawBody = await request.text(); parsedBody = JSON.parse(rawBody); } catch { return errorResponse(400, "invalid_json", "Request body must be valid JSON."); }
  const record: Record<string, unknown> = isRecord(parsedBody) ? parsedBody : {};
  const requestedCreation = Object.hasOwn(record, "approvedCreation");
  const creation = requestedCreation && Object.keys(record).length === 3 && record.currentCode === null && record.model === null &&
    !hasDuplicateKeys(rawBody) ? parseApprovedVariant({approvedVariant:record.approvedCreation,currentCode:null,model:null}) : undefined;
  if (requestedCreation && (!creation || creation.route.source !== "env")) {
    return errorResponse(409, "reviewed_route_changed", "The creation route or request cannot be verified.");
  }
  const edit = creation ? undefined : parseApprovedEdit(record, rawBody);
  if (edit === null) return errorResponse(400, "approved_edit_invalid", "Only the approved reference program and instruction can be sent.");
  const variant = creation || edit ? undefined : parseApprovedVariant(record);
  if (variant === null) return errorResponse(400, "approved_variant_invalid", "Only the approved text can be sent to create this variant.");
  const reviewed = creation || edit || variant ? undefined : parseReviewedRequest(record);
  if (reviewed === null) return errorResponse(400, "reviewed_request_invalid", "Only the approved value and instruction can be sent.");
  const approved = creation ?? edit ?? variant ?? reviewed;
  const prompt = approved?.input ?? (cleanString(record.prompt) || (isPatchMode(record) ? cleanString(record.instruction) || cleanString(record.label) : ""));
  if (prompt.length === 0) return errorResponse(400, "invalid_request", "Prompt cannot be empty.");
  if (prompt.length > MAX_PROMPT_CHARS) return errorResponse(400, "invalid_request", `Prompt exceeds ${MAX_PROMPT_CHARS} characters. Narrow the linked window or files and retry.`);
  const rawAddendum = cleanString(record.systemAddendum);
  if (!approved && !isPatchMode(record) && rawAddendum.length > MAX_ADDENDUM_CHARS) return errorResponse(400, "invalid_request", "System instructions are too long.");
  const baseEnv = approved ? resolveFromEnv(process.env).config : null;
  const approvedResolved = approved && baseEnv && (baseEnv.models ?? [baseEnv.defaultModel]).includes(approved.route.model) ? { ...baseEnv, defaultModel: approved.route.model } : baseEnv;
  const resolved = approved ? approvedResolved : resolveRequestConfig(record);
  if (resolved instanceof Response) return resolved;
  const expectedRoute = resolved && approved && baseEnv ? describeReviewedRoute(resolved, baseEnv.defaultModel) : undefined;
  if (resolved === null || approved && !sameReviewedRoute(approved.route, expectedRoute)) return errorResponse(409, "reviewed_route_changed", "The approved AI route changed. Review the new route before sending.");
  if (!resolved.byok) {
    const limit = checkServerRateLimit(extractClientIp(request.headers));
    if (!limit.allowed) return jsonResponse(429, { ok: false, error: { type: "rate_limited", message: `Free demo limit reached for this IP (${RATE_LIMIT_MAX_REQUESTS} live runs / ${Math.round(RATE_LIMIT_WINDOW_MS / 60_000)} min). Add your own free key in Live settings or continue in Instant mode.` } }, { "Retry-After": String(limit.retryAfterSec) });
  }
  const strictSys = !approved && !isPatchMode(record) && rawAddendum.startsWith("STRICT:");
  let systemPrompt: string;
  const useCloudAutofix = isThesysGatewayBase(resolved.baseUrl) || resolved.provider === "openui-gateway";
  const promptKind: PromptKind = reviewed ? "reviewed" : edit ? (useCloudAutofix ? "approved-edit-cloud" : "approved-edit-direct") : useCloudAutofix ? "openui-gateway" : resolved.provider;
  try { systemPrompt = strictSys ? rawAddendum : readSystemPrompt(promptKind); } catch { return errorResponse(500, "prompt_unavailable", "The live system prompt is unavailable."); }
  const messages: ChatMessage[] = approved
    ? [{ role: "system", content: systemPrompt }, ...(edit ? [{ role: "assistant" as const, content: edit.program }] : []), { role: "user", content: prompt }]
    : buildMessages(record, prompt, systemPrompt);
  let upstream: Response;
  const timeout = upstreamSignal(request.signal);
  const effort = reasoningEffortFor(resolved.defaultModel, resolved.baseUrl);
  const extraHeaders = openCodeSessionHeaders(resolved.baseUrl, resolved.apiKey, extractClientIp(request.headers));
  try {
    upstream = await fetch(`${resolved.baseUrl}/chat/completions`, {
      method: "POST", redirect: "error", signal: timeout.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: `Bearer ${resolved.apiKey}`, ...extraHeaders },
      body: JSON.stringify({ model: resolved.defaultModel, stream: true, ...(effort ? { reasoning_effort: effort } : {}), messages }),
    });
  } catch (error) {
    const isTimeout = timeout.isTimedOut() || (error instanceof Error && (error.name === "TimeoutError" || (error.name === "AbortError" && !request.signal.aborted)));
    timeout.cleanup();
    return isTimeout ? errorResponse(504, "upstream_timeout", "Upstream provider timed out.") : errorResponse(502, "upstream_error", "Cannot reach the upstream provider.");
  }
  if (!upstream.ok) { timeout.cleanup(); return upstreamErrorResponse(upstream); }
  if (!/^text\/event-stream(?:;|$)/iu.test(upstream.headers.get("content-type") ?? "")) {
    timeout.cleanup(); await upstream.body?.cancel().catch(() => undefined);
    return errorResponse(502, "upstream_format", "The upstream provider did not return an event stream.");
  }
  if (upstream.body === null) { timeout.cleanup(); return errorResponse(502, "upstream_error", "The upstream provider returned no stream."); }
  const firstLine = edit ? "Approved edit" : reviewed ? "Text suggestion" : variant ? "Approved variant" : prompt.split("\n")[0] ?? "Live surface";
  const meta: StreamMeta = { scenarioId: edit ? "approved-edit" : clip(cleanString(record.scenarioId) || "live", 64), title: clip(firstLine.length > 0 ? firstLine : "Live surface", MAX_TITLE_CHARS), engine: "live-gateway", totalLines: 0 };
  const stream = streamUpstream(upstream.body, meta, reviewed ? 192 * 1024 : approved ? 1024 * 1024 : undefined, Boolean(reviewed), { onClose: timeout.cleanup, isTimedOut: timeout.isTimedOut });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", ...(creation ? { "X-Forma-Creation-Revision":creation.route.revision } : {}) } });
}
