/* Raw SSE & HTTP helper for Forma's Action-First companion router (captures HTTP + SSE errors). */
import { withConnectors } from "@/connectors/demo/registry";
import { streamBrowserCompletion } from "@/engine/browserLive";
import { getSessionLiveKey } from "@/engine/liveClient";
import { LiveStreamError, parseErrorPayload } from "@/engine/liveShared";
import { postLiveRequest } from "@/engine/liveWire";
import { containsSecretLeak } from "@/engine/openuiSanitize";
import type { LiveAttachmentPart, LiveErrorInfo, LiveKeyConfig } from "@/engine/types";
import { COMPANION_ACTION_PROMPT } from "./companionAction";
import { classifyLiveError } from "./liveErrorNotice";

type Lang = "fr" | "en";
type ReplyState = { reply: string; finished: boolean; error: LiveErrorInfo | null };

const COMPANION_TIMEOUT_MS = 45_000;
const DONE_DRAIN_MS = 150;
const isStaticStatus = (s: number): boolean => s === 404 || s === 405 || s === 501;

export interface CompanionRawResult {
  readonly text: string | null;
  readonly status: number | null;
  readonly nonRetryable: boolean;
  readonly error: LiveErrorInfo | null;
}

export function fallbackCompanionReply(lang: Lang): string {
  return lang === "fr"
    ? "Je n’ai pas pu traiter ça pour l’instant. Réessaie dans un instant."
    : "Couldn’t process that right now. Try again in a moment.";
}

function readPlainResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      for (const key of ["reply", "text", "content", "delta"]) {
        const value = record[key];
        if (typeof value === "string") return value;
      }
    }
  } catch { /* Not JSON — fall through to raw text. */ }
  return trimmed;
}

function consumeFrame(frame: string, state: ReplyState): void {
  if (state.finished) return;
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  const payload = data.join("\n").trim();
  if (!payload || event === "meta" || event === "ping") return;
  if (event === "error") {
    state.error = parseErrorPayload(payload) ?? { type: "stream_error", message: payload.slice(0, 180) || "Stream error" };
    state.finished = true;
    return;
  }
  if (event === "done" || event === "complete" || event === "end" || payload === "[DONE]") {
    state.finished = true;
    return;
  }
  if (!payload.startsWith("{")) { state.reply += payload; return; }
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { state.reply += payload; return; }
  if (typeof parsed !== "object" || parsed === null) return;
  const record = parsed as Record<string, unknown>;
  if (record.error !== undefined) {
    state.error = parseErrorPayload(payload) ?? { type: "stream_error", message: payload.slice(0, 180) || "Stream error" };
    state.finished = true;
    return;
  }
  const delta = typeof record.delta === "string" ? record.delta : typeof record.line === "string" ? record.line : null;
  if (delta !== null) { state.reply += delta; return; }
  for (const key of ["full", "reply", "text", "content"] as const) {
    const value = record[key];
    if (typeof value === "string") { state.reply = value; return; }
  }
  const choices: unknown = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return;
  const first: unknown = choices[0];
  if (typeof first !== "object" || first === null) return;
  const choice = first as Record<string, unknown>;
  const deltaPart: unknown = choice.delta;
  const messagePart: unknown = choice.message;
  const part = typeof deltaPart === "object" && deltaPart !== null
    ? (deltaPart as Record<string, unknown>)
    : typeof messagePart === "object" && messagePart !== null
      ? (messagePart as Record<string, unknown>)
      : null;
  const piece = part && typeof part.content === "string" ? part.content : typeof choice.text === "string" ? choice.text : "";
  if (piece) state.reply += piece;
}

