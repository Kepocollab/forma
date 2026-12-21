import { buildCloudSystemPrompt, buildDirectSystemPrompt } from "@/openui/systemPrompt";
import {
  GATEWAY_BASE_URL,
  LiveStreamError,
  OPENAI_BASE_URL,
  defaultModelFor,
  parseErrorPayload,
} from "./liveShared";
import {
  VISION_UNAVAILABLE_NOTE,
  composeBrowserSystemPrompt,
  hasLassoImage,
  hasTextAttachments,
  isVisionUnsupportedError,
  promptWithTextAttachments,
  scrubDataUrls,
  serializeLiveState,
} from "./livePatchHelpers";
import { normalizeOpenUiSyntax } from "./liveRepair";
import { readSseStream, SseIdleTimeout, type SseFrame } from "./sse";
import { abortError, createStreamCoalescer, fetchWithTimeout, hasUsableProgram, now } from "./transport";
import type { LiveAttachmentPart, LiveKeyConfig } from "./types";

const CONNECT_TIMEOUT_MS = 48_000;

interface OpenAiFrame {
  delta: string;
  done: boolean;
  error: { type: string; message: string } | null;
}

function contentOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const content = (value as Record<string, unknown>).content;
  return typeof content === "string" ? content : "";
}

function readOpenAiFrame(frame: SseFrame): OpenAiFrame {
  const data = frame.data.trim();
  if (data === "[DONE]") return { delta: "", done: true, error: null };
  if (data.length === 0) return { delta: "", done: false, error: null };
  try {
    const parsed: unknown = JSON.parse(data);
    if (typeof parsed !== "object" || parsed === null) return { delta: "", done: false, error: null };
    const record = parsed as Record<string, unknown>;
    const error = record.error;
    if (typeof error === "object" && error !== null) {
      const { type, message } = error as Record<string, unknown>;
      return {
        delta: "",
        done: true,
        error: {
          type: typeof type === "string" ? type : "live_error",
          message: typeof message === "string" ? message : "The provider rejected the stream.",
        },
      };
    }
    const choices = record.choices;
    if (!Array.isArray(choices)) return { delta: "", done: false, error: null };
    const first = choices[0];
    if (typeof first !== "object" || first === null) return { delta: "", done: false, error: null };
    const choice = first as Record<string, unknown>;
    const delta = contentOf(choice.delta) || contentOf(choice.message);
    const text = typeof choice.text === "string" ? choice.text : "";
    return { delta: delta || text, done: false, error: null };
  } catch {
    return { delta: "", done: false, error: null };
  }
}

export interface BrowserStreamOptions {
  config: LiveKeyConfig;
  approved?: boolean;
  mode?: "surface" | "patch";
  prompt: string;
  currentCode?: string;
  history?: ReadonlyArray<{ readonly role: "user" | "assistant"; readonly content: string }>;
  patchId?: string;
  label?: string;
  instruction?: string;
  liveState?: Record<string, unknown>;
  attachments?: readonly LiveAttachmentPart[];
  systemAddendum?: string;
  rawText?: boolean;
  signal: AbortSignal;
  onCode: (code: string, ttfcMs: number | null) => void;
}

function buildBrowserPatchPrompt(options: BrowserStreamOptions): string {
  const instruction = options.instruction?.trim() || options.label?.trim() || options.prompt.trim();
  const parts = [`Patch the current surface in place: ${instruction}`];
  const patchId = options.patchId?.trim() ?? "";
  const stateText = serializeLiveState(options.liveState);
  if (patchId.length > 0) parts.push(`Patch id: ${patchId}`);
  if (stateText.length > 0) parts.push(`Live $state: ${stateText}`);
  parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child), with no fences or prose.");
  return parts.join("\n");
}

function buildHttpError(status: number, raw: string): LiveStreamError {
  const safe = scrubDataUrls(raw);
  const parsed = parseErrorPayload(safe);
  if (parsed) return new LiveStreamError({ ...parsed, status });
  const message = safe.trim().length > 0 ? safe.trim() : `Live gateway rejected the request (HTTP ${status}).`;
  return new LiveStreamError({ type: "http_error", message, status });
}

/**
 * Direct BYOK / Gateway streaming for the static web demo: the key stays in
 * page RAM, the prompt is built with the same OpenUI system prompts as Rust,
 * and OpenAI SSE chunks are accumulated into one OpenUI Lang program.
 */
