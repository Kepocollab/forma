/* Pure statement checks, offline prompt hints, and Escape-ladder priority checks for DesktopOpenUiOverlay. */
import { hasAnyOutil } from "./creationsBridge";

export type SurfaceKind = "outil" | "notebook" | "status" | "rich";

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

/** True when a top-level statement assigns `componentName(...)` (never matches quoted string literals). */
export function hasProgramComponent(code: string, componentName: string): boolean {
  const re = new RegExp(`^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*${componentName}\\s*\\(`, "m");
  return re.test(code);
}

/** Counts top-level component assignments matching `componentName`. */
export function countProgramComponent(code: string, componentName: string): number {
  const re = new RegExp(`^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*${componentName}\\s*\\(`, "gm");
  return code.match(re)?.length ?? 0;
}

export const hasFallbackCard = (code: string): boolean => hasProgramComponent(code, "OutilFallback");

export function extractSurfaceKind(code: string): SurfaceKind {
  const nbCount = countProgramComponent(code, "NotebookBoard");
  if (hasAnyOutil(code) || nbCount > 1) return "outil";
  if (nbCount === 1) return "notebook";
  if (hasProgramComponent(code, "OutilClarify") || hasProgramComponent(code, "OutilPluginPrompt") || hasProgramComponent(code, "OutilFallback")) return "status";
  return "rich";
}

const HIGHER_PRIORITY_ESCAPE_SEL = [
  '.forma-modal-sheet:not([data-closing="true"])',
  '.sf-modal-backdrop:not([data-closing="true"])',
  ".fc-modal",
  ".outil-ctx-menu:not([data-closing])",
  ".forma-select-menu:not([data-closing='true'])",
  ".ns-pop:not([data-closing='true'])",
  ".fs-popup:not([data-closing='true'])",
  ".av-size:not([data-closing='true'])",
  ".forma-lq[data-open='true']",
  "[data-testid='source-attach-menu']",
  "[data-testid='native-paste-layer']",
  ".fc-attach-menu-list:not([data-closing='true'])",
  ".oui-sheet:not([data-closing='true'])",
  ".outil-dp:not([data-closing='true'])",
  '.lasso-surface[data-resizing="true"]',
  '.wd-menu:not([data-closing="true"])',
  '.wd-start:not([data-closing="true"])',
  ".ep-add-pop",
].join(", ");

/** Decision #3 Escape ladder: IME -> menu/modal/popover/Ask bar/code sheet -> active draw (notebook close may cancel notebook draw) -> overlay -> repere -> dock/unlink. */
export function hasHigherPriorityEscapeTarget(allowNotebookDrawing = false): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector(HIGHER_PRIORITY_ESCAPE_SEL)) return true;
  if (document.documentElement.dataset.formaOutilDrawing === "true") return true;
  if (!allowNotebookDrawing && document.documentElement.dataset.formaNotebookDrawing === "true") return true;
  return Boolean(document.querySelector('[data-draw-state="drawing"]'));
}
