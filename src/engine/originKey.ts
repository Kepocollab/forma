import type { WorkspaceContextRecord } from "@/context/types";

export const originKey=(id:string)=>"forma-creation-v1:"+id;

/** A flag alone is not evidence that an existing tool has never held files. */
export function freshContext(id:string,record?:WorkspaceContextRecord) {
  if (!record || record.workspaceId!==id || record.revision!==0 || record.hasPrivateSources!==false ||
      record.pending || record.briefQuote || record.briefSourceId || record.targetDate) return false;
  const fields=[record.sources,record.excerpts,record.facts,record.appliedFingerprints];
  return fields.every(list=>Array.isArray(list) && !list.length) && !!record.provenance &&
    typeof record.provenance==="object" && !Array.isArray(record.provenance) && !Object.keys(record.provenance).length;
}

/** Invalidate pending receipts synchronously, including in a second tab. */
export function clearOrigin(id:string) {
  try { localStorage.removeItem(originKey(id)); } catch { /* Unreadable storage never qualifies. */ }
}
