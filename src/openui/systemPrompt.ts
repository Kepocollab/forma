import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { formaLibrary } from "./library";
import { formaPromptOptions } from "./promptConfig";

/**
 * Host-composed instruments: the app builds these from verified local inputs
 * (statements, quotes, storyboards, days, envelopes, decks, markup, generic
 * disclosures), so the model is told never to author them itself.
 */
const HOST_COMPOSED = [
  "MonthlyLedger",
  "QuoteDecision",
  "StoryBoard",
  "StoryShot",
  "DayPlanner",
  "DayMeasure",
  "EnvelopeBoard",
  "ReviewDeck",
  "MarkupBoard",
  "Disclosure",
] as const;

/** Quote/ledger verbs only those host instruments call. */
const HOST_FUNCTIONS = [
  "FormatCents",
  "SumCents",
  "QuoteWinner",
  "QuoteBestTotal",
  "QuoteGap",
  "SumMinutes",
  "RemainingMinutes",
  "FormatMinutes",
] as const;

const HOST_COMPONENTS = new Set<string>(HOST_COMPOSED);
const HOST_CALLS = new Set<string>(HOST_FUNCTIONS);
const refName = (node: unknown): string | null => {
  const ref = (node as { $ref?: unknown } | null)?.$ref;
  return typeof ref === "string" && ref.startsWith("#/$defs/") ? ref.slice(8) : null;
};
/** Remove host-composed names from the `A | B` unions printed in kept signatures. */
const stripUnion = (signature: string): string => HOST_COMPOSED.reduce(
  (text, name) => text
    .replace(new RegExp(`\\b${name}\\s*\\|\\s*`, "g"), "")
    .replace(new RegExp(`\\s*\\|\\s*\\b${name}\\b`, "g"), ""),
  signature,
);

/** Copy a spec without host-composed components, their schema refs and their verbs. */
export function buildSlimLibrarySpec(spec: LibrarySpec): LibrarySpec {
  const prune = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(prune).filter((item) => item !== null);
    if (!node || typeof node !== "object") return node;
    const name = refName(node);
    if (name && HOST_COMPONENTS.has(name)) return null;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "properties" && value && typeof value === "object") {
        const props: Record<string, unknown> = {};
        for (const [prop, child] of Object.entries(value as Record<string, unknown>)) {
          const kept = prune(child);
          if (kept !== null) props[prop] = kept;
        }
        out[key] = props;
      } else if (key === "required" && Array.isArray(value)) {
        out[key] = value.filter((entry) => typeof entry !== "string" || !HOST_COMPONENTS.has(entry));
      } else {
        const kept = prune(value);
        if (kept !== null) out[key] = kept;
      }
    }
    return out;
  };
  const slimSchema = spec.schema
    ? (prune({
        ...spec.schema,
        $defs: Object.fromEntries(Object.entries(spec.schema.$defs ?? {})
          .filter(([name]) => !HOST_COMPONENTS.has(name))
          .map(([name, def]) => [name, prune(def)])),
      }) as LibrarySpec["schema"])
    : undefined;
  const schema = slimSchema?.functions
    ? { ...slimSchema, functions: Object.fromEntries(Object.entries(slimSchema.functions).filter(([name]) => !HOST_CALLS.has(name))) }
    : slimSchema;
  return {
    ...spec,
    components: Object.fromEntries(Object.entries(spec.components)
      .filter(([name]) => !HOST_COMPONENTS.has(name))
      .map(([name, component]) => [name, { ...component, signature: stripUnion(component.signature) }])),
    // Group notes are restated razor-sharp in `additionalRules`; keep the group names only.
    componentGroups: spec.componentGroups
      ?.map((group) => ({ ...group, components: group.components.filter((name) => !HOST_COMPONENTS.has(name)), notes: [] }))
      .filter((group) => group.components.length > 0),
    functions: spec.functions
      ? Object.fromEntries(Object.entries(spec.functions).filter(([name]) => !HOST_CALLS.has(name)))
      : undefined,
    schema,
  };
}

/** Shared slim spec: the sync script and both builders always render the same bytes. */
export const formaSlimSpec = buildSlimLibrarySpec(formaLibrary.toSpec() as LibrarySpec);

/** Prompt handed to the OpenUI Gateway: Cloud's managed config plus the slim library. */
export function buildCloudSystemPrompt(): string {
  return generateSystemPrompt({ cloud: true, library: formaSlimSpec, promptOptions: formaPromptOptions });
}

/** Prompt handed to any OpenAI-compatible model via the server proxy. */
export function buildDirectSystemPrompt(): string {
  return generateSystemPrompt({ library: formaSlimSpec, promptOptions: formaPromptOptions });
}
