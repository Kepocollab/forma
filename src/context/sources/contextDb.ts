import { clearOrigin, freshContext } from "@/engine/originKey";
import type { LocalSource, ProvenanceEntry, WorkspaceContextRecord } from "../types";

export const DB_NAME = "forma-context-db";
export const DB_VERSION = 1;
const STORE_NAME = "contexts";

/** Thrown when IndexedDB quota is exceeded — never silently falls back to localStorage or network. */
export class ContextStorageQuotaError extends Error {
  constructor(message = "Espace de stockage local saturé — libérez ou oubliez d’anciennes sources locales.") {
    super(message);
    this.name = "ContextStorageQuotaError";
  }
}

const memoryFallbackStore = new Map<string, WorkspaceContextRecord>();

function cloneRecord(record: WorkspaceContextRecord): WorkspaceContextRecord {
  if (typeof structuredClone === "function") return structuredClone(record);
  return JSON.parse(JSON.stringify(record)) as WorkspaceContextRecord;
}

function isQuotaError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { name?: unknown; code?: unknown };
  return e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014;
}

function stripMemorySource(source: LocalSource): LocalSource {
  if (source.retention === "device") return { ...source };
  const stripped: LocalSource = {
    id: source.id,
    ownerWorkspaceId: source.ownerWorkspaceId,
    version: source.version,
    kind: source.kind,
    title: source.title,
    availability: "detached",
    retention: "memory",
    fingerprint: source.fingerprint,
    sizeBytes: source.sizeBytes,
    addedAt: source.addedAt,
    ...(source.mimeType ? { mimeType: source.mimeType } : {}),
    ...(source.author ? { author: source.author } : {}),
    ...(source.timestamp ? { timestamp: source.timestamp } : {}),
    ...(source.pageCount !== undefined ? { pageCount: source.pageCount } : {}),
    ...(source.rowCount !== undefined ? { rowCount: source.rowCount } : {}),
    ...(source.csvTruncated ? { csvTruncated: true } : {}),
    ...(source.columnCount !== undefined ? { columnCount: source.columnCount } : {}),
    ...(source.width !== undefined ? { width: source.width } : {}),
    ...(source.height !== undefined ? { height: source.height } : {}),
    ...(source.referencedWorkspaceId ? { referencedWorkspaceId: source.referencedWorkspaceId } : {}),
    ...(source.referencedRevision !== undefined ? { referencedRevision: source.referencedRevision } : {}),
  };
  return stripped;
}

/**
 * Enforces retention privacy rules before persistence:
 * - `retention === "memory"` strips raw contents (`rawText`, `csvRows`, `pdfPages`, `previewDataUrl`)
 *   and its excerpts, marking `availability = "detached"` ("Rattacher la source").
 * - `retention === "device"` keeps source contents and excerpts locally in IndexedDB.
 * - Validated `facts`, `provenance`, `revision`, and `appliedFingerprints` are always preserved.
 */
export function sanitizeRecordForStorage(record: WorkspaceContextRecord): WorkspaceContextRecord {
  const cloned = cloneRecord(record);
  const deviceSourceIds = new Set(
    cloned.sources.filter((src) => src.retention === "device").map((src) => src.id),
  );
  const sources = cloned.sources.map(stripMemorySource);
  const excerpts = cloned.excerpts.filter((exc) => deviceSourceIds.has(exc.sourceId));
  if (cloned.briefSourceId && !deviceSourceIds.has(cloned.briefSourceId)) delete cloned.briefQuote;
  for (const entry of Object.values(cloned.provenance)) {
    if (!entry.sourceId || deviceSourceIds.has(entry.sourceId)) continue;
    delete entry.quote;
    delete entry.authorLine;
    if (entry.anchor?.kind === "text" || entry.anchor?.kind === "pdf") delete entry.anchor;
  }

  return {
    ...cloned,
    sources,
    excerpts,
  };
}

function revokeSourceBlobUrls(source: LocalSource): void {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  if (source.previewDataUrl?.startsWith("blob:")) {
    URL.revokeObjectURL(source.previewDataUrl);
  }
  if (source.pdfPages) {
    for (const page of source.pdfPages) {
      if (page.previewDataUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(page.previewDataUrl);
      }
    }
  }
}

function openContextDb(requireReadable = false): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    let blocked = false;
    const failure = () => requireReadable ? reject(new Error("Local source storage is unavailable.")) : resolve(null);
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "workspaceId" });
        }
      };
      request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
      request.onerror = failure;
      if (requireReadable) request.onblocked = () => { blocked = true; failure(); };
    } catch {
      failure();
    }
  });
}

