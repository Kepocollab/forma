import type { ApprovedDestination, EngineSource, LiveAttachmentPart, ReviewedRoute } from "./types";

export interface LiveStreamOptions {
  prompt: string;
  currentCode?: string;
  attachments?: readonly LiveAttachmentPart[];
  model?: string;
  signal: AbortSignal;
  systemAddendum?: string;
  reviewedSelection?: boolean;
  approvedVariant?: ApprovedDestination;
  approvedCreation?: ReviewedRoute;
  onChunk: LiveChunkHandler;
  onRepair?: () => void; onMeta?: (meta: { scenarioId: string; title: string; engine: EngineSource }) => void;
}

export interface LivePatchOptions {
  patchId: string; label?: string; instruction?: string; prompt?: string;
  currentCode: string; liveState?: Record<string, unknown>; model?: string;
  attachments?: readonly LiveAttachmentPart[];
  systemAddendum?: string;
  signal: AbortSignal; onChunk?: (patchCode: string) => void; onRepair?: () => void;
}

export interface StreamedLivePatch {
  patchCode: string;
  mergedCode: string;
}

type LiveChunkHandler = (fullCode: string, lines: number, engine: EngineSource, ttfcMs: number | null) => void;
