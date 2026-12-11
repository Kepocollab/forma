import type { StreamMode } from "@/engine/types";

/**
 * Boot decisions for the AI-first home (LOT 21), kept pure so the
 * auto-Live rule is unit-testable without rendering the session hook.
 */

/** Live auto-engages when the server reports a key, unless the user explicitly chose offline Instant in this session. */
export function resolveBootMode(available: boolean, userChoseInstant: boolean): StreamMode {
  return available && !userChoseInstant ? "live" : "instant";
}

/** A virgin visit (no saved workspace, no share hash) boots on the clean home canvas. */
export function shouldBootHome(opts: { hasSavedWorkspace: boolean; hasShareHash: boolean }): boolean {
  return !opts.hasSavedWorkspace && !opts.hasShareHash;
}
