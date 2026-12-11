import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stateless live proxy for static deployments (Vercel Node.js runtime).
 * Prompts are read from the synced `engine-rs/prompts/*.txt` files; keys
 * resolve per request (ephemeral BYOK, else server env) and never persist.
 */
const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
const OPENAI_BASE_URL = "https://api.openai.com/v1";
const GATEWAY_DEFAULT_MODEL = "openai/gpt-4.1-mini";
const OPENAI_DEFAULT_MODEL = "gpt-4.1-mini";
const DEFAULT_MODELS = ["openai/gpt-4.1-mini", "openai/gpt-4.1", "openai/gpt-5", "openai/gpt-5-mini", "anthropic/claude-sonnet-4", "anthropic/claude-sonnet-5", "gpt-4.1-mini", "gpt-4.1"];
const MAX_HISTORY = 6;
const MAX_CODE_CHARS = 8000;
const MAX_PROMPT_CHARS = 16000;
const MAX_TITLE_CHARS = 160;
const MAX_ERROR_CHARS = 400;
type Provider = "openui-gateway" | "openai-compatible" | "none";
type ChatProvider = Exclude<Provider, "none">;
export interface LiveStatusPayload { ok: true; available: boolean; provider: Provider; model: string; models: string[]; source: "env" | "none"; statelessProxy: true }
interface EnvLike { THESYS_API_KEY?: string; OPENUI_API_KEY?: string; OPENAI_API_KEY?: string; OPENUI_BASE_URL?: string; OPENUI_MODEL?: string }
interface ResolvedConfig { apiKey: string; provider: ChatProvider; baseUrl: string; defaultModel: string }
interface ChatMessage { role: string; content: string }
interface StreamMeta { scenarioId: string; title: string; engine: "live-gateway"; totalLines: number }

function cleanString(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function clip(text: string, limit: number): string { return text.length <= limit ? text : `${text.slice(0, limit)}…`; }
function modelsWith(model: string): string[] { const models = [...DEFAULT_MODELS]; if (model.length > 0 && !models.includes(model)) models.push(model); return models; }
function trimBase(base: string): string { return base.replace(/\/+$/, ""); }
function isThesysGatewayBase(value: string): boolean {
  try { const hostname = new URL(value).hostname.toLowerCase(); return hostname === "thesys.dev" || hostname.endsWith(".thesys.dev"); } catch { return false; }
}
function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
function errorResponse(status: number, type: string, message: string): Response { return jsonResponse(status, { ok: false, error: { type, message } }); }
function availableStatus(provider: ChatProvider, model: string): LiveStatusPayload { return { ok: true, available: true, provider, model, models: modelsWith(model), source: "env", statelessProxy: true }; }

function isPublicIpv4(host: string): boolean {
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)) return false;
  if ((a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0)) return false;
  if ((a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0)) return false;
  return true;
}
/** SSRF guard for caller BYOK bases: public https hosts only (no private/internal names). */
export function isPublicHttpsBaseUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return false; }
  if (url.protocol !== "https:" || url.username.length > 0 || url.password.length > 0) return false;
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
  if (host.length === 0 || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (host.includes(":")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isPublicIpv4(host);
  return host.includes(".") && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host);
}

function resolveFromEnv(env: EnvLike): { status: LiveStatusPayload; config: ResolvedConfig | null } {
  const get = (key: keyof EnvLike): string => cleanString(env[key]);
  const requested = get("OPENUI_MODEL");
  const customBase = get("OPENUI_BASE_URL");
  const thesys = get("THESYS_API_KEY");
  if (thesys.length > 0) {
    const custom = customBase.length > 0 && !isThesysGatewayBase(customBase) ? customBase : null;
    const provider: ChatProvider = custom === null ? "openui-gateway" : "openai-compatible";
    const model = requested.length > 0 ? requested : GATEWAY_DEFAULT_MODEL;
    const baseUrl = trimBase(custom ?? (customBase.length > 0 ? customBase : GATEWAY_BASE_URL));
    return { status: availableStatus(provider, model), config: { apiKey: thesys, provider, baseUrl, defaultModel: model } };
  }
  const openai = get("OPENUI_API_KEY") || get("OPENAI_API_KEY");
  if (openai.length > 0) {
    const model = requested.length > 0 ? requested : OPENAI_DEFAULT_MODEL;
    const baseUrl = trimBase(customBase.length > 0 ? customBase : OPENAI_BASE_URL);
    return { status: availableStatus("openai-compatible", model), config: { apiKey: openai, provider: "openai-compatible", baseUrl, defaultModel: model } };
  }
  const status: LiveStatusPayload = { ok: true, available: false, provider: "none", model: "", models: [...DEFAULT_MODELS], source: "none", statelessProxy: true };
  return { status, config: null };
}
/** Public status payload for `GET /api/live` — never contains a key. */
export function buildLiveStatus(env: EnvLike): LiveStatusPayload { return resolveFromEnv(env).status; }
function readSystemPrompt(provider: ChatProvider): string {
  const file = provider === "openui-gateway" ? "cloud-prompt.txt" : "direct-prompt.txt";
  return readFileSync(join(process.cwd(), "engine-rs/prompts", file), "utf8");
}
function buildMessages(record: Record<string, unknown>, prompt: string, system: string): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: "system", content: system }];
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
  messages.push({ role: "user", content: prompt });
  return messages;
}
function chunkContent(record: Record<string, unknown>): string {
  if (!Array.isArray(record.choices) || !isRecord(record.choices[0])) return "";
  const choice = record.choices[0];
  for (const part of [choice.delta, choice.message]) if (isRecord(part) && typeof part.content === "string" && part.content.length > 0) return part.content;
  return typeof choice.text === "string" ? choice.text : "";
}
function frameText(event: string, data: unknown): string { return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; }

