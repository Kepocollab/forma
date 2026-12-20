/** Where the streamed OpenUI Lang came from. */
export type EngineSource = "rust-sse" | "local-fallback" | "live-gateway";

/** Instant (bundled catalog) or live (real model) surface generation. */
export type StreamMode = "instant" | "live";

/** Where a live credential currently resolves from. */
export type LiveKeySource = "env" | "session" | "browser" | "none";

/** Exact destination shown before submitting an isolated value. Never a credential. */
export type ReviewedRoute = Readonly<{
  origin:string; provider:LiveKeyConfig["provider"]; model:string; source:"env"|"session"; revision:string;
}>;

/** Browser routes are non-transferable object identities, not server certificates. */
export type BrowserRoute=Readonly<{origin:string; provider:LiveKeyConfig["provider"]; model:string; source:"browser"}>;
export type ApprovedDestination=ReviewedRoute|BrowserRoute;

/** Health of the `/api/live` gateway probe. */
export interface LiveStatus {
  available: boolean;
  provider: "openui-gateway" | "openai-compatible" | "none";
  model: string;
  models: string[];
  source?: LiveKeySource;
  reviewedRoute?: ReviewedRoute;
  supportsApprovedVariant?: true;
  supportsApprovedField?: true;
  supportsApprovedEdit?: true;
  supportsCreationRevision?: true;
}

/** One-click, RAM-only live provider configuration (never persisted). */
export interface LiveKeyConfig {
  apiKey: string;
  provider: "openui-gateway" | "openai-compatible";
  baseUrl?: string;
  model?: string;
}

/** One structured attachment forwarded to the live model (real Vision image or extracted text). */
export interface LiveAttachmentPart {
  kind: "image" | "text";
  label: string;
  readonly purpose?: "lasso" | "file";
  mimeType?: string;
  /** Compact `data:image/jpeg;base64,...` or `data:image/png;base64,...` for real Vision LLMs. */
  dataUrl?: string;
  /** Clean extracted text content for non-image files (code, DOCX, CSV, PDF, audio/video metadata). */
  text?: string;
}

/** Structured error surfaced by the live transport, shown in the banner. */
export interface LiveErrorInfo {
  type: string;
  message: string;
  status?: number;
}

/** One-click entry in the scenario catalog. */
export interface ScenarioMeta {
  id: string;
  title: string;
  shortLabel: string;
  prompt: string;
  tag: string;
}

/** Measured cost of one streamed program, shown in the inspector. */
export interface StreamMetrics {
  engine: EngineSource;
  ttfcMs: number | null;
  totalMs: number | null;
  linesReceived: number;
  openuiChars: number;
  estimatedJsonChars: number;
  tokenSavingsPct: number;
  errorCount: number;
}

/** One living workspace tab rendered on the canvas. */
export interface WorkspaceTab {
  id: string;
  scenarioId: string;
  title: string;
  prompt: string;
  code: string;
  isStreaming: boolean;
  metrics: StreamMetrics;
  patchCount: number;
}
