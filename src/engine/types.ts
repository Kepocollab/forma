/** Where the streamed OpenUI Lang came from. */
export type EngineSource = "rust-sse" | "local-fallback";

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
