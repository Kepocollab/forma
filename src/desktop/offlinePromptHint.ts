/* Lightweight one-shot offline prompt hints shared between TopBar menus and desktop overlays. */
const OFFLINE_HINT_TTL_MS = 6_000;
const offlineHints = new Map<string, number>();
const normHint = (raw: string): string => raw.trim().toLowerCase().replace(/\s+/g, " ");

/** Marks a prompt whose live router call just failed so the overlay renders locally without double-hitting `/api/live`. */
export function markOfflinePromptHint(prompt: string): void {
  const key = normHint(prompt);
  if (key) offlineHints.set(key, Date.now() + OFFLINE_HINT_TTL_MS);
}

/** One-shot consumer: explicit retries bypass this automatically because the entry is cleared on read. */
export function consumeOfflinePromptHint(prompt: string): boolean {
  const key = normHint(prompt);
  if (!key) return false;
  const expiresAt = offlineHints.get(key);
  offlineHints.delete(key);
  return typeof expiresAt === "number" && expiresAt >= Date.now();
}
