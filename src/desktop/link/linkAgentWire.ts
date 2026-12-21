/**
 * Wire/transport helpers for `linkAgent.ts`: SSE streaming with clean EOF drain,
 * bounded error reading, model/quota classification, and direct browser BYOK fallback.
 */
import { streamBrowserCompletion } from "@/engine/browserLive";
import { LiveStreamError } from "@/engine/liveShared";
import { containsSecretLeak } from "@/engine/openuiSanitize";
import type { LiveKeyConfig } from "@/engine/types";

export const MAX_REPLY_CHARS = 24_000;
const MAX_ERROR_BODY_CHARS = 2_048;
const STREAM_IDLE_MS = 35_000;
const DONE_DRAIN_MS = 600;

export class AgentUnavailable extends Error {
  readonly reason: "quota" | "offline";
  constructor(message: string, reason: "quota" | "offline" = "offline") {
    super(message);
    this.reason = reason;
  }
}

export function abortErr(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

export function classifyError(raw: string, status = 0): "quota" | "offline" {
  if (status === 429) return "quota";
  return /\b429\b|promotion_blocked|\bquota\b|insufficient_quota|rate[_ -]?limit|daily[._ -]*limit|resource[_ -]?exhausted|too[_ -]?many[_ -]?requests|insufficient[_ -]?credits/i.test(raw)
    ? "quota"
    : "offline";
}

export function selectedLiveModel(): string | null {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("forma-live-model")?.trim() : "";
    return saved || null;
  } catch { return null; }
}

export function errorTypeOf(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      const err = (parsed as Record<string, unknown>).error;
      if (typeof err === "object" && err !== null && typeof (err as Record<string, unknown>).type === "string") {
        return ((err as Record<string, unknown>).type as string).trim();
      }
    }
  } catch { /* non-JSON error body */ }
  return "";
}

const MODEL_REJECTED_RE = /model\b.*(?:not\s+found|invalid|unknown|does\s+not\s+exist|allowlist)|(?:invalid|unknown)\s+model/i;
export function isModelRejectedError(status: number, body: string): boolean {
  if (status !== 400 && status !== 404 && status !== 422) return false;
  const type = errorTypeOf(body);
  if (type === "invalid_model" || type === "model_not_found") return true;
  let text = body;
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "object" && parsed !== null) {
      const rec = parsed as Record<string, unknown>, err = rec.error;
      const errMsg = typeof err === "object" && err !== null ? (err as Record<string, unknown>).message : undefined;
      text = typeof errMsg === "string" ? errMsg : typeof err === "string" ? err : typeof rec.message === "string" ? rec.message : "";
    }
  } catch { /* non-JSON error body */ }
  return MODEL_REJECTED_RE.test(text);
}

export function isStaticFallbackResponse(response: Response): boolean {
  if (response.status === 404 || response.status === 405 || response.status === 501) return true;
  return (response.headers.get("content-type") ?? "").toLowerCase().includes("text/html");
}

export const shouldFallbackToByok = (res: Response): boolean =>
  isStaticFallbackResponse(res) || (res.status >= 500 && res.status <= 504);

export function isByokFallbackError(error: unknown): boolean {
  return error instanceof LiveStreamError && (error.info.type === "network_error" || error.info.type === "timeout");
}

export async function readBoundedText(response: Response, maxChars = MAX_ERROR_BODY_CHARS): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  try {
    while (out.length < maxChars) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
  } catch { /* ignore truncated error body */ }
  finally {
    void reader.cancel().catch(() => undefined);
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  return out.slice(0, maxChars);
}

export function finishLinkReply(text: string, signal: AbortSignal): string {
  if (signal.aborted) throw abortErr();
  if (!text.trim()) throw new AgentUnavailable("empty");
  if (containsSecretLeak(text)) throw new AgentUnavailable("leak");
  return text;
}

