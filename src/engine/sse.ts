import { abortError } from "./transport";

export interface SseFrame {
  event: string;
  data: string;
}

export interface SsePayload {
  delta: string;
  full: string | null;
  lineMode: boolean;
  scenarioId: string | null;
  title: string | null;
}

const EMPTY_PAYLOAD: SsePayload = {
  delta: "",
  full: null,
  lineMode: false,
  scenarioId: null,
  title: null,
};

function readString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return null;
}

/** True when the server signalled the end of a program or patch stream. */
export function isDoneFrame(frame: SseFrame): boolean {
  if (frame.event === "done" || frame.event === "complete" || frame.event === "end") return true;
  return frame.data.trim() === "[DONE]";
}

/** Extracts a human-readable error from an SSE error frame, or null. */
export function readFrameError(frame: SseFrame): string | null {
  const data = frame.data.trim();
  if (frame.event === "error") return data.length > 0 ? data : "Remote stream failed";
  if (!data.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (typeof parsed !== "object" || parsed === null) return null;
    const error = (parsed as Record<string, unknown>).error;
    if (typeof error === "string" && error.length > 0) return error;
    if (typeof error === "object" && error !== null) {
      const message = (error as Record<string, unknown>).message;
      if (typeof message === "string" && message.length > 0) return message;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Accepts three server shapes: one raw OpenUI line per data frame, a JSON
 * `{ line }` frame, or a JSON `{ delta }` token stream / `{ full }` snapshot.
 * Line-oriented frames are joined with a newline while accumulating.
 */
export function parseSseFrame(frame: SseFrame): SsePayload {
  if (isDoneFrame(frame)) return { ...EMPTY_PAYLOAD };
  const data = frame.data;
  const trimmed = data.trim();
  if (trimmed.length === 0) return { ...EMPTY_PAYLOAD };
  if (!trimmed.startsWith("{")) return { ...EMPTY_PAYLOAD, delta: data, lineMode: true };

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null) return { ...EMPTY_PAYLOAD, delta: data, lineMode: true };
    const record = parsed as Record<string, unknown>;
    const metaSource =
      typeof record.meta === "object" && record.meta !== null
        ? (record.meta as Record<string, unknown>)
        : record;
    const line = readString(record, ["line"]);
    return {
      delta: line ?? readString(record, ["delta", "chunk", "text", "content"]) ?? "",
      full: readString(record, ["full", "program"]),
      lineMode: line !== null,
      scenarioId: readString(metaSource, ["scenarioId", "scenario_id"]),
      title: readString(metaSource, ["title"]),
    };
  } catch {
    return { ...EMPTY_PAYLOAD, delta: data, lineMode: true };
  }
}

export class SseIdleTimeout extends Error {
  constructor() {
    super("The stream stopped sending data.");
    this.name = "SseIdleTimeout";
  }
}

/** Times out real data, not comments; false from the callback ends the stream. */
export async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onFrame: (frame: SseFrame) => void | false,
  signal?: AbortSignal,
  idleMs = 45_000,
  limit?: { bytes: number; lineChars: number; frameChars: number },
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: Boolean(limit) });
  let bytes=0;
  let frameChars=0;
  const tooLarge = () => new RangeError("The stream exceeded its approved size.");
  let buffer = "";
  let event = "message";
  let dataLines: string[] = [];

  if (signal?.aborted) {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
    throw abortError();
  }

  let timedOut = false;
  let finished = false;
  let eof = false;
  let timer: ReturnType<typeof setTimeout>;
  const cancel = (): void => { void reader.cancel().catch(() => undefined); };
  const arm = (): ReturnType<typeof setTimeout> => setTimeout(() => { timedOut = true; cancel(); }, idleMs);
  timer = arm();
  const flush = (): void => {
    if (!timedOut && !finished && (dataLines.length > 0 || event === "ping")) {
      clearTimeout(timer);
      if (event === "ping") {
        if (dataLines.length > 0) finished = onFrame({ event, data: dataLines.join("\n") }) === false;
      } else {
        finished = onFrame({ event, data: dataLines.join("\n") }) === false;
      }
      if (!finished) timer = arm();
    }
    event = "message";
    dataLines = [];
    frameChars=0;
  };

  const consume = (line: string): void => {
    if (line === "") {
      flush();
      return;
    }
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
      return;
    }
    if (line.startsWith("data:")) {
      frameChars += line.length;
      if (limit && frameChars > limit.frameChars) throw tooLarge();
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  };

  const onAbort = cancel;
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    while (!finished && !signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) { eof = true; break; }
      if (timedOut) break;
      bytes += value.byteLength;
      if (limit && bytes > limit.bytes) throw tooLarge();
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0 && !finished && !signal?.aborted) {
        if (limit && newline > limit.lineChars) throw tooLarge();
        consume(buffer.slice(0, newline).replace(/\r$/, ""));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
      if (limit && !finished && buffer.length > limit.lineChars) throw tooLarge();
    }
    if (signal?.aborted) throw abortError();
    if (timedOut) throw new SseIdleTimeout();
    if (!finished) {
      buffer += decoder.decode();
      if (buffer.length > 0) consume(buffer.replace(/\r$/, ""));
      flush();
    }
    if (finished && !eof && !signal?.aborted) {
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        drainTimer = setTimeout(cancel, 150);
        while (!eof && !signal?.aborted) {
          const tail = await reader.read();
          if (tail.done) { eof = true; break; }
        }
      } catch { /* stream closed or cancelled by safeguard */ }
      finally { if (drainTimer !== undefined) clearTimeout(drainTimer); }
      if (!eof) cancel();
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
