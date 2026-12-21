import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { isElementNode } from "@openuidev/lang-core";
import type { CSSProperties } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { MetricStrip } from "./blocks/MetricBlocks";
import { SurfaceHeader } from "./blocks/SurfaceHeader";
import { BudgetSplit } from "./interactive/BudgetSplit";
import { WeightedMatrix } from "./interactive/WeightedMatrix";
import { ToggleSwitch } from "./interactive/ToggleSwitch";
import { SliderControl } from "./interactive/SliderControl";
import { ChoiceBar } from "./interactive/ChoiceBar";
import { ChecklistBoard } from "./interactive/ChecklistBoard";
import { DataTable } from "./interactive/DataTable";
import { TimelineBoard } from "./interactive/TimelineBoard";
import { ALL_CANVAS_REFS } from "./canvas";
import { NotebookBoard } from "@/openui/lazyBoards";
import { LogStream } from "@/openui/lazyLogs";
import { ALL_OUTIL_REFS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_REFS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_REFS } from "@/openui/lazyWorkspaceOutils";
import { ALL_MONID_REFS } from "@/openui/lazyMonidOutils";
import { ALL_SYSTEM_REFS } from "@/openui/lazySystemOutils";

/** Blocks that can sit inside a Surface. */
const contentBlocks = [
  MetricStrip.ref,
  BudgetSplit.ref,
  WeightedMatrix.ref,
  ToggleSwitch.ref,
  SliderControl.ref,
  ChoiceBar.ref,
  ChecklistBoard.ref,
  DataTable.ref,
  TimelineBoard.ref,
  ...ALL_CANVAS_REFS,
  NotebookBoard.ref,
  LogStream.ref,
  ...ALL_OUTIL_REFS,
  ...ALL_GIT_OUTIL_REFS,
  ...ALL_WORKSPACE_REFS,
  ...ALL_MONID_REFS,
  ...ALL_SYSTEM_REFS,
] as const;

const AUTO_MOTION_BLOCKS = new Set([
  "SurfaceHeader", "MetricStrip", "BudgetSplit", "WeightedMatrix",
  "ToggleSwitch", "SliderControl", "ChoiceBar", "ChecklistBoard", "DataTable", "TimelineBoard",
  "TranslateCard", "GlossCard", "InkScene", "ScatterPlot", "StepFlow", "AnnotatedExcerpt", "AxisCompare", "LiveFormula",
  "LogStream", "OutilClarify", "OutilPluginPrompt", "OutilFallback",
]);

const surfaceUnion = z.union([SurfaceHeader.ref, ...contentBlocks]);

/** Stable identities across progressive updates so mounted entrances never replay. */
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

export const Surface = defineComponent({
  name: "Surface",
  description:
    "Root of every Forma surface. Put the object or action the user needs first. Do not nest surfaces.",
  props: z.object({ children: z.array(surfaceUnion) }),
  component: ({ props, renderNode, bindSource }) => {
    const children = props.children ?? [];
    const keys = blockKeys(children);
    return (
      <article
        {...(bindSource ? bindSource() : {})}
        className="forma-surface flex min-w-0 flex-col gap-4 sm:gap-5 [@media(max-height:780px)]:gap-3 [@media(max-height:740px)]:gap-2"
      >
        {children.map((node, i) => {
          const type = isElementNode(node) ? node.typeName : undefined;
          const tranche = type === "WeightedMatrix" ? "matrix" : undefined;
          const autoMotion = type && AUTO_MOTION_BLOCKS.has(type) ? "true" : undefined;
          return (
            <div
              className="forma-tool-block"
              data-tool-tranche={tranche}
              data-auto-motion={autoMotion}
              style={{ "--slot-index": Math.min(i, 5) } as CSSProperties}
              key={keys[i]}
            >
              {renderNode(node)}
            </div>
          );
        })}
      </article>
    );
  },
});
