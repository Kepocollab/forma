import { createContext, useContext } from "react";
import type { NumericPickup } from "./components/interactive/numericReceipt";
import type { RedundantHeaderProof } from "./components/blocks/surfaceHeaderPolicy";
import type { MatrixBadgeSource, ResolveBoardAddress } from "@/engine/boardFields";
import type { TableEditIntent } from "./components/interactive/tableLiteralEdits";
import type { ImpactProposal, ProvenanceEntry } from "@/context/types";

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

export interface NumberTransfer {
  key:string;
  display:string;
  project:(source:string)=>NumericPickup;
  compare?:(draft:string)=>{ mine:number; incoming:number; apply:()=>boolean }|undefined;
  preview?:(source:string)=>readonly {id:string; label:string; before:string; after:string}[];
  commit:(value:number)=>boolean;
}

export interface FormaHost {
  numericEdit?:(statementId:string,field:string,before:number,unit:string)=>NumberTransfer|undefined;
  inlineQuoteImpact?: boolean;
  reviewEdit?: (statementId:string|undefined)=>((before:string,next:string)=>boolean)|undefined;
  assignmentEdit?: FormaHost["reviewEdit"];
  assignmentCompare?:(tool:string,person:string,key:string,before:string,draft:string)=>
    {incoming:string;mine:string;move?:string;apply:()=>boolean}|undefined;
  tableEdit?: { code: string; commit: (intent: TableEditIntent) => boolean };
  manualProject?: {
    title: string;
    commit: (next: { code: string; title: string; initialState: Record<string, unknown> }) => boolean;
  };
  workspaceId: string;
  lang?: "fr" | "en";
  /** Exact program displayed by this renderer; not another space or comparison pane. */
  boardAddress?: ResolveBoardAddress;
  matrixBadge?: MatrixBadgeSource;
  headerProof?: RedundantHeaderProof;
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
