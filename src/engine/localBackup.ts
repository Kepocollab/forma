import { z } from "zod";
import { backupForms } from "./formDrafts";
import { parseImportedOpenUiSnapshot, prepareOpenUiExport } from "./openuiImport";
import { createCustomWorkspaceId, sanitizeDecisionNote, sanitizeStateSnapshot, type SavedWorkspace } from "./workspaceStore";

/** A private local file, separate from a share URL or a portable public brief. No prompts, keys, or source attachments. */
const backup = z.object({
  format: z.literal("forma-workspace"),
  version: z.literal(1),
  title: z.string().trim().min(1).max(500),
  scenarioId: z.string().trim().min(1).max(100),
  code: z.string().max(180_000),
  note: z.string().max(240).optional(),
  state: z.record(z.string().max(220), z.unknown()),
  forms: backupForms.optional(),
  status: z.enum(["exploring", "locked"]),
  patchCount: z.number().int().min(0),
}).strict();

export const MAX_BACKUP_BYTES = 12_000_000;

export function writeBackup({ title, scenarioId, code, note, state, status, patchCount }: SavedWorkspace, forms?: Record<string, unknown>) {
  const snapshot = prepareOpenUiExport(code);
  if (!snapshot) return "";
  return JSON.stringify({
    format: "forma-workspace", version: 1, title, scenarioId, code: snapshot,
    forms: forms && Object.keys(forms).length ? forms : undefined,
    note: sanitizeDecisionNote(note) || undefined, status: status ?? "exploring", patchCount, state: sanitizeStateSnapshot(state),
  });
}

export function readBackup(text: string): (SavedWorkspace & { forms?: z.infer<typeof backupForms> }) | null {
  if (!text || text.length > MAX_BACKUP_BYTES) return null;
  try {
    const item = backup.safeParse(JSON.parse(text));
    if (!item.success) return null;
    const { title, scenarioId, code, note, status, state, patchCount } = item.data;
    const parsed = parseImportedOpenUiSnapshot(code);
    if (!parsed.ok) return null;
    return {
      id: createCustomWorkspaceId(), title, scenarioId, code: parsed.code, status, patchCount, localOnly: true,
      ...(item.data.forms ? { forms: item.data.forms } : {}),
      ...(note ? { note: sanitizeDecisionNote(note) } : {}), state: sanitizeStateSnapshot(state), updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}
