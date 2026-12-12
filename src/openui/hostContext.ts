import { createContext, useContext } from "react";
import type { ImpactProposal, ProvenanceEntry } from "@/context/types";

/** Run state of the workspace that hosts the rendered surface (never another workspace's). */
export interface HostRun {
  status: "running" | "done" | "error" | "stopped";
  done?: number;
  total?: number;
}

export interface HostImpactBridge {
  proposal: ImpactProposal | null;
  briefQuote?: string;
  briefSourceId?: string;
  targetDate?: string;
  sourcesCount: number;
  previewImpact: () => void;
  toggleParallel: (enabled: boolean) => void;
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
