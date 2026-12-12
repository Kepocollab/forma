import type { ImpactProposal, ProvenanceEntry, WorkspaceContextRecord } from "@/context/types";
import { computeFingerprint } from "@/context/sources/limits";
import { readQuotes } from "./quoteModel";

/** Bind a proposed amount or delivery window to the exact decision it was calculated for. */
export function decisionVersion(code: string, state: Record<string, unknown>) {
  const model = readQuotes(code, state);
  if (!model) return "";
  const { book, limits, table } = model;
  return computeFingerprint(JSON.stringify([book, limits, table.offers.map(o => [o.deliveryDays, o.cells.map(c => c.cents)])]));
}

export function withoutPassage(entry: ProvenanceEntry) {
  const copy = { ...entry };
  delete copy.quote;
  delete copy.anchor;
  delete copy.authorLine;
  return copy;
}

/** Never save a pasted message, a draft reply or replacement program as a pending correction. */
export function pendingQuote(proposal: ImpactProposal, code: string, state: Record<string, unknown>): WorkspaceContextRecord["pending"] {
  if (proposal.kind !== "quotes" || proposal.nextCode || !proposal.quoteField || proposal.status === "applied") return;
  const entries = Object.entries(proposal.stateChanges);
  if (entries.length !== 1 || !entries.every(([key, n]) => /^\$(lead\d+|q\d+_\d+)$/.test(key) && Number.isSafeInteger(n))) return;
  const version = decisionVersion(code, state);
  if (!version) return;
  const { id, workspaceId, requestId, baseRevision, sourceVersions, sourceId, sourceFingerprint, excerptId, lang,
    title, summary, explanation, quotesBefore, quotesAfter, quoteTargetVendor, quoteCurrency, quoteSignature,
    quoteDeltaCents, quoteField, stateChanges, addedProvenance } = proposal;
  return {
    version,
    proposal: {
      id, workspaceId, requestId, baseRevision, sourceVersions, sourceId, sourceFingerprint, excerptId, lang,
      title, summary, explanation, quotesBefore, quotesAfter, quoteTargetVendor, quoteCurrency, quoteSignature,
      quoteDeltaCents, quoteField, stateChanges, addedProvenance: addedProvenance.map(withoutPassage),
      kind: "quotes", status: "ready", messageText: "", highlightQuote: "",
    },
  };
}

export function resumePending(record: WorkspaceContextRecord | undefined, code: string, state: Record<string, unknown>) {
  if (!record?.pending) return null;
  const { proposal, version } = record.pending;
  if (record.workspaceId !== proposal.workspaceId || record.revision !== proposal.baseRevision) return null;
  const source = record.sources.find(s => s.id === proposal.sourceId);
  if (!source || source.version !== proposal.sourceVersions[source.id]) return null;
  return version === decisionVersion(code, state) ? proposal : null;
}