async function consumeReplyStream(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): Promise<{ reply: string; error: LiveErrorInfo | null }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const state: ReplyState = { reply: "", finished: false, error: null };
  let buffer = "";
  let eof = false;
  try {
    for (;;) {
      if (signal.aborted) throw new Error("aborted");
      const chunk = await reader.read();
      if (chunk.done) { eof = true; break; }
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
      let split = buffer.indexOf("\n\n");
      while (split >= 0) {
        consumeFrame(buffer.slice(0, split), state);
        buffer = buffer.slice(split + 2);
        if (state.finished) break;
        split = buffer.indexOf("\n\n");
      }
      if (state.finished) break;
    }
    if (!state.finished) {
      buffer += decoder.decode().replace(/\r\n/g, "\n");
      if (buffer.trim()) consumeFrame(buffer.trim(), state);
    } else if (!eof && !signal.aborted) {
      const drainTimer = globalThis.setTimeout(() => { void reader.cancel().catch(() => undefined); }, DONE_DRAIN_MS);
      try {
        while (!eof && !signal.aborted) {
          const tail = await reader.read();
          if (tail.done) { eof = true; break; }
        }
      } catch { /* closed or cancelled by safeguard */ }
      finally { globalThis.clearTimeout(drainTimer); }
    }
  } finally {
    if (!eof) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return { reply: state.reply, error: state.error };
}

async function tryDirectCompanionByok(
  byok: LiveKeyConfig,
  sent: string,
  systemAddendum: string,
  signal: AbortSignal,
  extra?: { currentCode?: string | null; attachments?: readonly LiveAttachmentPart[] },
): Promise<CompanionRawResult> {
  try {
    const direct = await streamBrowserCompletion({
      config: byok, prompt: sent, currentCode: extra?.currentCode?.trim() || undefined,
      attachments: extra?.attachments, systemAddendum, signal, rawText: true, onCode: () => undefined,
    });
    const raw = direct.code.trim();
    if (!raw || /^\s*<(?:!doctype|html)/i.test(raw) || containsSecretLeak(raw)) {
      return { text: null, status: 200, nonRetryable: false, error: null };
    }
    return { text: raw, status: 200, nonRetryable: false, error: null };
  } catch (err) {
    if (err instanceof LiveStreamError) {
      const kind = classifyLiveError(err.info);
      const isTimeout = err.info.type === "timeout" || err.info.type === "upstream_timeout";
      const status = err.info.status ?? (isTimeout ? 504 : null);
      return {
        text: null,
        status,
        nonRetryable: kind === "quota" || kind === "auth" || isTimeout,
        error: isTimeout ? { ...err.info, type: "timeout", status: status ?? 504 } : err.info,
      };
    }
    return { text: null, status: null, nonRetryable: false, error: null };
  }
}

