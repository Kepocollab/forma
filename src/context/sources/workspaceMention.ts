import type { SavedWorkspace } from "../../engine/workspaceStore";
import type { LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { computeFingerprint, makeSourceId, utf8ByteLength } from "./limits";

export interface MentionableWorkspaceSummary {
  id: string;
  title: string;
  scenarioId: string;
  revision: number;
  updatedAt: number;
  status: "exploring" | "locked";
  note?: string;
  summaryFields: Record<string, string>;
}

const MAX_SUMMARY_FIELDS = 16;

function formatScalarField(value: unknown): string | null {
  if (typeof value === "string") {
    const clean = value.trim();
    return clean.length > 0 && clean.length <= 160 ? clean : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return null;
}

function extractCleanSummaryFields(workspace: SavedWorkspace): Record<string, string> {
  const fields: Record<string, string> = {};
  if (workspace.note && workspace.note.trim().length > 0) {
    fields["Note de décision"] = workspace.note.trim();
  }
  fields["Statut"] = workspace.status === "locked" ? "Verrouillé" : "En cours";

  let added = 0;
  for (const [key, value] of Object.entries(workspace.state)) {
    if (added >= MAX_SUMMARY_FIELDS) break;
    if (key.startsWith("__") || /raw|source|file|bytes|preview|pdf|csv/i.test(key)) continue;
    const formatted = formatScalarField(value);
    if (formatted !== null) {
      fields[key] = formatted;
      added += 1;
    }
  }
  return fields;
}

/** Lists local workspaces eligible for `@workspace` mention (never includes the current workspace). */
export function listMentionableWorkspaces(
  workspaces: readonly SavedWorkspace[],
  currentWorkspaceId: string,
  revisions?: Readonly<Record<string, number>>,
): MentionableWorkspaceSummary[] {
  return workspaces
    .filter((ws) => ws.id !== currentWorkspaceId && ws.title.trim().length > 0)
    .map((ws) => ({
      id: ws.id,
      title: ws.title,
      scenarioId: ws.scenarioId,
      revision: revisions?.[ws.id] ?? ws.patchCount,
      updatedAt: ws.updatedAt,
      status: ws.status === "locked" ? "locked" : "exploring",
      ...(ws.note ? { note: ws.note } : {}),
      summaryFields: extractCleanSummaryFields(ws),
    }));
}

/**
 * Creates an isolated, immutable snapshot copy of selected fields from another local workspace.
 * Never creates a mutable live link, never recurses, and never copies raw source files.
 */
export function createWorkspaceMentionSource(params: {
  ownerWorkspaceId: string;
  targetWorkspace: SavedWorkspace;
  targetRevision: number;
  selectedFields: Record<string, string> | { field:string;value:string;factKey:string;lang:"fr"|"en" }[];
  retention?: RetentionMode;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const sourceId = makeSourceId("wsref");
  const chosen=params.selectedFields;
  const cleanEntries = Array.isArray(chosen) ? chosen.map(({field,value,factKey,lang})=>[field,value,{factKey,lang}] as const)
    : Object.entries(chosen).map(([field, val]) => [field.trim(), val.trim(),{}] as const)
      .filter(([field, val]) => field.length > 0 && val.length > 0);

  const snapshotLines = cleanEntries.map(([field, val]) => `${field}: ${val}`);
  const snapshotText = snapshotLines.join("\n");

  const source: LocalSource = {
    id: sourceId,
    ownerWorkspaceId: params.ownerWorkspaceId,
    version: 1,
    kind: "workspace",
    title: `@${params.targetWorkspace.title}`,
    availability: "ready",
    retention: params.retention ?? "memory",
    fingerprint: computeFingerprint(
      `${params.targetWorkspace.id}@r${params.targetRevision}:${snapshotText}`,
    ),
    sizeBytes: utf8ByteLength(snapshotText),
    mimeType: "application/vnd.forma.workspace-snapshot",
    addedAt: Date.now(),
    referencedWorkspaceId: params.targetWorkspace.id,
    referencedRevision: params.targetRevision,
    rawText: snapshotText,
  };

  const excerpts: SourceExcerpt[] = cleanEntries.map(([field, val, local]) => ({
    id: makeSourceId("exc"),
    sourceId,
    version: 1,
    label: field,
    anchor: {
      kind: "workspace",
      workspaceId: params.targetWorkspace.id,
      revision: params.targetRevision,
      field, ...local,
    },
    text: `${field}: ${val}`,
    selected: true,
  }));

  return { source, excerpts };
}

/** Detects whether the referenced workspace has moved to a newer revision since snapshot capture. */
export function hasWorkspaceRevisionChanged(
  source: LocalSource,
  latestWorkspace?: SavedWorkspace,
  latestRevision?: number,
): boolean {
  if (source.kind !== "workspace" || !source.referencedWorkspaceId) return false;
  const capturedRev = source.referencedRevision;
  if (latestRevision !== undefined && capturedRev !== undefined) {
    return latestRevision !== capturedRev;
  }
  if (!latestWorkspace) return false;
  if (capturedRev !== undefined && latestWorkspace.patchCount !== capturedRev) {
    return true;
  }
  return latestWorkspace.updatedAt > source.addedAt;
}
