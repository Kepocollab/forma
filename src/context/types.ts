/**
 * Strict, discriminated contracts for Forma's local sources, excerpts, verifiable facts,
 * isolated impact simulations, provenance inspection, and privacy consent gates.
 *
 * Raw source bytes and excluded excerpts stay strictly local (in memory by default,
 * or opt-in local IndexedDB). Nothing here holds external paths or credentials.
 */

export type SourceKind = "text" | "markdown" | "csv" | "pdf" | "image" | "video" | "audio" | "code" | "doc" | "workspace";
export type RetentionMode = "memory" | "device";
export type SourceAvailability = "ready" | "detached" | "error";
export type FactOrigin = "observed" | "calculated" | "proposed" | "user";
export type ContextLang = "fr" | "en";

export interface LocalSource {
  id: string;
  ownerWorkspaceId: string;
  version: number;
  kind: SourceKind;
  title: string;
  availability: SourceAvailability;
  retention: RetentionMode;
  fingerprint: string;
  sizeBytes: number;
  mimeType?: string;
  author?: string;
  timestamp?: string;
  pageCount?: number;
  rowCount?: number;
  /** True when only the first supported rows are available for this source. */
  csvTruncated?: boolean;
  columnCount?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  decodeMs?: number;
  previewDataUrl?: string;
  /** Zero-copy browser Blob URL for instant <0.5ms previews (revoked on remove). */
  objectUrl?: string;
  /** Compact JPEG data URL prepared asynchronously for real multimodal Vision AI ingestion. */
  aiImageDataUrl?: string;
  errorMessage?: string;
  addedAt: number;
  /** For @workspace mentions: source workspace id and captured revision. */
  referencedWorkspaceId?: string;
  referencedRevision?: number;
  /** Raw text or structured payload kept only while availability === "ready". */
  rawText?: string;
  csvHeaders?: string[];
  csvRows?: string[][];
  pdfPages?: PdfPageContent[];
  imageRegion?: NormalizedRect;
}

export type NormalizedRect = readonly [x: number, y: number, w: number, h: number];

export interface PdfPageContent {
  page: number;
  text: string;
  previewDataUrl?: string;
  width: number;
  height: number;
}

export type SourceAnchor =
  | { kind: "text"; start: number; end: number; quote: string }
  | { kind: "pdf"; page: number; rect: NormalizedRect; quote: string }
  | { kind: "csv"; row: number; col: number; header: string; rawValue: string }
  | { kind: "image"; rect: NormalizedRect; extractedText?: string }
  | { kind: "workspace"; workspaceId: string; revision: number; field: string; factKey?: string; lang?: ContextLang };

export interface SourceExcerpt {
  id: string;
  sourceId: string;
  version: number;
  label: string;
  anchor: SourceAnchor;
  text: string;
  selected: boolean;
  /** For CSV sources: exact column indices selected (excluded columns never leave selection). */
  includedColumns?: number[];
  /** For PDF sources: 1-based page numbers selected. */
  includedPages?: number[];
}

export interface VerifiedFact {
  id: string;
  key: string;
  label: string;
  rawValue: string;
  normalizedValue: string | number | boolean | null;
  unit?: string;
  origin: FactOrigin;
  excerptIds: string[];
  formula?: string;
  inputFactIds?: string[];
  originalValue?: string | number | boolean | null;
  userValidated?: boolean;
}

export interface ProvenanceEntry {
  refId: string;
  label: string;
  valueDisplay: string;
  origin: FactOrigin;
  sourceId?: string;
  sourceTitle?: string;
  sourceKind?: SourceKind;
  sourceVersion?: number;
  excerptId?: string;
  quote?: string;
  authorLine?: string;
  anchor?: SourceAnchor;
  formula?: string;
  inputs?: Array<{ label: string; value: string; refId?: string }>;
  originalValue?: string;
  unavailable?: boolean;
}

