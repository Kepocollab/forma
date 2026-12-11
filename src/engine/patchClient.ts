import { mergeStatements } from "@openuidev/react-lang";
import { streamCodeLines } from "./localStream";
import { LOCAL_PATCHES } from "./scenarios";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream } from "./sse";
import { abortError, backendProbeKnownUnavailable, fetchWithTimeout, hasUsableProgram, markBackendProbe, now } from "./transport";
import type { EngineSource } from "./types";

const DEFAULT_PATCH_DELAY_MS = 30;

export interface StreamPatchOptions {
  currentCode: string;
  patchId: string;
  delayMs?: number;
  signal: AbortSignal;
  onPatchLine?: (patchSoFar: string, engine: EngineSource) => void;
}

export interface StreamedPatch {
  mergedCode: string;
  patchCode: string;
  engine: EngineSource;
  durationMs: number;
}

async function tryRemotePatch(options: StreamPatchOptions): Promise<string | null> {
  if (backendProbeKnownUnavailable()) return null;
  try {
    const response = await fetchWithTimeout(
      "/api/patch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patchId: options.patchId, code: options.currentCode }),
      },
      options.signal,
    );
    if (!response.ok || !response.body) return null;

    let patchCode = "";
    await readSseStream(
      response.body,
      (frame) => {
        const frameError = readFrameError(frame);
        if (frameError) throw new Error(frameError);
        if (isDoneFrame(frame)) return;
        const payload = parseSseFrame(frame);
        if (payload.full !== null) patchCode = payload.full;
        else if (payload.delta.length > 0) {
          const needsBreak = payload.lineMode && patchCode.length > 0 && !patchCode.endsWith("\n");
          patchCode = needsBreak ? `${patchCode}\n${payload.delta}` : patchCode + payload.delta;
        }
        if (hasUsableProgram(patchCode)) options.onPatchLine?.(patchCode, "rust-sse");
      },
      options.signal,
    );

    if (options.signal.aborted) throw abortError();
    if (!hasUsableProgram(patchCode)) return null;
    markBackendProbe(true);
    return patchCode.trimEnd();
  } catch {
    if (options.signal.aborted) throw abortError();
    return null;
  }
}

/**
 * Streams a statement patch and merges it into the living program with
 * mergeStatements(). Unreachable statements are garbage-collected by the
 * merge, so the surface never accumulates orphaned nodes.
 */
export async function streamOpenUiPatch(options: StreamPatchOptions): Promise<StreamedPatch> {
  const localPatch = LOCAL_PATCHES[options.patchId];
  if (!localPatch) throw new Error(`Unknown patch: ${options.patchId}`);

  const startedAt = now();
  const remotePatch = await tryRemotePatch(options);
  const engine: EngineSource = remotePatch ? "rust-sse" : "local-fallback";
  const patchCode = remotePatch ?? localPatch.trimEnd();

  if (!remotePatch) {
    await streamCodeLines({
      code: patchCode,
      delayMs: options.delayMs ?? DEFAULT_PATCH_DELAY_MS,
      signal: options.signal,
      engine,
      startedAt,
      onLine: (patchSoFar) => options.onPatchLine?.(patchSoFar, engine),
    });
  }

  const mergedCode = mergeStatements(options.currentCode, patchCode, "root");
  return {
    mergedCode,
    patchCode,
    engine,
    durationMs: Math.max(0, Math.round(now() - startedAt)),
  };
}
