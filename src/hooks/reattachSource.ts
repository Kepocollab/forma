import { updateCsvSelectedColumns, type ImportedSourceResult } from "@/context/sources";
import type { LocalSource, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";

type Result =
  | { status: "attached"; reviewSelection: boolean }
  | { status: "obsolete" } | { status: "different" }
  | { status: "unreadable"; detail?: string };

type Request = {
  workspaceId: string; sourceId: string; file: File;
  mayAttach: () => boolean;
  read: (file: File, owner: string) => Promise<ImportedSourceResult>;
  current: (workspaceId: string) => WorkspaceContextRecord | undefined;
  save: (record: WorkspaceContextRecord) => void;
};

function passages(record: WorkspaceContextRecord, sourceId: string) {
  return record.excerpts.filter(excerpt => excerpt.sourceId === sourceId);
}

function parkExcerpt(excerpt: SourceExcerpt, source: LocalSource): SourceExcerpt {
  if (excerpt.anchor.kind === "csv") {
    // The source reader can reveal columns afterwards. Do not revive a lost selection.
    return updateCsvSelectedColumns(source, { ...excerpt, sourceId: source.id }, []);
  }
  return { ...excerpt, sourceId: source.id, selected: false };
}

/** Restore the same document to the same slot. Results never replace another source or a newer edit. */
export async function reattachOriginal(request: Request): Promise<Result> {
  const { workspaceId, sourceId, file, mayAttach, current, save, read } = request;
  const obsolete = { status: "obsolete" } as const;
  const before = current(workspaceId);
  if (!mayAttach() || before?.workspaceId !== workspaceId) return obsolete;
  const target = before.sources.find(source => source.id === sourceId);
  if (!target || target.ownerWorkspaceId !== workspaceId || target.availability !== "detached") return obsolete;
  const oldExcerpts = passages(before, sourceId);

  let incoming: ImportedSourceResult;
  try { incoming = await read(file, workspaceId); }
  catch { return { status: "unreadable" }; }

  const latest = current(workspaceId);
  if (!mayAttach() || latest?.workspaceId !== workspaceId || incoming.source.ownerWorkspaceId !== workspaceId ||
    latest.sources.find(source => source.id === sourceId) !== target) return obsolete;
  const liveExcerpts = passages(latest, sourceId);
  if (liveExcerpts.length !== oldExcerpts.length || liveExcerpts.some((excerpt, i) => excerpt !== oldExcerpts[i])) return obsolete;
  const document = incoming.source;
  if (document.availability !== "ready") return { status: "unreadable", detail: document.errorMessage };
  if (document.fingerprint !== target.fingerprint || document.kind !== target.kind) return { status: "different" };

  const restored = {
    ...document, id: target.id, title: target.title, addedAt: target.addedAt, retention: target.retention,
    version: target.version + 1, ...(target.imageRegion ? { imageRegion: target.imageRegion } : {}),
  };
  const fresh = incoming.excerpts.filter(excerpt => excerpt.sourceId === document.id);
  // If selections survived, keep their edits, exact IDs and exclusions. Otherwise show all passages unchecked.
  const restoredExcerpts = liveExcerpts.length ? liveExcerpts : fresh.map(excerpt => parkExcerpt(excerpt, restored));
  save({
    ...latest, sources: latest.sources.map(source => source === target ? restored : source),
    excerpts: [...latest.excerpts.filter(excerpt => excerpt.sourceId !== sourceId), ...restoredExcerpts],
    updatedAt: Date.now(),
  });
  return { status: "attached", reviewSelection: !liveExcerpts.length && Boolean(fresh.length) };
}