/** Direct BYOK provider stream fallback when `/api/live` is unreachable or static. */
export async function streamDirectByok(
  byok: LiveKeyConfig,
  prompt: string,
  systemAddendum: string,
  onText: (text: string) => void,
  signal: AbortSignal,
  history?: ReadonlyArray<{ readonly role: "user" | "assistant"; readonly content: string }>,
): Promise<string> {
  if (signal.aborted) throw abortErr();
  let innerError: unknown = null;
  let lastEmitted = "";
  const ac = new AbortController();
  const relay = (): void => ac.abort();
  signal.addEventListener("abort", relay, { once: true });
  try {
    const { code } = await streamBrowserCompletion({
      config: byok,
      prompt,
      systemAddendum,
      ...(history && history.length > 0 ? { history } : {}),
      rawText: true,
      signal: ac.signal,
      onCode: (partial) => {
        if (innerError !== null || signal.aborted) return;
        if (partial.length > MAX_REPLY_CHARS) {
          innerError = new AgentUnavailable("too_large");
          ac.abort();
          return;
        }
        if (containsSecretLeak(partial)) {
          innerError = new AgentUnavailable("leak");
          ac.abort();
          return;
        }
        if (partial === lastEmitted) return;
        lastEmitted = partial;
        try {
          onText(partial);
        } catch (err) {
          innerError = err;
          ac.abort();
          return;
        }
        if (signal.aborted) {
          innerError = abortErr();
          ac.abort();
        }
      },
    });
    if (innerError !== null) throw innerError;
    if (code.length > MAX_REPLY_CHARS) throw new AgentUnavailable("too_large");
    if (containsSecretLeak(code)) throw new AgentUnavailable("leak");
    if (code !== lastEmitted) {
      lastEmitted = code;
      onText(code);
    }
    return finishLinkReply(code, signal);
  } catch (err) {
    if (innerError !== null) throw innerError;
    if (signal.aborted) throw abortErr();
    if (err instanceof AgentUnavailable) throw err;
    if (err instanceof LiveStreamError) {
      const detail = err.info.message || err.info.type || "offline";
      throw new AgentUnavailable(detail, classifyError(`${err.info.type} ${detail}`, err.info.status ?? 0));
    }
    throw err;
  } finally {
    signal.removeEventListener("abort", relay);
  }
}

/** Reads a Forma `/api/live` SSE body and drains cleanly to EOF after `[DONE]` / `event: done`. */
export async function readLinkSse(
  body: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = "", rawCarry = "", text = "", sawDone = false, idleTimedOut = false, eof = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const clearIdle = (): void => { if (idleTimer !== undefined) { clearTimeout(idleTimer); idleTimer = undefined; } };
  const resetIdle = (): void => {
    clearIdle();
    idleTimer = setTimeout(() => { idleTimedOut = true; void reader.cancel().catch(() => undefined); }, STREAM_IDLE_MS);
  };
  const onAbort = (): void => { clearIdle(); void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", onAbort, { once: true });
  const append = (chunkText: string, atEof: boolean): void => {
    let combined = rawCarry + chunkText;
    rawCarry = "";
    if (!atEof && combined.endsWith("\r")) { rawCarry = "\r"; combined = combined.slice(0, -1); }
    buffer += combined.replace(/\r\n|\r/g, "\n");
  };
  const frame = (raw: string): boolean => {
    let event = "message";
    const data: string[] = [];
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    const payload = data.join("\n");
    if (event === "done" || payload.trim() === "[DONE]") { sawDone = true; return true; }
    if (event === "error") {
      if (signal.aborted) throw abortErr();
      throw new AgentUnavailable(payload, classifyError(payload));
    }
    if (event !== "delta" && event !== "message") return false;
    let delta: string | undefined;
    try {
      const parsed: unknown = JSON.parse(payload);
      const rawDelta = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>).delta : undefined;
      if (typeof rawDelta === "string") delta = rawDelta;
    } catch { /* keep-alive or meta */ }
    if (delta !== undefined && delta.length > 0) {
      if (text.length + delta.length > MAX_REPLY_CHARS) throw new AgentUnavailable("too_large");
      text += delta;
      if (containsSecretLeak(text)) throw new AgentUnavailable("leak");
      onText(text);
      if (signal.aborted) throw abortErr();
    }
    return false;
  };
  try {
    resetIdle();
    while (!sawDone) {
      if (signal.aborted) throw abortErr();
      const chunk = await reader.read();
      if (idleTimedOut) throw new AgentUnavailable("timeout");
      if (signal.aborted) throw abortErr();
      if (chunk.done) { eof = true; break; }
      resetIdle();
      append(decoder.decode(chunk.value, { stream: true }), false);
      let cut = buffer.indexOf("\n\n");
      while (cut >= 0) {
        if (signal.aborted) throw abortErr();
        if (frame(buffer.slice(0, cut))) break;
        buffer = buffer.slice(cut + 2);
        cut = buffer.indexOf("\n\n");
      }
    }
    clearIdle();
    if (!sawDone) {
      append(decoder.decode(), true);
      if (buffer.trim()) frame(buffer.trim());
    }
    if (signal.aborted) throw abortErr();
    if (!sawDone) throw new AgentUnavailable("truncated");
    const result = finishLinkReply(text, signal);
    if (!eof && !signal.aborted) {
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        drainTimer = setTimeout(() => { void reader.cancel().catch(() => undefined); }, DONE_DRAIN_MS);
        while (!eof && !signal.aborted) {
          const tail = await reader.read();
          if (tail.done) { eof = true; break; }
        }
      } catch { /* stream closed or cancelled by safeguard */ }
      finally { if (drainTimer !== undefined) clearTimeout(drainTimer); }
    }
    return result;
  } finally {
    clearIdle();
    signal.removeEventListener("abort", onAbort);
    if (!eof) void reader.cancel().catch(() => undefined);
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}
