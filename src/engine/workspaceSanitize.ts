import { migrateLegacyRentWorkspace } from "./rentHorizonMigration";
import { migrateLedgerPlans } from "@/ledger/plansMigration";

export type WorkspaceStatus = "exploring" | "locked";
export const MAX_DECISION_NOTE_CHARS = 240;

/** One living OpenUI workspace persisted beside the Rust streaming engine. */
export interface SavedWorkspace {
  id: string;
  scenarioId: string;
  title: string;
  code: string;
  state: Record<string, unknown>;
  patchCount: number;
  updatedAt: number;
  status?: WorkspaceStatus;
  /** Slow Burn decision note ("why this call?"), clipped to 240 chars. */
  note?: string;
  /** The request that created this workspace, kept so it can be regenerated in place. */
  prompt?: string;
  /** The original route survives a completed run. Absence never implies permission to send. */
  viaAi?: boolean;
  /** Set while a generation is running; still present after a reload means it was interrupted. */
  run?: SavedRun;
  /** True when the workspace derives from local sources: never synced to /api/workspaces. */
  localOnly?: boolean;
  ink?: "amber" | "steel" | "iris" | "teal";
}

export interface SavedRun {
  viaAi?: boolean;
  prompt: string;
  kind: "create" | "refine";
  startedAt: number;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toSavedRun(value: unknown): SavedRun | null {
  if (!isPlainObject(value)) return null;
  const { prompt, kind, startedAt } = value;
  if (typeof prompt !== "string" || (kind !== "create" && kind !== "refine") || typeof startedAt !== "number") return null;
  return { prompt: prompt.slice(0, 2000), kind, startedAt, ...(typeof value.viaAi === "boolean" ? { viaAi: value.viaAi } : {}) };
}

/** Single-line, whitespace-collapsed decision note; empty when absent. */
export function sanitizeDecisionNote(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const clean = raw.replace(/\s+/g, " ").trim();
  return clean.length <= MAX_DECISION_NOTE_CHARS ? clean : clean.slice(0, MAX_DECISION_NOTE_CHARS);
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    return value.map(sanitizeValue).filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) return sanitizeStateSnapshot(value);
  return undefined;
}

/**
 * Keeps only JSON-serializable `$state` values, drops internal runtime keys
 * (`__openui_*`) and returns a clean clone safe to persist and rehydrate.
 */
export function sanitizeStateSnapshot(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith("__openui_") || key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const sanitized = sanitizeValue(value);
    if (sanitized !== undefined) clean[key] = sanitized;
  }
  return clean;
}

export function isPrivateWorkspace(item: { localOnly?: boolean; code?: string }) {
  return item.localOnly === true;
}

export function toSavedWorkspace(value: unknown): SavedWorkspace | null {
  if (!isPlainObject(value)) return null;
  const { id, scenarioId, title, code, state, patchCount, updatedAt, status, note, run, prompt, localOnly, ink } = value;
  const savedRun = toSavedRun(run);
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof scenarioId !== "string" || scenarioId.length === 0) return null;
  if (typeof title !== "string" || typeof code !== "string") return null;
  if (!isPlainObject(state)) return null;
  if (typeof patchCount !== "number" || !Number.isFinite(patchCount)) return null;
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) return null;
  return migrateLedgerPlans(migrateLegacyRentWorkspace({
    id,
    scenarioId,
    title,
    code,
    state: sanitizeStateSnapshot(state),
    patchCount: Math.max(0, Math.round(patchCount)),
    updatedAt,
    status: status === "locked" ? "locked" : "exploring",
    ...(sanitizeDecisionNote(note) ? { note: sanitizeDecisionNote(note) } : {}),
    ...(savedRun ? { run: savedRun } : {}),
    ...(typeof value.viaAi === "boolean" ? { viaAi: value.viaAi } : {}),
    ...(typeof prompt === "string" && prompt.length > 0 ? { prompt: prompt.slice(0, 2000) } : {}),
    ...(localOnly === true ? { localOnly: true } : {}),
    ...(ink === "amber" || ink === "steel" || ink === "iris" || ink === "teal" ? { ink } : {}),
  }));
}
