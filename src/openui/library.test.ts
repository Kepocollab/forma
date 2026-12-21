import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary, formaPromptOptions } from "./library";
import { notebookLibrary } from "./notebookLibrary";
import { buildDesktopCompareFallback } from "./toolStrictPrompts";

const schema = formaLibrary.toJSONSchema();

describe("formaLibrary & notebookLibrary", () => {
  it("registers Surface, SurfaceHeader, WeightedMatrix, Primitives, NotebookBoard, LogStream, all 38 tools, and 3 status cards", () => {
    const expected = [
      "Surface", "SurfaceHeader", "MetricStrip", "MetricTile", "BudgetSplit", "BudgetSlice",
      "WeightedMatrix", "MatrixCriterion", "MatrixCandidate",
      "ToggleSwitch", "SliderControl", "ChoiceBar",
      "ChecklistBoard", "CheckItem", "DataTable", "TableRow", "TimelineBoard", "TimelineItem",
      "TranslateCard", "GlossCard", "InkScene", "InkPath", "InkCallout",
      "ScatterPlot", "ScatterPoint", "StepFlow", "FlowNode",
      "AnnotatedExcerpt", "TextSpan", "AxisCompare", "AxisRow", "LiveFormula", "FormulaVar",
      "NotebookBoard", "LogStream",
      "KitchenTimer", "MorningRoutine", "LeaveWhen", "SleepCycles", "CountdownBlock",
      "WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale",
      "ShoppingList", "WeeklyMenu", "RecipeCard", "ChoreWheel", "LoanTags",
      "PillBox", "WaterGlass", "HabitGrid", "PlantWatering", "FridgeMagnets",
      "GitCommitBox", "GitTimeMachine", "GitBranchSwitch", "GitSyncBridge", "GitConflictArbiter",
      "GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf",
      "GmailStack", "DriveTray", "CalendarPlanner",
      "MonidTrendPulse", "MonidReviewGauge", "MonidSignalSheet",
      "SystemMonitor", "DiskMap",
      "OutilClarify", "OutilPluginPrompt", "OutilFallback",
    ];
    for (const name of expected) {
      expect(formaLibrary.components[name], `formaLibrary missing ${name}`).toBeDefined();
    }
    expect(Object.keys(formaLibrary.components)).toHaveLength(expected.length);
  });

  it("includes Monid, System, Workspace, Git, GitHub, daily tools, NotebookBoard, and LogStream in notebookLibrary", () => {
    for (const name of ["Surface", "NotebookBoard", "LogStream", "KitchenTimer", "GitCommitBox", "GitHubPrGate", "GmailStack", "MonidTrendPulse", "MonidReviewGauge", "MonidSignalSheet", "SystemMonitor", "DiskMap"]) {
      expect(notebookLibrary.components[name], `notebookLibrary missing ${name}`).toBeDefined();
    }
  });

  it("registers custom @CopySummary and @PatchSurface actions in both libraries", () => {
    for (const lib of [formaLibrary, notebookLibrary]) {
      expect(lib.actions?.CopySummary?.name).toBe("CopySummary");
      expect(lib.actions?.PatchSurface?.name).toBe("PatchSurface");
      const jsonSchema = lib.toJSONSchema();
      expect(jsonSchema.actions?.CopySummary).toBeDefined();
      expect(jsonSchema.actions?.PatchSurface).toBeDefined();
    }
  });

  it("parses prompt examples and buildDesktopCompareFallback with zero parser errors", () => {
    const parser = createParser(schema, formaLibrary.root);
    const compare = buildDesktopCompareFallback("MacBook Air vs ThinkPad", "fr");
    expect(compare).toBeTruthy();
    for (const program of [...(formaPromptOptions.examples ?? []), compare!]) {
      const result = parser.parse(program);
      expect(result.meta.errors).toEqual([]);
      expect(result.meta.unresolved).toEqual([]);
      expect(result.meta.orphaned).toEqual([]);
    }
  });
});
