import { createContext, useContext } from "react";
import type { MatrixBadgeSource, ResolveBoardAddress } from "./boardFieldTypes";
import type { ImpactProposal, ProvenanceEntry } from "@/context/types";
import type { CurrencyCode } from "./components/outils/cadre/outilKit";

/** Run state of the workspace that hosts the rendered surface (never another workspace's). */
export interface HostRun {
  status: "running" | "done" | "error" | "stopped";
  done?: number;
  total?: number;
}

export interface HostImpactBridge {
  onAddLedger?: () => void;
  ledgerLabel?: (sourceId: string, row: number) => string | undefined;
  correctQuote?: (values: Record<string, number>, name?: string) => boolean;
  onAddUpdate?: () => void;
  proposal: ImpactProposal | null;
  briefQuote?: string;
  briefSourceId?: string;
  targetDate?: string;
  sourcesCount: number;
  previewImpact: () => void;
  toggleParallel: (enabled: boolean) => void;
  setParallelOverlap?: (overlapDays: number) => void;
  applyImpact: () => void;
  revertImpact: () => void;
  keepAsPlanB: () => void;
  undoAppliedImpact: () => void;
  recalculateImpact: () => void;
  resolveAmbiguity: (patch: { taskId?: string; daysDelta?: number; endDateIso?: string }) => void;
  canUndoApplied: boolean;
  lastAppliedProposal: ImpactProposal | null;
  openSource: (sourceId?: string, excerptId?: string) => void;
  inspectProvenance: (refId: string, anchorEl?: HTMLElement | null) => void;
  provenanceByRef: Record<string, ProvenanceEntry>;
}

export interface FormaHost {
  workspaceId: string;
  lang?: "fr" | "en";
  currency?: CurrencyCode;
  prompt?: string;
  /** Exact program displayed by this renderer; not another space or comparison pane. */
  boardAddress?: ResolveBoardAddress;
  matrixBadge?: MatrixBadgeSource;
  run: HostRun | null;
  /** Shots (or steps) declared vs. actually present in the program, known even after a reload. */
  progress: { done: number; total: number } | null;
  stop: () => void;
  regenerate: () => void;
  readOnly: boolean;
  context?: HostImpactBridge;
}

export const FormaHostContext = createContext<FormaHost | null>(null);

export function useFormaHost(): FormaHost | null {
  return useContext(FormaHostContext);
}