export async function fetchCompanionRawWithStatus(
  prompt: string,
  systemAddendum: string,
  signal?: AbortSignal,
  includeLinked = true,
  extra?: { currentCode?: string | null; attachments?: readonly LiveAttachmentPart[] },
): Promise<CompanionRawResult> {
  const base = prompt.trim();
  const sent = includeLinked ? withConnectors(base) : base;
  if (!sent || signal?.aborted) return { text: null, status: null, nonRetryable: false, error: null };
  const byok = getSessionLiveKey();
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = globalThis.setTimeout(() => { timedOut = true; controller.abort(); }, COMPANION_TIMEOUT_MS);
  const timeoutResult = (): CompanionRawResult => ({
    text: null, status: 504, nonRetryable: true, error: { type: "timeout", message: "The AI request timed out.", status: 504 },
  });
  try {
    let response: Response;
    try {
      response = await postLiveRequest(
        sent,
        extra?.currentCode?.trim() || undefined,
        byok?.model?.trim() || undefined,
        controller.signal,
        byok,
        { systemAddendum, ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}) },
      );
    } catch (err) {
      if (timedOut) return timeoutResult();
      if (byok && !controller.signal.aborted && err instanceof LiveStreamError && (err.info.type === "network_error" || err.info.type === "timeout")) {
        const direct = await tryDirectCompanionByok(byok, sent, systemAddendum, controller.signal, extra);
        return timedOut ? timeoutResult() : direct;
      }
      if (err instanceof LiveStreamError && (err.info.type === "timeout" || err.info.type === "upstream_timeout")) {
        const status = err.info.status ?? 504;
        return { text: null, status, nonRetryable: true, error: { ...err.info, type: "timeout", status } };
      }
      return { text: null, status: null, nonRetryable: false, error: null };
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (byok && (isStaticStatus(response.status) || contentType.includes("text/html"))) {
      void response.body?.cancel().catch(() => undefined);
      const direct = await tryDirectCompanionByok(byok, sent, systemAddendum, controller.signal, extra);
      return timedOut ? timeoutResult() : direct;
    }
    if (!response.ok) {
      const s = response.status;
      const errText = await response.text().catch(() => "");
      const parsed = parseErrorPayload(errText);
      const error: LiveErrorInfo = parsed
        ? { ...parsed, status: parsed.status ?? s }
        : { type: "http_error", message: errText.trim().slice(0, 180) || `HTTP ${s}`, status: s };
      const isTimeout = s === 504 || error.type === "timeout" || error.type === "upstream_timeout";
      return { text: null, status: s, nonRetryable: s === 429 || s === 401 || s === 403 || isTimeout, error: isTimeout ? { ...error, type: "timeout" } : error };
    }
    if (contentType.includes("text/html")) return { text: null, status: response.status, nonRetryable: false, error: null };
    if (contentType.includes("text/event-stream") && response.body) {
      const streamRes = await consumeReplyStream(response.body, controller.signal);
      if (streamRes.error) {
        const kind = classifyLiveError(streamRes.error);
        const isTimeout = streamRes.error.type === "timeout" || streamRes.error.type === "upstream_timeout";
        const effStatus = isTimeout ? (streamRes.error.status ?? 504) : (streamRes.error.status ?? response.status);
        return { text: null, status: effStatus, nonRetryable: kind === "quota" || kind === "auth" || isTimeout, error: isTimeout ? { ...streamRes.error, type: "timeout", status: effStatus } : streamRes.error };
      }
      const raw = streamRes.reply;
      if (!raw.trim() || /^\s*<(?:!doctype|html)/i.test(raw) || containsSecretLeak(raw)) {
        return { text: null, status: response.status, nonRetryable: false, error: null };
      }
      return { text: raw.trim(), status: response.status, nonRetryable: false, error: null };
    }
    const raw = readPlainResponse(await response.text());
    if (!raw.trim() || /^\s*<(?:!doctype|html)/i.test(raw) || containsSecretLeak(raw)) {
      return { text: null, status: response.status, nonRetryable: false, error: null };
    }
    return { text: raw.trim(), status: response.status, nonRetryable: false, error: null };
  } catch {
    if (timedOut) return timeoutResult();
    return { text: null, status: null, nonRetryable: false, error: null };
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function fetchCompanionRaw(
  prompt: string,
  systemAddendum: string,
  signal?: AbortSignal,
  includeLinked = true,
  extra?: { currentCode?: string | null; attachments?: readonly LiveAttachmentPart[] },
): Promise<string | null> {
  return (await fetchCompanionRawWithStatus(prompt, systemAddendum, signal, includeLinked, extra)).text;
}

export async function fetchCompanionReply(prompt: string, lang: Lang, signal?: AbortSignal): Promise<string> {
  const first = await fetchCompanionRawWithStatus(prompt, COMPANION_ACTION_PROMPT, signal, true);
  if (first.text !== null || first.nonRetryable || signal?.aborted) return first.text ?? `[CANNOT] ${fallbackCompanionReply(lang)}`;
  await new Promise<void>((resolve) => {
    const id = globalThis.setTimeout(resolve, 400);
    signal?.addEventListener("abort", () => { globalThis.clearTimeout(id); resolve(); }, { once: true });
  });
  if (signal?.aborted) return `[CANNOT] ${fallbackCompanionReply(lang)}`;
  const retry = await fetchCompanionRawWithStatus(prompt, COMPANION_ACTION_PROMPT, signal, true);
  return retry.text ?? `[CANNOT] ${fallbackCompanionReply(lang)}`;
}
