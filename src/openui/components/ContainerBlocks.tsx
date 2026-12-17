import { isElementNode } from "@openuidev/lang-core";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../patchHighlight";
import { ActionStrip } from "./blocks/ActionBlocks";
import { MetricStrip } from "./blocks/MetricBlocks";
import { ProjectionChart } from "./blocks/ProjectionChart";
import { SparkBar } from "./blocks/SparkBar";
import { SurfaceHeader } from "./blocks/SurfaceHeader";
import { hasSurfaceTool, visibleSurfaceChildren, type RedundantHeaderProof } from "./blocks/surfaceHeaderPolicy";
import { useFormaHost } from "../hostContext";
import { BudgetSplit } from "./interactive/BudgetSplit";
import { ChoiceBar } from "./interactive/ChoiceBar";
import { ChecklistBoard } from "./interactive/ChecklistBlocks";
import { ComparisonBoard } from "./interactive/ComparisonBoard";
import { DataTable } from "./interactive/DataTable";
import { SelectControl } from "./interactive/SelectControl";
import { SliderControl } from "./interactive/SliderControl";
import { TimelineBoard } from "./interactive/TimelineBoard";
import { ToggleSwitch } from "./interactive/ToggleSwitch";
import { WeightedMatrix } from "./interactive/WeightedMatrix";
import { DayMeasure } from "./instruments/DayMeasure";
import {
  AssignmentBoard, DayPlanner, EnvelopeBoard, EvidenceGrid, MarkupBoard, MediaBoard,
  MonthlyLedger, NotebookBoard, PlaceBoard, ProjectPlan, QuoteDecision, ReviewDeck, SpatialBoard, StoryBoard,
} from "@/openui/lazyBoards";
import { ALL_OUTIL_REFS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_REFS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_REFS } from "@/openui/lazyWorkspaceOutils";
import { ALL_MONID_REFS } from "@/openui/lazyMonidOutils";
import { InstrumentPin } from "@/components/studio/InstrumentPin";
import { useLayoutContinuity } from "@/hooks/useLayoutContinuity";

/** Blocks that can sit inside a Surface, a SectionGrid or a ControlPanel. */
const contentBlocks = [
  MetricStrip.ref,
  ProjectionChart.ref,
  SparkBar.ref,
  SliderControl.ref,
  ChoiceBar.ref,
  SelectControl.ref,
  ComparisonBoard.ref,
  ChecklistBoard.ref,
  ActionStrip.ref,
  WeightedMatrix.ref,
  BudgetSplit.ref,
  TimelineBoard.ref,
  ToggleSwitch.ref,
  DataTable.ref,
  DayMeasure.ref,
  EnvelopeBoard.ref,
  ReviewDeck.ref,
  MarkupBoard.ref,
  MediaBoard.ref,
  NotebookBoard.ref,
  ...ALL_OUTIL_REFS,
  ...ALL_GIT_OUTIL_REFS,
  ...ALL_WORKSPACE_REFS,
  ...ALL_MONID_REFS,
] as const;

const contentUnion = z.union(contentBlocks);

const INTERACTIVE_CONTROL_TYPES = new Set([
  "SliderControl",
  "ChoiceBar",
  "SelectControl",
  "ToggleSwitch",
  "DayMeasure",
]);

function hasInteractiveControl(items: readonly unknown[]): boolean {
  return items.some((item) => isElementNode(item) && INTERACTIVE_CONTROL_TYPES.has(item.typeName));
}

function isInteractiveColumn(node: unknown): boolean {
  if (!isElementNode(node)) return false;
  if (INTERACTIVE_CONTROL_TYPES.has(node.typeName)) return true;
  if (node.typeName !== "ControlPanel") return false;
  const items = Array.isArray(node.props.items) ? node.props.items : [];
  return hasInteractiveControl(items);
}

function isControlColumnCandidate(node: unknown, streaming: boolean): boolean {
  if (isInteractiveColumn(node)) return true;
  if (!streaming || !isElementNode(node) || node.typeName !== "ControlPanel") return false;
  const items = Array.isArray(node.props.items) ? node.props.items : [];
  return items.length === 0;
}

