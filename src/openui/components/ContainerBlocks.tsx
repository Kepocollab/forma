import { isElementNode } from "@openuidev/lang-core";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { defineComponent } from "@openuidev/react-lang";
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
import { ProjectPlan } from "./plan/ProjectPlan";
import { StoryBoard } from "./story/StoryBoard";
import { QuoteDecision } from "./quotes/QuoteDecision";
import { EvidenceGrid } from "./evidence/EvidenceGrid";
import { AssignmentBoard } from "./composition/AssignmentBoard";
import { PlaceBoard } from "./geography/PlaceBoard";
import { MonthlyLedger } from "@/ledger/MonthlyLedger";
import { DayPlanner } from "@/day/DayPlanner";
import { DayMeasure } from "./instruments/DayMeasure";
import { EnvelopeBoard } from "./instruments/EnvelopeBoard";
import { ReviewDeck } from "./instruments/ReviewDeck";
import { MarkupBoard } from "./instruments/MarkupBoard";
import { SpatialBoard } from "./instruments/SpatialBoard";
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
] as const;

const contentUnion = z.union(contentBlocks);

export const ControlPanel = defineComponent({
  name: "ControlPanel",
  description:
    "A group of related content blocks with calm vertical spacing and no extra card border. Title is optional and discreet (omit or empty for no heading). Use to organise two or more controls or metrics.",
  props: z.object({ title: z.string().optional().default(""), items: z.array(contentUnion) }),
  component: ({ props, renderNode, bindSource }) => {
    const panelRef = useRef<HTMLElement>(null);
    useLayoutContinuity(panelRef);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const title = (props.title ?? "").trim();
    return (
      <section
        ref={panelRef}
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={title || undefined}
        data-measure-panel={props.items?.length && props.items.every(item=>isElementNode(item) && item.typeName==="SliderControl") ? "" : undefined}
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        {title ? <h3 className="px-0.5 text-[12px] font-semibold leading-4 text-[var(--fg-muted)]">{title}</h3> : null}
        {renderNode(props.items ?? [])}
      </section>
    );
  },
});

const gridChildUnion = z.union([...contentBlocks, ControlPanel.ref]);

export const SectionGrid = defineComponent({
  name: "SectionGrid",
  description:
    'A responsive 2- or 3-column grid of content blocks or ControlPanels. Pass columns ("2" or "3") first, then the list of children.',
  props: z.object({
    columns: z.enum(["2", "3"]),
    children: z.array(gridChildUnion),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const gridRef = useRef<HTMLDivElement>(null);
    useLayoutContinuity(gridRef);
    const colClass =
      props.columns === "3"
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        : "grid-cols-1 lg:grid-cols-2 lg:items-start";
    return (
      <div
        ref={gridRef}
        {...(bindSource ? bindSource() : {})}
        className={`forma-reveal grid gap-5 sm:gap-6 ${colClass}`}
      >
        {renderNode(props.children ?? [])}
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
      <summary className="min-h-8 content-center text-sm font-medium focus-visible:outline-2">{props.label}</summary>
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

const blockKey = (node: unknown, fallback: number) => isElementNode(node) ? node.statementId ?? node.componentId ?? fallback : fallback;

// Named, actionable objects only. Never pin a title, decorative line or generic description.
const pinnable = new Set([
  "SpatialBoard", "AssignmentBoard", "DayMeasure", "EnvelopeBoard", "MarkupBoard", "PlaceBoard", "ReviewDeck",
  "ComparisonBoard", "WeightedMatrix", "BudgetSplit", "DataTable", "TimelineBoard", "ChecklistBoard",
  "ProjectPlan", "QuoteDecision", "EvidenceGrid", "MonthlyLedger", "DayPlanner", "StoryBoard",
]);

function pinFor(node: unknown) {
  if (!isElementNode(node) || !node.statementId || !pinnable.has(node.typeName)) return null;
  const title = typeof node.props.title === "string" ? node.props.title : undefined;
  return <InstrumentPin id={node.statementId} label={title} />;
}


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

    useLayoutEffect(()=>{
      // Once an instrument has painted, neither a late proof nor an incomplete
      // later declaration may insert or pull a title out from under the pointer.
      if (!layout.current && hasSurfaceTool(children)) layout.current=visible!==children && proof ? proof : "keep";
    },[children,visible,proof]);

    return <article
      ref={surfaceRef}
      {...(bindSource ? bindSource() : {})}
      className="forma-surface flex min-w-0 flex-col gap-9 sm:gap-12"
    >
      {visible.map((node, i) => {
        const type=isElementNode(node) ? node.typeName : undefined;
        const tranche=type==="ReviewDeck" ? "review" : type==="DataTable" ? "table" : type==="ChecklistBoard" ? "list" : type==="TimelineBoard" ? "timeline" : type==="AssignmentBoard" ? "assignment" : undefined;
        return <div className="forma-tool-block" data-tool-tranche={tranche} style={{ "--slot-index": Math.min(i, 5) } as CSSProperties} key={blockKey(node,i)}>
          {pinFor(node)}{renderNode(node)}
        </div>;
      })}
    </article>;
  },
});
