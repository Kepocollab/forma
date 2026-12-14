import type { StreamMode } from "@/engine/types";

const LAST_OPEN = "forma-open-workspace";
const CHOSEN_MODE = "forma-session-mode";

/**
 * A chosen mode always wins. The probe never flips the session to offline:
 * "live" still answers every recognised local request instantly, and a key
 * that becomes available later upgrades this very session without a reload.
 */
export function resolveBootMode(_available: boolean, selected: StreamMode | null): StreamMode {
  return selected === "instant" ? "instant" : "live";
}

/** A missing key never blocks a request the built-in catalog can answer. */
export function localAnswerAllowed(available: boolean, localSupported: boolean): boolean {
  return !available && localSupported;
}

export function shouldBootHome(opts: { restoring: boolean; hasShareHash: boolean }): boolean {
  return !opts.restoring && !opts.hasShareHash;
}

export function tabWorkspace<T extends { id: string; code: string; run?: unknown }>(items: T[], selected: string, reload: boolean): T | undefined {
  return reload && selected ? items.find(w => w.id === selected && Boolean(w.code || w.run)) : undefined;
}

export function reloadingWorkspace<T extends { id: string; code: string }>(items: T[]) {
  try {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return tabWorkspace(items, sessionStorage.getItem(LAST_OPEN) ?? "", entry?.type === "reload");
  } catch { return undefined; }
}

export function rememberWorkspace(id: string) {
  try {
    if (id) sessionStorage.setItem(LAST_OPEN, id);
    else sessionStorage.removeItem(LAST_OPEN);
  } catch { /* Storage may be disabled. */ }
}

export function savedMode(): StreamMode | null {
  try { const mode = sessionStorage.getItem(CHOSEN_MODE); return mode === "live" || mode === "instant" ? mode : null; } catch { return null; }
}

export function rememberMode(mode: StreamMode) {
  try { sessionStorage.setItem(CHOSEN_MODE, mode); } catch { /* Current tab only. */ }
}