/** Re-emits upstream OpenAI SSE deltas as Forma meta/delta/error/done frames. */
function streamUpstream(body: ReadableStream<Uint8Array>, meta: StreamMeta): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let finished = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string): void => { if (!finished) controller.enqueue(encoder.encode(text)); };
      const finish = (): void => { if (finished) return; finished = true; controller.close(); };
      const fail = (type: string, message: string): void => { send(frameText("error", { error: { type, message } })); finish(); };
      send(frameText("meta", meta));
      void (async (): Promise<void> => {
        let buffer = "";
        let dataLines: string[] = [];
        const emit = (data: string): void => {
          const trimmed = data.trim();
          if (trimmed.length === 0 || finished) return;
          if (trimmed === "[DONE]") { send(frameText("done", { ok: true })); finish(); return; }
          let parsed: unknown;
          try { parsed = JSON.parse(trimmed); } catch { return; }
          if (!isRecord(parsed)) return;
          if (parsed.error !== undefined && parsed.error !== null) { send(frameText("error", { error: parsed.error })); finish(); return; }
          const delta = chunkContent(parsed);
          if (delta.length > 0) send(frameText("delta", { delta }));
        };
        try {
          reader = body.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newline = buffer.indexOf("\n");
            while (newline >= 0 && !finished) {
              const line = buffer.slice(0, newline).replace(/\r$/, "");
              buffer = buffer.slice(newline + 1);
              if (line.length === 0 && dataLines.length > 0) { emit(dataLines.join("\n")); dataLines = []; }
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
              newline = buffer.indexOf("\n");
            }
            if (finished) break;
          }
          if (!finished) {
            buffer += decoder.decode();
            if (dataLines.length === 0 && buffer.trim().startsWith("data:")) dataLines.push(buffer.trim().slice(5).replace(/^ /, ""));
            if (dataLines.length > 0) emit(dataLines.join("\n"));
            if (!finished) { send(frameText("done", { ok: true })); finish(); }
          }
        } catch { if (!finished) fail("stream_error", "The live stream failed."); }
        finally { if (reader) { await reader.cancel().catch(() => undefined); reader.releaseLock(); } }
      })();
    },
    cancel() { finished = true; void reader?.cancel().catch(() => undefined); },
  });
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
    return { apiKey: byokKey, provider, baseUrl: trimBase(baseRaw.length > 0 ? baseRaw : fallbackBase), defaultModel: model };
  }
  const envConfig = resolveFromEnv(process.env).config;
  if (envConfig === null) return errorResponse(503, "missing_api_key", "No live API key is configured. Set THESYS_API_KEY or OPENAI_API_KEY, or paste a key in Forma.");
  return { ...envConfig, defaultModel: cleanString(record.model) || envConfig.defaultModel };
}

/** `GET /api/live` — also serves `/api/live/status` via the Vercel rewrite. */
export async function GET(): Promise<Response> { return jsonResponse(200, buildLiveStatus(process.env)); }
export async function OPTIONS(): Promise<Response> { return new Response(null, { status: 204, headers: { Allow: "GET, POST, OPTIONS", "Cache-Control": "no-store" } }); }

/** `POST /api/live` — streams one OpenUI program through the stateless proxy. */
export async function POST(request: Request): Promise<Response> {
  let parsedBody: unknown;
  try { parsedBody = await request.json(); } catch { return errorResponse(400, "invalid_json", "Request body must be valid JSON."); }
  const record: Record<string, unknown> = isRecord(parsedBody) ? parsedBody : {};
  const prompt = cleanString(record.prompt);
  if (prompt.length === 0) return errorResponse(400, "invalid_request", "Prompt cannot be empty.");
  if (prompt.length > MAX_PROMPT_CHARS) return errorResponse(400, "invalid_request", "Prompt is too long.");
  const resolved = resolveRequestConfig(record);
  if (resolved instanceof Response) return resolved;
  let systemPrompt: string;
  try { systemPrompt = readSystemPrompt(resolved.provider); } catch { return errorResponse(500, "prompt_unavailable", "The live system prompt is unavailable."); }
  let upstream: Response;
  try {
    upstream = await fetch(`${resolved.baseUrl}/chat/completions`, {
      method: "POST", redirect: "error", signal: request.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: `Bearer ${resolved.apiKey}` },
      body: JSON.stringify({ model: resolved.defaultModel, stream: true, messages: buildMessages(record, prompt, systemPrompt) }),
    });
  } catch { return errorResponse(502, "upstream_error", "Cannot reach the upstream provider."); }
  if (!upstream.ok) return upstreamErrorResponse(upstream);
  if (upstream.body === null) return errorResponse(502, "upstream_error", "The upstream provider returned no stream.");
  const firstLine = prompt.split("\n")[0] ?? "Live surface";
  const meta: StreamMeta = { scenarioId: clip(cleanString(record.scenarioId) || "live", 64), title: clip(firstLine.length > 0 ? firstLine : "Live surface", MAX_TITLE_CHARS), engine: "live-gateway", totalLines: 0 };
  const stream = streamUpstream(upstream.body, meta);
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" } });
}