export interface PlanImpactSnapshot {
  start: string;
  release: string;
  targetDate?: string;
  tasks: Array<{
    id: string;
    name: string;
    start: string;
    end: string;
    startDay: number;
    endDay: number;
    days: number;
    fixed: boolean;
    overlaps: Record<string, number>;
  }>;
}

export interface ParallelOverlapOption {
  taskId: string;
  parentId: string;
  maxOverlapDays: number;
  overlapDays: number;
  enabled: boolean;
  label: string;
  /** Value of the overlap before this simulation started (for faithful undo). */
  previousOverlapDays: number;
}

export interface QuoteImpactOffer {
  id: string;
  name: string;
  totalCents: number;
  deliveryDays: number | null;
  changedField?: string;
  previousFieldCents?: number;
  nextFieldCents?: number;
}

export interface AmbiguityChoice {
  id: string;
  label: string;
  detail?: string;
  sourceQuote?: string;
  /** Applies this resolution and yields an updated concrete proposal. */
  taskId?: string;
  daysDelta?: number;
  endDateIso?: string;
}

export type ImpactKind = "ledger" | "utility" | "plan" | "quotes" | "activity" | "ambiguous" | "contradiction";

export interface ImpactProposal {
  id: string;
  workspaceId: string;
  requestId: string;
  baseRevision: number;
  sourceVersions: Record<string, number>;
  sourceId: string;
  sourceFingerprint: string;
  excerptId: string;
  kind: ImpactKind;
  lang: ContextLang;
  status: "ready" | "preview" | "applied" | "stale";
  title: string;
  summary: string;
  authorLine?: string;
  messageText: string;
  highlightQuote: string;
  explanation: string;
  /** Exact state/code changes to commit atomically on Apply. */
  targetTaskId?: string;
  addedDays?: number;
  planBefore?: PlanImpactSnapshot;
  planAfter?: PlanImpactSnapshot;
  parallelOption?: ParallelOverlapOption;
  quotesBefore?: { winner: string | null; offers: QuoteImpactOffer[]; maxDays: number | null };
  quotesAfter?: { winner: string | null; offers: QuoteImpactOffer[]; maxDays: number | null; gapCents: number | null };
  quoteTargetVendor?: string;
  quoteCurrency?: string;
  quoteSignature?: string;
  quoteDeltaCents?: number;
  quoteField?: string;
  /** Ambiguity / contradiction choices requiring explicit user decision. */
  choices?: AmbiguityChoice[];
  selectedTaskId?: string;
  selectedDaysDelta?: number;
  selectedEndDate?: string;
  /** Code + state patch computed for atomic commit. */
  nextCode?: string;
  stateChanges: Record<string, unknown>;
  /** Provenance entries added when this proposal is applied. */
  addedProvenance: ProvenanceEntry[];
}

export interface WorkspaceContextRecord {
  pending?: { version: string; proposal: ImpactProposal };
  workspaceId: string;
  revision: number;
  sources: LocalSource[];
  excerpts: SourceExcerpt[];
  facts: VerifiedFact[];
  provenance: Record<string, ProvenanceEntry>;
  appliedFingerprints: string[];
  /** Explicit flag: workspace contains or derived from local sources (kept off remote sync). */
  hasPrivateSources: boolean;
  /** Optional brief summary for collapsible "Brief initial" pill on Plan surfaces. */
  briefQuote?: string;
  briefSourceId?: string;
  targetDate?: string;
  updatedAt: number;
}

export interface RemoteConsentItem {
  id: string;
  label: string;
  kind: "prompt" | "excerpt" | "state";
  columns?: number;
  preview: string;
  included: boolean;
}

export interface RemoteConsentRequest {
  id: string;
  intent?: "create" | "variant" | "retry";
  workspaceId: string;
  destination: string;
  actionLabel: string;
  items: RemoteConsentItem[];
}

export interface SanitizedExportCheck {
  allowed: boolean;
  blockedReason?: string;
  derivedValuesNotice?: string;
  redactedContent: string;
  leakedTokens: string[];
}
