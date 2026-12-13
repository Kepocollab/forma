import { LiveStreamError, readHttpError } from "./liveShared";
import { readSseStream } from "./sse";
import { abortError } from "./transport";

const invalid = () => new LiveStreamError({ type:"stream_error", message:"Could not verify the suggested text." });

/** Only Forma's append-only deltas. Neither syntax fixups nor a late full frame
 * may remove text before the acceptance check. Nothing here can be rendered. */
export async function readReviewedLiteral(response:Response, signal:AbortSignal, program=false):Promise<string> {
  if (!response.ok) throw await readHttpError(response);
  if (!response.body || !/^text\/event-stream(?:;|$)/iu.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel().catch(() => undefined);
    throw invalid();
  }
  const bytes=program ? 1024*1024 : 192*1024;
  const characters=program ? 180000 : 8192;
  let raw="";
  let completed=false;
  await readSseStream(response.body, frame => {
    if (frame.data.length>65_536) throw invalid();
    let payload:unknown;
    try { payload=JSON.parse(frame.data); } catch { throw invalid(); }
    if (!payload || typeof payload!=="object" || Array.isArray(payload) || "error" in payload) throw invalid();
    if (frame.event==="meta" && !raw && !("delta" in payload) && !("full" in payload)) return;
    if (Object.keys(payload).length!==1) throw invalid();
    if (frame.event==="done" && "ok" in payload && payload.ok===true) {
      completed=true;
      return false;
    }
    if (frame.event!=="delta" || !("delta" in payload) || typeof payload.delta!=="string") throw invalid();
    if (raw.length+payload.delta.length>characters) throw invalid();
    raw+=payload.delta;
  }, signal, 20_000, { bytes, lineChars:65_536, frameChars:65_536 });
  if (signal.aborted) throw abortError();
  if (!completed) throw invalid();
  if (!raw.trim()) throw new LiveStreamError({type:"empty_stream",message:"No text returned."});
  return raw;
}
