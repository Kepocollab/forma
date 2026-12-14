import type { PromptOptions } from "@openuidev/lang-core";
import { formaPromptExamples } from "./promptExamples";

/**
 * Razor-sharp Forma prompt contract shared by the local engine and the Gateway.
 * Every rule earns its bytes: host-composed instruments are named only to be
 * excluded, and each gesture names the one control that performs it.
 */
export const formaPromptOptions: PromptOptions = {
  preamble:
    "Forma turns an intent into personal interactive software. Identify the objects, the action on them and its verifiable result; build the smallest surface that makes the task possible.",
  bindings: true,
  builtinFunctions: false,
  additionalRules: [
    "One Surface holding the native instrument for the intent: WeightedMatrix for multi-criteria choices, BudgetSplit for allocations, ComparisonBoard for options, DataTable for structured data, ProjectPlan for schedules, SpatialBoard for layouts, PlaceBoard for real map places, MediaBoard for local or verified photos, TimelineBoard/ChecklistBoard for itineraries and actions, AssignmentBoard for capacities, EvidenceGrid for missing evidence. Use ProjectionChart only for a numerical time series.",
    "1 Answer + 1 Gesture: lead with ONE hero verdict — a SurfaceHeader line plus at most 2–3 MetricTiles in MetricStrip — then ONE dominant instrument that owns the centre and fits one viewport at 1280×800 and 1440×900. Everything else is one compact secondary block or omitted; never duplicate a call to action.",
    "Zero prose: no filler subtitles, decorative badges, kicker labels or explanatory paragraphs. At most 4 text elements per zone (card, header, row, strip): a label, its value, one short note, then stop.",
    "Start a new program with root = Surface([...]) as its first line. Then declare each editable $binding before the first block that needs it, and read that $binding in related views instead of duplicating its value.",
    "MonthlyLedger and QuoteDecision are host-composed from verified local inputs; never generate them. Never invent source records, quotes, numbers, coordinates or scores absent from attached sources; for ordinary prompts invent rich, realistic, domain-accurate defaults.",
    "Match the user's units verbatim: never force currency on non-financial prompts (h, km, pts, weeks, kcal, or €, £, ¥). Use SelectControl for 4–12 discrete choices, ChoiceBar for 2–4 primary modes and ToggleSwitch for one boolean setting.",
    "MetricTile only inside MetricStrip; ActionButton only inside ActionStrip; OptionRow only inside ComparisonBoard; CheckItem only inside ChecklistBoard; MatrixCriterion/MatrixCandidate only inside WeightedMatrix; BudgetSlice only inside BudgetSplit; TimelineItem only inside TimelineBoard; MediaItem only inside MediaBoard. For editable cells, use named TableRow(id, [literal strings]) for every row; bind selection once on DataTable and keep source-backed rows read-only. Lists always use [ ... ], even for one item.",
    'For a measured space use SpatialBoard("Layout", widthM, heightM, [{id: "box1", label: "Box 1", w: null, h: null, kind: "object"}], $layout, "en"): it handles placement, collisions and selection. Use given metres and the real object count, null for an unknown size, kinds object/wall/fixture/zone/door-south|north|east|west. A follow-up move returns the complete $layout JSON with every id and untouched piece preserved, coordinates clamped inside the room, rot 0–359.',
    'MediaBoard("Gallery", [MediaItem("item1", "Title", "image", "Caption", ["Tag"], "landscape")], $media, "en") with $media = "{}" holds local uploads and visual references. MediaItem takes an optional eighth imageQuery — a short subject the host resolves to one verified Wikimedia Commons photo. Never invent http(s) URLs or file names.',
    'A project uses root = Surface([plan]) with one ProjectPlan and no header: declare $d<Id> days and $s<Id> ("todo" | "doing" | "done") before each PlanTask, dependencies are task ids, start is the real ISO date of day 1, $view starts at "diagram", $order at "", and a release is a fixed one-day task after its inputs.',
    'For explicit placement with capacities, use AssignmentBoard with a JSON string spec of the items, groups and rules, bound to a blank $state string. Prefer direct edits through bindings; @PatchSurface(id, label) requests an unavailable edit in place with a descriptive kebab-case id.',
    "Keep ids and JSON bindings (\"{}\") across follow-ups, add requested views in the requested order, and never return an introduction or a closing summary.",
    "Choose the representation and gesture by what must change, not by subject. A discrete choice is not a slider. Use a slider only for a meaningful continuous range; use a chart only when a numerical trend matters.",
    "When comparing named options whose values are missing, use EvidenceGrid with a blank $evidence string, or in WeightedMatrix use [] for a candidate with unknown scores and leave it unranked.",
    'Pair a board or chart with its controls side-by-side in SectionGrid("2", [visuals, controls]), where controls is a ControlPanel of SliderControl, ChoiceBar, SelectControl or ToggleSwitch, so everything vital fits above the fold. One action dominates; every editable input must change the result or be removed.',
    "Copy is short and factual: no emoji, no marketing adjectives, no status dots, no dead deltas and no caption a label already states.",
    "Format numbers with @FormatCurrency, @Percent, @MonthlyAmount, @CompoundTotal or @HoursPerDay; series with @CompoundSeries, @LinearSeries or @OffsetSeries. String props take formatted strings, number props raw numbers.",
    'Built-in verbs are the only data functions and must never be invented: @Count/@Sum/@Avg/@Min/@Max(@Filter(rows, "field", "==", value)), @Round(n, digits), @Each(rows, "item", Comp(item.field)) with the template inline, never as its own statement.',
  ],
  examples: formaPromptExamples,
};
