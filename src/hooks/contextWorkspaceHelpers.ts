import type {
  ContextLang,
  ImpactProposal,
  LocalSource,
  NormalizedRect,
  ProvenanceEntry,
  RetentionMode,
  SourceExcerpt,
  VerifiedFact,
  WorkspaceContextRecord,
} from "@/context/types";
import {
  updateCsvSelectedColumns,
  updateImageExcerptText,
} from "@/context/sources";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { MentionWorkspaceItem } from "@/components/context/SourceAttachMenu";
import { deriveWorkspaceVerdict } from "@/engine/workspaceVerdict";

export function emptyContextRecord(workspaceId: string): WorkspaceContextRecord {
  return {
    workspaceId,
    revision: 0,
    sources: [],
    excerpts: [],
    facts: [],
    provenance: {},
    appliedFingerprints: [],
    hasPrivateSources: false,
    updatedAt: Date.now(),
  };
}

export function cloneRecord(record: WorkspaceContextRecord): WorkspaceContextRecord {
  return {
    ...record,
    sources: record.sources.map((s) => ({ ...s })),
    excerpts: record.excerpts.map((e) => ({ ...e })),
    facts: record.facts.map((f) => ({ ...f })),
    provenance: { ...record.provenance },
    appliedFingerprints: [...record.appliedFingerprints],
  };
}

export function forkRecord(base: WorkspaceContextRecord, workspaceId: string): WorkspaceContextRecord {
  const copy = cloneRecord(base);
  copy.workspaceId = workspaceId;
  delete copy.pending;
  copy.sources = copy.sources.map(source => ({ ...source, ownerWorkspaceId: workspaceId }));
  copy.updatedAt = Date.now();
  return copy;
}

export function mergeSourcesIntoRecord(
  base: WorkspaceContextRecord,
  addedSources: readonly LocalSource[],
  addedExcerpts: readonly SourceExcerpt[],
  extra?: {
    facts?: VerifiedFact[];
    provenance?: Record<string, ProvenanceEntry>;
    briefQuote?: string;
    briefSourceId?: string;
    targetDate?: string;
    bumpRevision?: boolean;
    appliedFingerprint?: string;
  },
): WorkspaceContextRecord {
  const bySource = new Map(base.sources.map((s) => [s.id, s]));
  for (const s of addedSources) bySource.set(s.id, { ...s, ownerWorkspaceId: base.workspaceId });
  const byExcerpt = new Map(base.excerpts.map((e) => [e.id, e]));
  for (const e of addedExcerpts) byExcerpt.set(e.id, e);
  const fps = new Set(base.appliedFingerprints);
  if (extra?.appliedFingerprint) fps.add(extra.appliedFingerprint);

  return {
    ...base,
    pending: extra?.bumpRevision ? undefined : base.pending,
    revision: extra?.bumpRevision ? base.revision + 1 : base.revision,
    sources: [...bySource.values()],
    excerpts: [...byExcerpt.values()],
    facts: extra?.facts ? [...base.facts, ...extra.facts] : base.facts,
    provenance: extra?.provenance ? { ...base.provenance, ...extra.provenance } : base.provenance,
    appliedFingerprints: [...fps],
    hasPrivateSources: base.hasPrivateSources || bySource.size > 0,
    briefQuote: extra?.briefQuote ?? base.briefQuote,
    briefSourceId: extra?.briefSourceId ?? base.briefSourceId,
    targetDate: extra?.targetDate ?? base.targetDate,
    updatedAt: Date.now(),
  };
}

export function toggleExcerptInList(
  excerpts: readonly SourceExcerpt[],
  excerptId: string,
  selected: boolean,
): SourceExcerpt[] {
  return excerpts.map((e) => (e.id === excerptId ? { ...e, selected } : e));
}

export function editExcerptTextInList(
  excerpts: readonly SourceExcerpt[],
  excerptId: string,
  text: string,
): SourceExcerpt[] {
  return excerpts.map((e) => (e.id === excerptId ? { ...e, text } : e));
}

export function togglePdfPageInList(
  excerpts: readonly SourceExcerpt[],
  sourceId: string,
  page: number,
  selected: boolean,
): SourceExcerpt[] {
  return excerpts.map((e) =>
    e.sourceId === sourceId && e.anchor.kind === "pdf" && e.anchor.page === page
      ? { ...e, selected }
      : e,
  );
}

