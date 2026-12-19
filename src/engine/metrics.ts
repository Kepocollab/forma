import { countLines, now } from "./transport";
import type { EngineSource, StreamMetrics } from "./types";

const JSON_VERBOSITY_FACTOR = 2.4;
const JSON_OVERHEAD_PER_STATEMENT = 18;

export function estimateTokenSavings(code: string): number {
  if (code.length === 0) return 0;
  const statements = code.split("\n").filter((line) => line.includes("=")).length;
  const estimatedJson = Math.round(code.length * JSON_VERBOSITY_FACTOR + statements * JSON_OVERHEAD_PER_STATEMENT);
  return Math.max(0, Math.min(100, Math.round((1 - code.length / estimatedJson) * 100)));
}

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
