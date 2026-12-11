const CONNECT_TIMEOUT_MS = 1200;

/** Monotonic clock used by all latency metrics. */
export function now(): number {
  return performance.now();
}

/** Standard DOM cancellation error so callers can detect aborts. */
export function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

/** Abortable delay used for calm line-by-line local streaming. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return signal.aborted ? Promise.reject(abortError()) : Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Fetches with a short connection budget. The timeout only covers the wait
 * for response headers; body reads stay open until the stream ends.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs: number = CONNECT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const relayAbort = (): void => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", relayAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", relayAbort);
  }
}

/** Number of complete lines currently delivered. */
export function countLines(code: string): number {
  if (code.trim().length === 0) return 0;
  return code.trimEnd().split("\n").length;
}

/** A program is usable once it contains at least one `name = value` statement. */
export function hasUsableProgram(code: string): boolean {
  return code.trim().length > 0 && code.includes("=");
}
