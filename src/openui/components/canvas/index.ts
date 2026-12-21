/**
 * Barrel exports for the 8 hyper-composable TRAIT Canvas OpenUI primitives (15 symbols total).
 */
import { TranslateCard } from "./TranslateCard";
import { GlossCard } from "./GlossCard";
import { InkCallout, InkPath, InkScene } from "./InkScene";
import { ScatterPlot, ScatterPoint } from "./ScatterPlot";
import { FlowNode, StepFlow } from "./StepFlow";
import { AnnotatedExcerpt, TextSpan } from "./AnnotatedExcerpt";
import { AxisCompare, AxisRow } from "./AxisCompare";
import { FormulaVar, LiveFormula } from "./LiveFormula";

export {
  TranslateCard,
  GlossCard,
  InkScene,
  InkPath,
  InkCallout,
  ScatterPlot,
  ScatterPoint,
  StepFlow,
  FlowNode,
  AnnotatedExcerpt,
  TextSpan,
  AxisCompare,
  AxisRow,
  LiveFormula,
  FormulaVar,
};

/** All 15 TRAIT Canvas OpenUI component definitions registered in `formaLibrary`. */
export const ALL_CANVAS_COMPONENTS = [
  TranslateCard,
  GlossCard,
  InkScene,
  InkPath,
  InkCallout,
  ScatterPlot,
  ScatterPoint,
  StepFlow,
  FlowNode,
  AnnotatedExcerpt,
  TextSpan,
  AxisCompare,
  AxisRow,
  LiveFormula,
  FormulaVar,
] as const;

/** Top-level TRAIT Canvas block refs allowed directly inside `Surface([...])`. */
export const ALL_CANVAS_REFS = [
  TranslateCard.ref,
  GlossCard.ref,
  InkScene.ref,
  ScatterPlot.ref,
  StepFlow.ref,
  AnnotatedExcerpt.ref,
  AxisCompare.ref,
  LiveFormula.ref,
] as const;

/** Component names for the `"Canvas"` group in `formaLibrary`. */
export const CANVAS_COMPONENT_NAMES = [
  "TranslateCard",
  "GlossCard",
  "InkScene",
  "InkPath",
  "InkCallout",
  "ScatterPlot",
  "ScatterPoint",
  "StepFlow",
  "FlowNode",
  "AnnotatedExcerpt",
  "TextSpan",
  "AxisCompare",
  "AxisRow",
  "LiveFormula",
  "FormulaVar",
] as const;
