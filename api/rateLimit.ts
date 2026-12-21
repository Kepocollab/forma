/**
 * Lightweight per-IP sliding-window limiter for the free server-key demo.
 * Only the operator's env key is limited; visitor BYOK keys never reach this.
 * State is in-memory per serverless instance (best-effort anti-abuse, not billing).
 */
export const RATE_LIMIT_MAX_REQUESTS = 60;
export const RATE_LIMIT_WINDOW_MS = 120_000;
const MAX_TRACKED_IPS = 2000;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

interface HeaderLike {
  get(name: string): string | null;
}

const buckets = new Map<string, number[]>();

/** Trusted edge headers (`x-vercel-forwarded-for`, `x-real-ip`), else last `x-forwarded-for` hop, else `"unknown"`. */
export function extractClientIp(headers: HeaderLike): string {
  const vercelIp = headers.get("x-vercel-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  if (vercelIp) return vercelIp;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const lastHop = headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  return lastHop && lastHop.length > 0 ? lastHop : "unknown";
}

function pruneStaleBuckets(now: number): void {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  for (const [ip, timestamps] of buckets) {
    const fresh = timestamps.filter((timestamp) => timestamp > cutoff);
    if (fresh.length === 0) buckets.delete(ip);
    else if (fresh.length !== timestamps.length) buckets.set(ip, fresh);
  }
  while (buckets.size > MAX_TRACKED_IPS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

/**
 * Records one attempt for `ip` and reports whether it may proceed:
 * at most 60 allowed live runs per rolling 2 minutes. Blocked attempts
 * are not recorded, so the window always slides forward.
 */
export function checkServerRateLimit(ip: string, now: number = Date.now()): RateLimitResult {
  const clientIp = ip.trim().length > 0 ? ip.trim() : "unknown";
  pruneStaleBuckets(now);
  const timestamps = buckets.get(clientIp) ?? [];
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = Math.min(...timestamps);
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  timestamps.push(now);
  buckets.set(clientIp, timestamps);
  while (buckets.size > MAX_TRACKED_IPS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimiterForTests(): void {
  buckets.clear();
}
