import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { formaLibrary } from "./library";
import { formaPromptOptions } from "./promptConfig";

const HOST_FUNCTIONS = [
  "FormatCents", "SumCents", "QuoteWinner", "QuoteBestTotal", "QuoteGap",
  "SumMinutes", "RemainingMinutes", "FormatMinutes",
] as const;

const KEPT_COMPONENTS = new Set<string>([
  "Surface", "SurfaceHeader", "MetricStrip", "MetricTile", "ProjectionChart", "SparkBar",
  "SliderControl", "ChoiceBar", "SelectControl", "ComparisonBoard", "OptionRow",
  "WeightedMatrix", "MatrixCriterion", "MatrixCandidate", "BudgetSplit", "BudgetSlice",
  "TimelineBoard", "TimelineItem", "ChecklistBoard", "CheckItem", "ActionStrip", "ActionButton",
  "ControlPanel", "SectionGrid", "ToggleSwitch", "DataTable", "TableRow",
  "ProjectPlan", "PlanTask", "PlanIdea", "SpatialBoard", "PlaceBoard", "EvidenceGrid",
  "AssignmentBoard", "MediaBoard", "MediaItem", "NotebookBoard",
  "KitchenTimer", "MorningRoutine", "LeaveWhen", "SleepCycles", "CountdownBlock",
  "WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale",
  "ShoppingList", "WeeklyMenu", "RecipeCard", "ChoreWheel", "LoanTags",
  "PillBox", "WaterGlass", "HabitGrid", "PlantWatering", "FridgeMagnets",
  "GitCommitBox", "GitTimeMachine", "GitBranchSwitch", "GitSyncBridge", "GitConflictArbiter",
  "GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf",
  "GmailStack", "DriveTray", "CalendarPlanner",
  "MonidTrendPulse", "MonidReviewGauge", "MonidSignalSheet",
  "OutilClarify", "OutilPluginPrompt", "OutilFallback", "LogStream",
]);

const COMPACT_SIGNATURES: Readonly<Record<string, string>> = {
  Surface: "Surface(children: Block[])",
  SectionGrid: 'SectionGrid(columns: "2" | "3", children: Block[])',
  ControlPanel: "ControlPanel(title?: string, items: Block[])",
};

const HOST_CALLS = new Set<string>(HOST_FUNCTIONS);
const refName = (node: unknown): string | null => {
  const ref = (node as { $ref?: unknown } | null)?.$ref;
  return typeof ref === "string" && ref.startsWith("#/$defs/") ? ref.slice(8) : null;
};

function compactDescription(desc: string | undefined): string | undefined {
  if (!desc) return desc;
  const clean = desc.replace(/\s+/g, " ").trim();
  if (clean.length <= 78) return clean;
  const firstStop = clean.indexOf(". ");
  if (firstStop > 12 && firstStop <= 78) return clean.slice(0, firstStop + 1);
  return `${clean.slice(0, 75).trimEnd()}…`;
}

/** Copy a spec keeping core studio blocks, NotebookBoard, all 36 tools (20 daily + 5 Git + 5 GitHub + 3 Workspace + 3 Monid), and 3 status cards. */
export function buildSlimLibrarySpec(spec: LibrarySpec): LibrarySpec {
  const isDropped = (name: string): boolean => Object.hasOwn(spec.components, name) && !KEPT_COMPONENTS.has(name);
  const prune = (node: unknown, stripDesc = false): unknown => {
    if (Array.isArray(node)) return node.map((item) => prune(item, stripDesc)).filter((item) => item !== null);
    if (!node || typeof node !== "object") return node;
    const name = refName(node);
    if (name && isDropped(name)) return null;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (stripDesc && key === "description") continue;
      if (key === "properties" && value && typeof value === "object") {
        const props: Record<string, unknown> = {};
        for (const [prop, child] of Object.entries(value as Record<string, unknown>)) {
          const kept = prune(child, stripDesc);
          if (kept !== null) props[prop] = kept;
        }
        out[key] = props;
      } else if (key === "required" && Array.isArray(value)) {
        out[key] = value.filter((entry) => typeof entry !== "string" || !isDropped(entry));
      } else {
        const kept = prune(value, stripDesc);
        if (kept !== null) out[key] = kept;
      }
    }
    return out;
  };
  const slimSchema = spec.schema
    ? (prune({
        ...spec.schema,
        $defs: Object.fromEntries(Object.entries(spec.schema.$defs ?? {})
          .filter(([name]) => !isDropped(name))
          .map(([name, def]) => [name, prune(def, true)])),
      }) as LibrarySpec["schema"])
    : undefined;
  const schema = slimSchema?.functions
    ? { ...slimSchema, functions: Object.fromEntries(Object.entries(slimSchema.functions).filter(([name]) => !HOST_CALLS.has(name))) }
    : slimSchema;
  return {
    ...spec,
    components: Object.fromEntries(Object.entries(spec.components)
      .filter(([name]) => !isDropped(name))
      .map(([name, component]) => [name, {
        signature: COMPACT_SIGNATURES[name] ?? component.signature,
        description: compactDescription(component.description),
      }])),
    componentGroups: spec.componentGroups
      ?.map((group) => ({ ...group, components: group.components.filter((name) => !isDropped(name)), notes: [] }))
      .filter((group) => group.components.length > 0),
    functions: spec.functions
      ? Object.fromEntries(Object.entries(spec.functions)
          .filter(([name]) => !HOST_CALLS.has(name))
          .map(([name, fn]) => [name, { ...fn, description: compactDescription(fn.description) }]))
      : undefined,
    schema,
  };
}

export const formaSlimSpec = buildSlimLibrarySpec(formaLibrary.toSpec() as LibrarySpec);

export function buildCloudSystemPrompt(): string {
  return generateSystemPrompt({ cloud: true, library: formaSlimSpec, promptOptions: formaPromptOptions });
}

export function buildDirectSystemPrompt(): string {
  return generateSystemPrompt({ library: formaSlimSpec, promptOptions: formaPromptOptions });
}