export const ControlPanel = defineComponent({
  name: "ControlPanel",
  description:
    "A group of related controls or visuals. Interactive ControlPanels render inside a crisp studio surface container. Title is optional and discreet (omit or empty for no heading). Use to organize two or more controls beside a chart or board in SectionGrid(\"2\", ...).",
  props: z.object({ title: z.string().optional().default(""), items: z.array(contentUnion) }),
  component: ({ props, renderNode, bindSource }) => {
    const panelRef = useRef<HTMLElement>(null);
    useLayoutContinuity(panelRef);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const title = (props.title ?? "").trim();
    const items = props.items ?? [];
    const isMeasure = Boolean(items.length && items.every((item) => isElementNode(item) && item.typeName === "SliderControl"));
    const isInteractive = hasInteractiveControl(items);
    const surfaceClass = isInteractive
      ? "rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 [@media(max-height:780px)]:p-3 [@media(max-height:740px)]:p-2.5 shadow-[var(--shadow-card)]"
      : "";
    return (
      <section
        ref={panelRef}
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={title || undefined}
        data-measure-panel={isMeasure ? "" : undefined}
        className={`forma-reveal flex min-w-0 flex-col gap-2.5 [@media(max-height:780px)]:gap-2 [@media(max-height:740px)]:gap-1.5 ${surfaceClass} ${patchClass(isPatched, pulseKey)}`}
      >
        {title ? <h3 className="px-0.5 pb-0.5 text-[12px] font-semibold leading-4 text-[var(--fg-muted)]">{title}</h3> : null}
        {renderNode(items)}
      </section>
    );
  },
});

const gridChildUnion = z.union([...contentBlocks, ControlPanel.ref]);

