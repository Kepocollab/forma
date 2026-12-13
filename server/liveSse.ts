export interface StreamMeta { scenarioId: string; title: string; engine: "live-gateway"; totalLines: number }
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function chunkContent(record: Record<string, unknown>): string {
  if (!Array.isArray(record.choices) || !isRecord(record.choices[0])) return "";
  const choice = record.choices[0];
  for (const part of [choice.delta, choice.message]) if (isRecord(part) && typeof part.content === "string" && part.content.length > 0) return part.content;
  return typeof choice.text === "string" ? choice.text : "";
}
function frameText(event: string, data: unknown): string { return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; }

/** Re-emits upstream OpenAI SSE deltas as Forma meta/delta/error/done frames. */
export function streamUpstream(body: ReadableStream<Uint8Array>, meta: StreamMeta, maxApprovedBytes?: number): ReadableStream<Uint8Array> {
  const reviewed = maxApprovedBytes !== undefined;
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
        let bytes = 0;
        let hasContent = false;
        let dataLines: string[] = [];
        const emit = (data: string): void => {
          const trimmed = data.trim();
          if (trimmed.length === 0 || finished) return;
          if (trimmed === "[DONE]") {
            if (reviewed && !hasContent) fail("empty_stream", "The AI returned no text.");
            else { send(frameText("done", { ok: true })); finish(); }
            return;
          }
          let parsed: unknown;
          try { parsed = JSON.parse(trimmed); } catch {
            if (reviewed) fail("stream_error", "The AI sent an unreadable stream.");
            return;
          }
          if (!isRecord(parsed)) return;
          if (parsed.error !== undefined && parsed.error !== null) {
            if (reviewed) fail("upstream_error", "The AI could not complete the text suggestion.");
            else { send(frameText("error", { error: parsed.error })); finish(); }
            return;
          }
          const choice: unknown = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
          const reason = isRecord(choice) ? choice.finish_reason : undefined;
          if (reviewed && typeof reason === "string" && reason && reason !== "stop") {
            fail("stream_interrupted", "The AI did not finish the text suggestion.");
            return;
          }
          const delta = chunkContent(parsed);
          if (delta.length > 0) {
            hasContent ||= delta.trim() !== "";
            send(frameText("delta", { delta }));
          }
        };
        try {
          reader = body.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (maxApprovedBytes !== undefined && bytes > maxApprovedBytes) { fail("stream_error", "The AI response is too large."); break; }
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
          if (reviewed && !finished) fail("stream_interrupted", "The AI stream closed before confirming completion.");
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
