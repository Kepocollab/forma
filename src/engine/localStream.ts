import type { EngineSource } from "./types";
import { abortError, now, sleep } from "./transport";

export interface StreamCodeLinesOptions {
  code: string;
  delayMs: number;
  signal: AbortSignal;
  engine: EngineSource;
  startedAt: number;
  onLine: (
    fullCode: string,
    linesReceived: number,
    engine: EngineSource,
    ttfcMs: number | null,
  ) => void;
}

/**
 * Streams a complete program one line at a time. The first line is emitted
 * immediately so the canvas paints on the next frame; the delay then paces
 * the remaining lines for a calm, readable reveal.
 */
export async function streamCodeLines(options: StreamCodeLinesOptions): Promise<number | null> {
  const lines = options.code.split("\n");
  if (options.delayMs <= 0) {
    if (options.signal.aborted) throw abortError();
    const received = Math.round(now() - options.startedAt);
    options.onLine(options.code, lines.length, options.engine, received);
    return received;
  }
  let fullCode = "";
  let ttfcMs: number | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) await sleep(options.delayMs, options.signal);
    if (options.signal.aborted) throw abortError();
    const line = lines[index];
    if (line === undefined) break;
    fullCode += index === 0 ? line : `\n${line}`;
    if (ttfcMs === null) ttfcMs = Math.round(now() - options.startedAt);
    options.onLine(fullCode, index + 1, options.engine, ttfcMs);
  }

  return ttfcMs;
}
