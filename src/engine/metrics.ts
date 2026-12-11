import { estimateTokenSavings } from "./scenarios";
import { countLines, now } from "./transport";
import type { EngineSource, StreamMetrics } from "./types";

/** Builds the inspector metrics for a finished stream. */
export function buildMetrics(
  engine: EngineSource,
  code: string,
  ttfcMs: number | null,
  startedAt: number,
  errorCount = 0,
): StreamMetrics {
  const openuiChars = code.length;
  const tokenSavingsPct = estimateTokenSavings(code);
  const estimatedJsonChars =
    openuiChars === 0
      ? 0
      : Math.round(openuiChars / Math.max(0.01, 1 - tokenSavingsPct / 100));

  return {
    engine,
    ttfcMs,
    totalMs: Math.max(0, Math.round(now() - startedAt)),
    linesReceived: countLines(code),
    openuiChars,
    estimatedJsonChars,
    tokenSavingsPct,
    errorCount,
  };
}