export function toggleCsvColumnInList(
  sources: readonly LocalSource[],
  excerpts: readonly SourceExcerpt[],
  sourceId: string,
  colIndex: number,
  included: boolean,
): SourceExcerpt[] {
  const source = sources.find((s) => s.id === sourceId);
  if (!source) return [...excerpts];
  return excerpts.map((e) => {
    if (e.sourceId !== sourceId || e.anchor.kind !== "csv") return e;
    const current = new Set(e.includedColumns ?? (source.csvHeaders ?? []).map((_, i) => i));
    if (included) current.add(colIndex);
    else current.delete(colIndex);
    return updateCsvSelectedColumns(source, e, [...current].sort((a, b) => a - b));
  });
}

export function updateImageRegionInLists(
  sources: readonly LocalSource[],
  excerpts: readonly SourceExcerpt[],
  sourceId: string,
  rect: NormalizedRect,
  confirmedText: string,
): { sources: LocalSource[]; excerpts: SourceExcerpt[] } {
  const nextSources = sources.map((s) => (s.id === sourceId ? { ...s, imageRegion: rect } : s));
  const target = nextSources.find((s) => s.id === sourceId);
  if (!target) return { sources: nextSources, excerpts: [...excerpts] };
  const nextExcerpts = excerpts.map((e) =>
    e.sourceId === sourceId ? updateImageExcerptText(target, e, rect, confirmedText).excerpt : e,
  );
  return { sources: nextSources, excerpts: nextExcerpts };
}

export function setRetentionInSources(
  sources: readonly LocalSource[],
  sourceId: string,
  retention: RetentionMode,
): LocalSource[] {
  return sources.map((s) => (s.id === sourceId ? { ...s, retention } : s));
}

export function toMentionItems(
  workspaces: readonly SavedWorkspace[],
  excludeId: string,
): MentionWorkspaceItem[] {
  return workspaces
    .filter((w) => w.id !== excludeId && w.code.length > 0)
    .map((w) => {
      const verdict = deriveWorkspaceVerdict(w).pill;
      return {
        id: w.id,
        title: w.title,
        updatedAt: w.updatedAt,
        ...(verdict ? { summary: verdict } : {}),
      };
    });
}

export function detectContextLang(text: string): ContextLang {
  if (/[àâçéèêëîïôùûüœ]|\b(mai|lancement|devis|s[ée]ances?|jours?|pr[ée]parer|comparatif|planning\s+projet|suivi|sortie|t[âa]ches?|offre|livraison|installation|fournisseur)\b/i.test(text)) return "fr";
  return "en";
}

export function applyPdfPagesChange(
  excerpts: readonly SourceExcerpt[],
  sourceId: string,
  pages: number[],
): SourceExcerpt[] {
  const set = new Set(pages);
  return excerpts.map((exc) =>
    exc.sourceId === sourceId && exc.anchor.kind === "pdf"
      ? { ...exc, selected: set.has(exc.anchor.page) }
      : exc,
  );
}

export function applyCsvColsChange(
  sources: readonly LocalSource[],
  excerpts: readonly SourceExcerpt[],
  sourceId: string,
  cols: number[],
): SourceExcerpt[] {
  const src = sources.find((item) => item.id === sourceId);
  if (!src) return [...excerpts];
  return excerpts.map((exc) =>
    exc.sourceId === sourceId && exc.anchor.kind === "csv"
      ? updateCsvSelectedColumns(src, exc, cols)
      : exc,
  );
}

export function extractMentionFields(target: SavedWorkspace): Record<string, string> {
  const fields: Record<string, string> = { Titre: target.title };
  if (target.localOnly || /(?:MonthlyLedger|DayPlanner|EvidenceGrid|QuoteDecision)\(/.test(target.code)) {
    const { headline } = deriveWorkspaceVerdict(target);
    if (headline && headline !== target.title) fields.Résultat = headline;
    return fields;
  }
  if (target.note) fields.Note = target.note;
  for (const [k, v] of Object.entries(target.state)) {
    if (k.startsWith("$") && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) {
      fields[k] = String(v);
    }
  }
  return fields;
}

export function isProposalStale(
  proposal: ImpactProposal | null,
  record: WorkspaceContextRecord | undefined,
): boolean {
  if (!proposal || proposal.status === "applied") return false;
  if (!record) return false;
  if (proposal.baseRevision !== record.revision) return true;
  if (proposal.planBefore) {
    // All plan proposals (including ambiguity) carry the exact text that was parsed.
    const excerpt = record.excerpts.find((item) => item.id === proposal.excerptId && item.sourceId === proposal.sourceId);
    if (!excerpt?.selected || excerpt.text !== proposal.messageText) return true;
    if (!record.sources.some((source) => source.id === proposal.sourceId && source.availability === "ready")) return true;
  }
  for (const [sid, ver] of Object.entries(proposal.sourceVersions)) {
    const src = record.sources.find((s) => s.id === sid);
    if (src && src.version !== ver) return true;
  }
  return false;
}