export const SectionGrid = defineComponent({
  name: "SectionGrid",
  description:
    'A responsive 2- or 3-column cockpit grid of visuals and ControlPanels. Use SectionGrid("2", [visuals, controls]) to place charts or boards beside interactive ControlPanels above the fold. Pass columns ("2" or "3") first, then the list of children.',
  props: z.object({
    columns: z.enum(["2", "3"]),
    children: z.array(gridChildUnion),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const gridRef = useRef<HTMLDivElement>(null);
    const streaming = useIsStreaming();
    useLayoutContinuity(gridRef);
    const children = props.children ?? [];
    let colClass = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
    if (props.columns === "2") {
      if (children.length === 2) {
        const leftInteractive = isInteractiveColumn(children[0]);
        const rightInteractive = isControlColumnCandidate(children[1], streaming);
        if (!leftInteractive && rightInteractive) {
          colClass = "grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,0.85fr)] lg:items-start";
        } else if (leftInteractive && !rightInteractive) {
          colClass = "grid-cols-1 lg:grid-cols-[minmax(290px,0.85fr)_minmax(0,1.35fr)] lg:items-start";
        } else {
          colClass = "grid-cols-1 lg:grid-cols-2 lg:items-start";
        }
      } else if (streaming && children.length === 1 && !isInteractiveColumn(children[0])) {
        colClass = "grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,0.85fr)] lg:items-start";
      } else {
        colClass = "grid-cols-1 lg:grid-cols-2 lg:items-start";
      }
    }
    return (
      <div
        ref={gridRef}
        {...(bindSource ? bindSource() : {})}
        className={`forma-reveal grid gap-4 [@media(max-height:780px)]:gap-3 [@media(max-height:740px)]:gap-2.5 ${colClass}`}
      >
        {renderNode(children)}
      </div>
    );
  },
});

export const Disclosure = defineComponent({
  name: "Disclosure",
  description: "Optional details or assumptions. Never hide the main result or controls required for the first useful action.",
  props: z.object({ label: z.string(), items: z.array(contentUnion) }),
  component: ({ props, renderNode, bindSource }) => (
    <details {...(bindSource?.() ?? {})} className="min-w-0 rounded-xl bg-[var(--surface-alt)] px-3 py-2">
      <summary className="forma-focus-glow min-h-8 content-center rounded-lg text-sm font-medium">{props.label}</summary>
      <div className="mt-2 flex min-w-0 flex-col gap-3 pb-2">{renderNode(props.items)}</div>
    </details>
  ),
});

const surfaceUnion = z.union([
  SurfaceHeader.ref,
  ...contentBlocks,
  SectionGrid.ref,
  ControlPanel.ref,
  ProjectPlan.ref,
  QuoteDecision.ref,
  EvidenceGrid.ref,
  MonthlyLedger.ref,
  DayPlanner.ref,
  StoryBoard.ref,
  AssignmentBoard.ref,
  PlaceBoard.ref,
  SpatialBoard.ref,
  Disclosure.ref,
]);

/** Stable identities across progressive headers/removals: no replay of mounted entrances. */
function blockKeys(nodes: readonly unknown[]): string[] {
  const seen = new Map<string, number>();
  return nodes.map((node, index) => {
    const base = isElementNode(node)
      ? node.statementId ?? node.componentId ?? `${node.typeName}:${String(node.props.title ?? "")}`
      : `block:${index}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}#${count}`;
  });
}

// Named, actionable objects only. Never pin a title, decorative line or generic description.
const pinnable = new Set([
  "SpatialBoard", "AssignmentBoard", "DayMeasure", "EnvelopeBoard", "MarkupBoard", "MediaBoard", "PlaceBoard", "ReviewDeck",
  "ComparisonBoard", "WeightedMatrix", "BudgetSplit", "DataTable", "TimelineBoard", "ChecklistBoard",
  "ProjectPlan", "QuoteDecision", "EvidenceGrid", "MonthlyLedger", "DayPlanner", "StoryBoard",
]);

function pinFor(node: unknown) {
  if (!isElementNode(node) || !node.statementId || !pinnable.has(node.typeName)) return null;
  const title = typeof node.props.title === "string" ? node.props.title : undefined;
  return <InstrumentPin id={node.statementId} label={title} />;
}


const TRANCHE_BY_TYPE: Record<string, string> = {
  ReviewDeck: "review",
  DataTable: "table",
  ChecklistBoard: "list",
  TimelineBoard: "timeline",
  AssignmentBoard: "assignment",
  WeightedMatrix: "matrix",
  BudgetSplit: "budget",
  DayPlanner: "day",
  MonthlyLedger: "ledger",
  PlaceBoard: "places",
  SpatialBoard: "spatial",
  ComparisonBoard: "comparison",
  EnvelopeBoard: "instrument",
  MarkupBoard: "instrument",
  EvidenceGrid: "evidence",
  StoryBoard: "story",
  ProjectPlan: "project",
};

export const Surface = defineComponent({
  name: "Surface",
  description:
    "Root of every Forma surface. Put the object or action the user needs first. Most surfaces use one SurfaceHeader, and self-contained boards have their own heading. Do not nest surfaces.",
  props: z.object({ children: z.array(surfaceUnion) }),
  component: ({ props, renderNode, bindSource }) => {
    const host=useFormaHost();
    const surfaceRef = useRef<HTMLElement>(null);
    useLayoutContinuity(surfaceRef, host?.workspaceId);
    const layout=useRef<"keep" | RedundantHeaderProof | undefined>(undefined);
    const children=props.children??[];
    const previous=layout.current;
    const proof=previous && previous!=="keep" ? previous : host?.headerProof;
    const visible=visibleSurfaceChildren(children,proof,previous==="keep");
    const keys=blockKeys(visible);

    useLayoutEffect(()=>{
      // Once an instrument has painted, neither a late proof nor an incomplete
      // later declaration may insert or pull a title out from under the pointer.
      if (!layout.current && hasSurfaceTool(children)) layout.current=visible!==children && proof ? proof : "keep";
    },[children,visible,proof]);

    return <article
      ref={surfaceRef}
      {...(bindSource ? bindSource() : {})}
      className="forma-surface flex min-w-0 flex-col gap-4 sm:gap-5 [@media(max-height:780px)]:gap-3 [@media(max-height:740px)]:gap-2"
    >
      {visible.map((node, i) => {
        const type=isElementNode(node) ? node.typeName : undefined;
        const tranche=type ? TRANCHE_BY_TYPE[type] : undefined;
        return <div className="forma-tool-block" data-tool-tranche={tranche} style={{ "--slot-index": Math.min(i, 5) } as CSSProperties} key={keys[i]}>
          {pinFor(node)}{renderNode(node)}
        </div>;
      })}
    </article>;
  },
});