export async function streamBrowserCompletion(
  options: BrowserStreamOptions,
): Promise<{ code: string; ttfcMs: number | null }> {
  const startedAt = now();
  const gateway = options.config.provider === "openui-gateway";
  const base = (options.config.baseUrl?.trim() || (gateway ? GATEWAY_BASE_URL : OPENAI_BASE_URL)).replace(/\/+$/, "");
  const model = options.config.model?.trim() || defaultModelFor(options.config.provider);
  const basePrompt = gateway ? buildCloudSystemPrompt() : buildDirectSystemPrompt();
  const sysContent = composeBrowserSystemPrompt(basePrompt, options.systemAddendum, options.mode);
  const hasPatchFields = options.instruction !== undefined || options.label !== undefined || options.patchId !== undefined || options.liveState !== undefined;
  const baseUserPrompt = options.mode === "patch" && hasPatchFields ? buildBrowserPatchPrompt(options) : options.prompt;
  const userText = promptWithTextAttachments(baseUserPrompt, options.attachments);
  const imageUrls = (options.attachments ?? []).flatMap((part) => (part.kind === "image" && part.dataUrl?.trim() ? [part.dataUrl.trim()] : []));
  const userContent = imageUrls.length > 0
    ? [{ type: "text", text: userText }, ...imageUrls.map((url) => ({ type: "image_url", image_url: { url } }))]
    : userText;
  const historyMsgs = (options.history ?? [])
    .slice(-6)
    .filter((t) => (t.role === "user" || t.role === "assistant") && t.content.trim().length > 0)
    .map((t) => ({ role: t.role, content: t.content.trim().slice(0, 8000) }));
  const messages = [
    { role: "system", content: sysContent },
    ...historyMsgs,
    ...(options.currentCode ? [{ role: "assistant", content: options.currentCode }] : []),
    { role: "user", content: userContent },
  ];

  let isOpenCode = false;
  try { const host = new URL(base).hostname.toLowerCase(); isOpenCode = host === "opencode.ai" || host.endsWith(".opencode.ai"); } catch { isOpenCode = false; }
  const reasoningEffort = isOpenCode || model === "deepseek-v4.1-flash"
    ? "high"
    : (model.endsWith("-free") || model.endsWith(":free") || model === "deepseek-flash" || model.includes("/deepseek-v4.1-flash") ? "low" : undefined);
  const sendCompletion = async (msgs: readonly unknown[]): Promise<Response> => {
    try {
      return await fetchWithTimeout(
        `${base}/chat/completions`,
        {
          method: "POST", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            Authorization: `Bearer ${options.config.apiKey}`,
            ...(isOpenCode ? { "x-opencode-session": "ses_forma_browser" } : {}),
          },
          body: JSON.stringify({ model, stream: true, ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}), messages: msgs }),
        },
        options.signal,
        CONNECT_TIMEOUT_MS,
      );
    } catch {
      if (options.signal.aborted) throw abortError();
      throw new LiveStreamError({
        type: "network_error",
        message: "Blocked by provider CORS in browser-only mode. Run TRAIT locally (npm start) or deploy with /api/live proxy.",
      });
    }
  };
  let response = await sendCompletion(messages);
  if (!response.ok) {
    const rawErr = await response.text().catch(() => "");
    if (imageUrls.length > 0 && isVisionUnsupportedError(response.status, rawErr)) {
      if (hasLassoImage(options.attachments) && !hasTextAttachments(options.attachments)) {
        throw new LiveStreamError({
          type: "vision_unsupported",
          message: "The active model does not support vision images and no extracted text is available.",
          status: response.status,
        });
      }
      const retryMessages = [
        { role: "system", content: `${sysContent}\n\n${VISION_UNAVAILABLE_NOTE}` },
        ...historyMsgs,
        ...(options.currentCode ? [{ role: "assistant", content: options.currentCode }] : []),
        { role: "user", content: userText },
      ];
      response = await sendCompletion(retryMessages);
      if (!response.ok) throw buildHttpError(response.status, await response.text().catch(() => ""));
    } else {
      throw buildHttpError(response.status, rawErr);
    }
  }
  if (!response.body) {
    throw new LiveStreamError({ type: "empty_response", message: "The live provider returned no stream." });
  }

  let complete=false;
  let raw = "";
  let cleaned = "";
  let ttfcMs: number | null = null;
  const flush = createStreamCoalescer((body, ttfc) => {
    if (ttfcMs === null) ttfcMs = ttfc;
    options.onCode(body, ttfc);
  });
  try {
    await readSseStream(
      response.body,
      (frame) => {
        if (frame.event === "ping") return;
        const payload = readOpenAiFrame(frame);
        if (payload.error) {
          if (!options.rawText && !options.approved && hasUsableProgram(cleaned)) flush(cleaned, startedAt, true);
          throw new LiveStreamError(payload.error);
        }
        if (payload.done) { complete=true; return false; }
        if (payload.delta.length === 0) return;
        raw += payload.delta;
        if (options.rawText) { flush(raw, startedAt, false); return; }
        cleaned = normalizeOpenUiSyntax(raw);
        if (!hasUsableProgram(cleaned)) return;
        flush(cleaned, startedAt, false);
      },
      options.signal,
    );
  } catch (error) {
    if (options.signal.aborted) throw abortError();
    if (!options.rawText && !options.approved && hasUsableProgram(cleaned)) flush(cleaned, startedAt, true);
    if (error instanceof LiveStreamError) throw error;
    if (error instanceof SseIdleTimeout) throw new LiveStreamError({ type: "timeout", message: "The live stream stopped sending data." });
    throw new LiveStreamError({ type: "stream_error", message: "The live stream failed." });
  }

  if (options.approved && !complete) throw new LiveStreamError({type:"stream_error",message:"Incomplete response."});
  if (options.rawText) {
    const text = raw.trim();
    if (!text) throw new LiveStreamError({ type: "empty_stream", message: "The live model returned an empty reply." });
    flush(text, startedAt, true);
    return { code: text, ttfcMs };
  }
  if (!hasUsableProgram(cleaned)) {
    throw new LiveStreamError({ type: "empty_stream", message: "The live model returned no usable OpenUI program." });
  }
  const code = cleaned.trimEnd();
  flush(code, startedAt, true);
  return { code, ttfcMs };
}