export async function loadWorkspaceContext(
  workspaceId: string,
  options?: { requireReadable?: boolean },
): Promise<WorkspaceContextRecord | null> {
  if (!workspaceId) return null;
  const db = await openContextDb(options?.requireReadable);
  if (!db) {
    const item = memoryFallbackStore.get(workspaceId);
    return item ? cloneRecord(item) : null;
  }

  return new Promise((resolve, reject) => {
    const failure = () => {
      db.close();
      if (options?.requireReadable) reject(new Error("Could not read the previous source record."));
      else resolve(null);
    };
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(workspaceId);
      let result: WorkspaceContextRecord | null = null;
      req.onsuccess = () => {
        try {
          const loaded = req.result as WorkspaceContextRecord | undefined;
          result = loaded ? cloneRecord(loaded) : null;
        } catch { failure(); }
      };
      req.onerror = failure;
      tx.onabort = failure;
      tx.oncomplete = () => { db.close(); resolve(result); };
    } catch { failure(); }
  });
}

export async function saveWorkspaceContext(record: WorkspaceContextRecord): Promise<void> {
  if (!freshContext(record.workspaceId,record)) clearOrigin(record.workspaceId);
  const sanitized = sanitizeRecordForStorage(record);
  const db = await openContextDb();
  if (!db) {
    memoryFallbackStore.set(sanitized.workspaceId, cloneRecord(sanitized));
    return;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(sanitized);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error;
        db.close();
        if (isQuotaError(err)) reject(new ContextStorageQuotaError());
        else reject(err ?? new Error("Impossible d’enregistrer le contexte local."));
      };
      tx.onabort = () => {
        const err = tx.error;
        db.close();
        if (isQuotaError(err)) reject(new ContextStorageQuotaError());
        else reject(err ?? new Error("Transaction IndexedDB interrompue."));
      };
    } catch (err: unknown) {
      db.close();
      if (isQuotaError(err)) reject(new ContextStorageQuotaError());
      else reject(err instanceof Error ? err : new Error("Erreur de stockage local."));
    }
  });
}

/**
 * Removes raw data and excerpts for a forgotten source, revokes any blob URLs,
 * marks linked provenance entries `unavailable: true`, and preserves validated decision values.
 */
export function forgetSourceInRecord(
  record: WorkspaceContextRecord,
  sourceId: string,
): WorkspaceContextRecord {
  const target = record.sources.find((src) => src.id === sourceId);
  if (target) revokeSourceBlobUrls(target);

  const sources = record.sources.filter((src) => src.id !== sourceId);
  const excerpts = record.excerpts.filter((exc) => exc.sourceId !== sourceId);

  const provenance: Record<string, ProvenanceEntry> = {};
  for (const [key, entry] of Object.entries(record.provenance)) {
    if (entry.sourceId === sourceId) {
      const sanitizedEntry: ProvenanceEntry = {
        refId: entry.refId,
        label: entry.label,
        valueDisplay: entry.valueDisplay,
        origin: entry.origin,
        unavailable: true,
        ...(entry.sourceTitle ? { sourceTitle: entry.sourceTitle } : {}),
        ...(entry.sourceKind ? { sourceKind: entry.sourceKind } : {}),
        ...(entry.formula ? { formula: entry.formula } : {}),
        ...(entry.inputs ? { inputs: entry.inputs } : {}),
        ...(entry.originalValue ? { originalValue: entry.originalValue } : {}),
      };
      provenance[key] = sanitizedEntry;
    } else {
      provenance[key] = entry;
    }
  }

  const dropBrief = record.briefSourceId === sourceId;
  return {
    ...record,
    pending: undefined,
    sources,
    excerpts,
    provenance,
    hasPrivateSources: sources.length > 0 || Object.keys(provenance).length > 0,
    ...(dropBrief ? { briefSourceId: undefined, briefQuote: undefined } : {}),
    updatedAt: Date.now(),
  };
}

export async function deleteWorkspaceContext(workspaceId: string): Promise<void> {
  if (!workspaceId) return;
  const existing = await loadWorkspaceContext(workspaceId);
  if (existing) {
    for (const source of existing.sources) revokeSourceBlobUrls(source);
  }
  memoryFallbackStore.delete(workspaceId);

  const db = await openContextDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(workspaceId);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); resolve(); };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function resetMemoryContextStoreForTests(): void {
  memoryFallbackStore.clear();
}
