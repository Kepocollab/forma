import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { formaLibrary } from "./library";
import { formaPromptOptions } from "./promptConfig";

const KEPT_COMPONENTS = new Set<string>([
  "Surface", "SurfaceHeader", "MetricStrip", "MetricTile", "BudgetSplit", "BudgetSlice",
  "WeightedMatrix", "MatrixCriterion", "MatrixCandidate",
  "ToggleSwitch", "SliderControl", "ChoiceBar",
  "ChecklistBoard", "CheckItem", "DataTable", "TableRow", "TimelineBoard", "TimelineItem",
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
]);

const COMPACT_SIGNATURES: Readonly<Record<string, string>> = {
  Surface: "Surface(children: Block[])",
};

const refName = (node: unknown): string | null => {
  const ref = (node as { $ref?: unknown } | null)?.$ref;
  return typeof ref === "string" && ref.startsWith("#/$defs/") ? ref.slice(8) : null;
};

function compactDescription(desc: string | undefined): string | undefined {
  if (!desc) return desc;
  return desc.replace(/\s+/g, " ").trim();
}

/** Copy a spec keeping Surface, SurfaceHeader, WeightedMatrix, NotebookBoard, LogStream, all 36 tools, 3 status cards, group notes, full descriptions, and custom actions. */
export function buildSlimLibrarySpec(spec: LibrarySpec): LibrarySpec {
  const isDropped = (name: string): boolean => Object.hasOwn(spec.components, name) && !KEPT_COMPONENTS.has(name);
  const prune = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map((item) => prune(item)).filter((item) => item !== null);
    if (!node || typeof node !== "object") return node;
    const name = refName(node);
    if (name && isDropped(name)) return null;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "description" && typeof value === "string") {
        out[key] = compactDescription(value);
      } else if (key === "properties" && value && typeof value === "object") {
        const props: Record<string, unknown> = {};
        for (const [prop, child] of Object.entries(value as Record<string, unknown>)) {
          const kept = prune(child);
          if (kept !== null) props[prop] = kept;
        }
        out[key] = props;
      } else if (key === "required" && Array.isArray(value)) {
        out[key] = value.filter((entry) => typeof entry !== "string" || !isDropped(entry));
      } else {
        const kept = prune(value);
        if (kept !== null) out[key] = kept;
      }
    }
    return out;
  };
  const schema = spec.schema
    ? (prune({
        ...spec.schema,
        $defs: Object.fromEntries(Object.entries(spec.schema.$defs ?? {})
          .filter(([name]) => !isDropped(name))
          .map(([name, def]) => [name, prune(def)])),
      }) as LibrarySpec["schema"])
    : undefined;
  return {
    ...spec,
    components: Object.fromEntries(Object.entries(spec.components)
      .filter(([name]) => !isDropped(name))
      .map(([name, component]) => [name, {
        signature: COMPACT_SIGNATURES[name] ?? component.signature,
        description: compactDescription(component.description),
      }])),
    componentGroups: spec.componentGroups
      ?.map((group) => ({ ...group, components: group.components.filter((name) => !isDropped(name)) }))
      .filter((group) => group.components.length > 0),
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
