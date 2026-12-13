import { streamCodeLines } from "./localStream";
import { buildMetrics } from "./metrics";
import { validateOpenUiProgram } from "./liveRepair";
import { resolveLocalScenario } from "./scenarios";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream } from "./sse";
import {
  abortError,
  backendProbeKnownUnavailable,
  countLines,
  fetchWithTimeout,
  hasUsableProgram,
  markBackendProbe,
  now,
} from "./transport";
import type { EngineSource, StreamMetrics } from "./types";

const LOCAL_STREAM_IDLE_MS = 4_000;

export interface StreamProgramOptions {
  scenarioId?: string;
  prompt?: string;
  delayMs?: number;
  onDeviceOnly?: boolean;
  signal: AbortSignal;
  onChunk: (
    fullCode: string,
    linesReceived: number,
    engine: EngineSource,
    ttfcMs: number | null,
  ) => void;
  onMeta?: (meta: { scenarioId: string; title: string; engine: EngineSource }) => void;
}

export interface StreamedProgram {
  code: string;
  metrics: StreamMetrics;
  title: string;
  scenarioId: string;
}

interface RemoteProgram {
  code: string;
  ttfcMs: number | null;
  scenarioId: string | null;
  title: string | null;
}

/** Merges an incoming SSE payload into an accumulated OpenUI program. */
export function appendPayload(code: string, delta: string, full: string | null, lineMode: boolean): string {
  if (full !== null) return full;
  if (delta.length === 0) return code;
  const needsBreak = lineMode && code.length > 0 && !code.endsWith("\n");
  return needsBreak ? `${code}\n${delta}` : code + delta;
}

async function tryRemoteProgram(
  options: StreamProgramOptions,
  startedAt: number,
): Promise<RemoteProgram | null> {
  if (backendProbeKnownUnavailable()) return null;
  try {
    const response = await fetchWithTimeout(
      "/api/stream",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenarioId: options.scenarioId ?? null,
          prompt: options.prompt ?? null,
          delayMs: options.delayMs ?? 0,
        }),
      },
      options.signal,
    );
    if (!response.ok || !response.body) return null;

    let code = "";
    let ttfcMs: number | null = null;
    let scenarioId: string | null = null;
    let title: string | null = null;

    await readSseStream(
      response.body,
      (frame) => {
        const frameError = readFrameError(frame);
        if (frameError) throw new Error(frameError);
        if (isDoneFrame(frame)) return false;
        const payload = parseSseFrame(frame);
        if (payload.scenarioId && payload.title) {
          scenarioId = payload.scenarioId;
          title = payload.title;
        }
        code = appendPayload(code, payload.delta, payload.full, payload.lineMode);
        if (!hasUsableProgram(code)) return;
        if (ttfcMs === null) ttfcMs = Math.round(now() - startedAt);
        options.onChunk(code, countLines(code), "rust-sse", ttfcMs);
      },
      options.signal,
      LOCAL_STREAM_IDLE_MS,
    );

    if (options.signal.aborted) throw abortError();
    if (!hasUsableProgram(code) || validateOpenUiProgram(code).errors.some(error => !error.startsWith("orphaned:"))) return null;
    markBackendProbe(true);
    return { code: code.trimEnd(), ttfcMs, scenarioId, title };
  } catch {
    if (options.signal.aborted) throw abortError();
    return null;
  }
}

/**
 * Streams a complete OpenUI Lang program. The Rust SSE endpoint is tried
 * first with a short connection budget; any failure transparently falls back
 * to the bundled local catalog with the same pacing and abort semantics.
 */
export async function streamOpenUiProgram(options: StreamProgramOptions): Promise<StreamedProgram> {
  const local = resolveLocalScenario({ scenarioId: options.scenarioId, prompt: options.prompt });
  const startedAt = now();
  let scenarioId = local.id;
  let title = local.title;

  options.onMeta?.({ scenarioId, title, engine: "local-fallback" });
  const remote = options.onDeviceOnly || local.id === "instruments" || local.id === "assignment" || local.id === "place-board" ? null : await tryRemoteProgram(options, startedAt);

  if (remote) {
    if (remote.scenarioId) scenarioId = remote.scenarioId;
    if (remote.title) title = remote.title;
    options.onMeta?.({ scenarioId, title, engine: "rust-sse" });
    return {
      code: remote.code,
      metrics: buildMetrics("rust-sse", remote.code, remote.ttfcMs, startedAt),
      title,
      scenarioId,
    };
  }

  const code = local.code.trimEnd();
  options.onMeta?.({ scenarioId, title, engine: "local-fallback" });
  const ttfcMs = await streamCodeLines({
    code,
    delayMs: options.delayMs ?? 0,
    signal: options.signal,
    engine: "local-fallback",
    startedAt,
    onLine: options.onChunk,
  });

  return {
    code,
    metrics: buildMetrics("local-fallback", code, ttfcMs, startedAt),
    title,
    scenarioId,
  };
}

/**
 * Health probe for the optional Rust SSE backend. Never throws: a missing
 * endpoint simply reports false so the UI stays on the instant engine.
 */
export async function checkRustHealth(signal?: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const relayAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) return false;
    signal.addEventListener("abort", relayAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch("/api/health", { method: "GET", signal: controller.signal });
    markBackendProbe(response.ok);
    return response.ok;
  } catch {
    markBackendProbe(false);
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relayAbort);
  }
}

export { streamOpenUiPatch } from "./patchClient";
export type { StreamPatchOptions, StreamedPatch } from "./patchClient";
