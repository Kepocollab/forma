import { isNativeWebview } from "@/utils/nativeFetch";

const CONNECT_TIMEOUT_MS = 1200;
const PROBE_TTL_MS = 45_000;

type BackendProbe = "unknown" | "available" | "unavailable";

let backendProbe: BackendProbe = "unknown";
let backendProbedAt = 0;
let serverWorkspacesDisabledForSession = false;

/** Session-permanent gate: set once the deploy proves stateless or has no workspace endpoint. */
export function disableServerWorkspacesForSession(): void {
  serverWorkspacesDisabledForSession = true;
  markBackendProbe(false);
}

export function isServerWorkspacesDisabledForSession(): boolean {
  return serverWorkspacesDisabledForSession;
}

/** Monotonic clock used by all latency metrics. */
export function now(): number {
  return performance.now();
}

/**
 * Records the outcome of an explicit `/api/*` probe. The static web demo runs
 * with no Rust server, so a single failed boot probe suppresses follow-up
 * requests for a short window instead of retrying on every surface.
 */
export function markBackendProbe(available: boolean): void {
  backendProbe = available ? "available" : "unavailable";
  backendProbedAt = now();
}

export function localInstallation(): boolean {
  return (
    typeof location === "undefined" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ||
    isNativeWebview()
  );
}

/** Allow extra cold-start headroom on remote serverless probes while failing fast locally. */
export function statusProbeTimeoutMs(): number {
  return localInstallation() ? CONNECT_TIMEOUT_MS : 4000;
}

/** Only a local installation may route Instant prompts or workspace data through Rust. */
export function backendProbeKnownUnavailable(): boolean {
  if (!localInstallation()) return true;
  return backendProbe === "unavailable" && now() - backendProbedAt < PROBE_TTL_MS;
}

/** Clears cached availability, e.g. when the user starts the Rust server. */
export function resetBackendProbe(): void {
  backendProbe = "unknown";
  backendProbedAt = 0;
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
 * for response headers; caller `signal` stays bound during SSE body streaming.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs: number = CONNECT_TIMEOUT_MS,
): Promise<Response> {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function" && signal instanceof AbortSignal) {
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
    const combined = AbortSignal.any([signal, timeoutController.signal]);
    try {
      return await fetch(url, { ...init, signal: combined });
    } finally {
      clearTimeout(timer);
    }
  }
  const controller = new AbortController();
  const relayAbort = (): void => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", relayAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let succeeded = false;
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    succeeded = true;
    return response;
  } finally {
    clearTimeout(timer);
    if (!succeeded) signal.removeEventListener("abort", relayAbort);
  }
}

/** Number of complete lines currently delivered. */
export function countLines(code: string): number {
  if (code.trim().length === 0) return 0;
  return code.trimEnd().split("\n").length;
}

const STATEMENT_ASSIGNMENT = /^\s*\$?[A-Za-z_][\w]*\s*=/m;

/** A program is usable once it contains at least one `name = value` statement line. */
export function hasUsableProgram(code: string): boolean {
  return STATEMENT_ASSIGNMENT.test(code);
}

/** Synchronous presence check after the streamed candidate has been parsed and accepted. */
export function hasRenderableSurface(code: string): boolean {
  const first = /^\s*root\s*=\s*Surface\s*\(\s*\[\s*([A-Za-z_]\w*)\s*(\()?/m.exec(code);
  return Boolean(first?.[2] || (first?.[1] && new RegExp("^\\s*" + first[1] + "\\s*=\\s*\\S", "m").test(code)));
}

/** Emit the first usable surface immediately, then coalesce on statement boundaries (>= 50ms) and flush cleanly at EOF. */
export function createStreamCoalescer(emit: (code: string, elapsedMs: number) => void) {
  let firstAt: number | null = null;
  let lastEmitAt = 0;
  let lastLines = 0;
  let emitted = "";
  return (code: string, startedAt: number, force = false): number | null => {
    const body = force ? code.trimEnd() : code;
    if (!body || body === emitted) return firstAt === null ? null : Math.round(firstAt - startedAt);
    const stamp = now();
    if (firstAt === null) {
      firstAt = stamp;
      lastEmitAt = stamp;
      lastLines = body.split("\n").length;
      emitted = body;
      emit(body, Math.round(firstAt - startedAt));
      return Math.round(firstAt - startedAt);
    }
    const linesNow = body.split("\n").length;
    const boundary = linesNow > lastLines || body.endsWith("\n");
    if (!force && !(boundary && stamp - lastEmitAt >= 50)) return Math.round(firstAt - startedAt);
    lastEmitAt = stamp;
    lastLines = linesNow;
    emitted = body;
    emit(body, Math.round(firstAt - startedAt));
    return Math.round(firstAt - startedAt);
  };
}
