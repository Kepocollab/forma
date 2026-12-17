import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";
import { MetricTile } from "./components/blocks/MetricBlocks";

function defineLazy<T extends z.ZodObject<z.ZodRawShape>>(
  name: string,
  description: string,
  props: T,
  loader: () => Promise<ComponentType<ComponentRenderProps<z.infer<T>>>>,
) {
  const Lazy = lazy(async () => ({ default: await loader() }));
  return defineComponent({
    name,
    description,
    props,
    component: (renderProps) => (
      <Suspense fallback={<div className="min-h-[160px] w-full" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

export const PlanTask = defineLazy(
  "PlanTask",
  'A project task inside ProjectPlan: stable ASCII id, display name, duration in days bound to $d<Id>, dependency ids (tasks it waits for), status bound to $s<Id> ("todo" | "doing" | "done"), a Lucide icon name and fixed=true for a one-day milestone.',
  z.object({
    id: z.string(),
    name: z.string(),
    days: reactive(z.number()),
    after: z.array(z.string()).optional(),
    status: reactive(z.string().optional()),
    icon: z.string().optional(),
    fixed: z.boolean().optional(),
    overlaps: reactive(z.string().optional()),
  }),
  () => import("./components/PlanComponents").then((m) => m.PlanTask.component),
);

export const PlanIdea = defineLazy(
  "PlanIdea",
  "An unscheduled idea shown under its parent task in the ProjectPlan mind map. id, parent task id, label bound to a $variable so the user can rename it. Ideas never change dates.",
  z.object({
    id: z.string(),
    parent: z.string(),
    label: reactive(z.string()),
  }),
  () => import("./components/PlanComponents").then((m) => m.PlanIdea.component),
);

export const ProjectPlan = defineLazy(
  "ProjectPlan",
  'A living project plan. title, start (ISO date of day 1), tasks (PlanTask refs in display order), view bound to $view ("diagram" | "planning" | "blocks" | "kanban" | "calendar" | "mindmap"), selected task id bound to $selected, baseline ISO release date for the delta, lang ("fr" | "en") and scale (max days a block tower shows, default 8) and order bound to $order (comma-separated task ids, the Kanban order; "" keeps task order), and ideas (PlanIdea refs for the mind map). It is the whole surface: never add a SurfaceHeader next to it.',
  z.object({
    title: z.string(),
    start: z.string(),
    tasks: z.array(PlanTask.ref),
    view: reactive(z.string().optional()),
    selected: reactive(z.string().optional()),
    baseline: z.string().optional(),
    lang: z.string().optional(),
    scale: z.number().optional(),
    order: reactive(z.string().optional()),
    ideas: z.array(PlanIdea.ref).optional(),
  }),
  () => import("./components/PlanComponents").then((m) => m.ProjectPlan.component),
);

export const StoryShot = defineLazy(
  "StoryShot",
  'One shot of a StoryBoard: title, start and end in seconds, kind of mini illustration ("prompt" | "diagram" | "schedule" | "board" | "blocks") and an optional caption (the typed request for a "prompt" shot).',
  z.object({
    title: z.string(),
    start: z.number(),
    end: z.number(),
    kind: z.enum(["prompt", "diagram", "schedule", "board", "blocks"]),
    caption: z.string().optional(),
  }),
  () => import("./components/PlanComponents").then((m) => m.StoryShot.component),
);

export const StoryBoard = defineLazy(
  "StoryBoard",
  'A short-film storyboard as the whole surface: label (e.g. "Film de lancement"), title (e.g. "Forma en 15 s"), total seconds, shots (StoryShot refs in order, contiguous time ranges from 0 to total) and lang ("fr" | "en"). Never add a SurfaceHeader next to it.',
  z.object({
    label: z.string(),
    title: z.string(),
    total: z.number(),
    shots: z.array(StoryShot.ref),
    lang: z.string().optional(),
  }),
  () => Promise.all([import("./components/PlanComponents"), import("@/styles/story.css")]).then(([m]) => m.StoryBoard.component),
);

export const QuoteDecision = defineLazy(
  "QuoteDecision",
  "Local offer comparison. Only use with a verified quote book, prices in cents, delivery days and editable constraints.",
  z.object({
    book: z.string(), costs: z.array(z.number()), delays: z.array(z.number()),
    filter: reactive(z.boolean()), days: reactive(z.number()), strict: reactive(z.boolean()),
    budget: reactive(z.number()), reply: reactive(z.string()), best: MetricTile.ref, gap: MetricTile.ref,
  }),
  () => Promise.all([
    import("./components/quotes/QuoteDecision"),
    import("@/styles/quotes.css"),
    import("./components/quotes/quoteChanges.css"),
  ]).then(([m]) => m.QuoteDecision.component),
);

export const EvidenceGrid = defineLazy(
  "EvidenceGrid",
  "Compare named options when measurements are missing. Provide names, purpose or an empty string, language, and $evidence initialized to an empty string. Users enter actual values, constraints and priorities. Never invent scores.",
  z.object({
    names: z.array(z.string()), purpose: z.string(), lang: z.enum(["en", "fr"]), evidence: reactive(z.string()),
  }),
  () => Promise.all([import("./components/evidence/EvidenceGrid"), import("@/styles/evidence.css")]).then(([m]) => m.EvidenceGrid.component),
);

export const AssignmentBoard = defineLazy(
  "AssignmentBoard",
  "Move or swap supplied items between groups and preview the placement before applying. Pass a JSON string with lang, title, limit (explicit count or 0), groups [{id,name,cap}], people [{id,name}], rules [{a,b,relation}] using item IDs and together/apart, and fields ([] unless requested). Bind a fresh empty string only on creation. Never invent items, capacities or rules.",
  z.object({ spec: z.string(), state: reactive(z.string()) }),
  () => Promise.all([
    import("./components/composition/AssignmentBoard"),
    import("./components/composition/assignment.css"),
  ]).then(([m]) => m.AssignmentBoard.component),
);

export const PlaceBoard = defineLazy(
  "PlaceBoard",
  "Offline locator. Use only requested place labels, language, and an empty $locations string. No coordinates, travel estimates or arbitrary sources: only the bundled city atlas and explicit local files supply geometry.",
  z.object({ names: z.array(z.string()), lang: z.enum(["en", "fr"]), locations: reactive(z.string()) }),
  () => import("./components/geography/PlaceBoard").then((m) => m.PlaceBoard.component),
);

export const MonthlyLedger = defineLazy(
  "MonthlyLedger",
  "Local-only statement imported by Forma. Never generate from a prompt or fabricate transactions.",
  z.object({
    lang: z.enum(["fr", "en"]),
    batches: reactive(z.array(z.string())),
    month: reactive(z.string()),
    budget: reactive(z.number()),
    rules: reactive(z.array(z.string())),
    direction: reactive(z.string()),
    currency: reactive(z.string()),
    plans: reactive(z.array(z.string()).optional()),
  }),
  () => Promise.all([import("@/ledger/MonthlyLedger"), import("@/styles/ledger.css")]).then(([m]) => m.MonthlyLedger.component),
);

export const DayPlanner = defineLazy(
  "DayPlanner",
  'Timed task list anchored to an ISO date. Only child of Surface. Bind lang, ISO date, start (HH:mm), optional deadline (HH:mm), tasks ("90 Edit|15 Send"), blocked periods ("16:00-16:30 Meeting"), allowSplits. Use "" for absent times, ? for an unknown duration, and suffix +1 on a clock explicitly on the next day only.',
  z.object({
    lang: reactive(z.string()), date: reactive(z.string()), start: reactive(z.string()),
    deadline: reactive(z.string()), tasks: reactive(z.string()), busy: reactive(z.string()),
    allowSplits: reactive(z.boolean()),
  }),
  () => Promise.all([import("@/day/DayPlanner"), import("@/styles/day.css")]).then(([m]) => m.DayPlanner.component),
);

export const SpatialBoard = defineLazy(
  "SpatialBoard",
  "An overhead layout in metres. Drag, group and resize named objects, check clashes for measured footprints. Supply real room widthM and heightM. Each item needs unique id, label, w and h in metres (null if unknown), kind object, wall, fixture, zone or door-south/north/east/west. Bind layout to a fresh JSON string state. Never invent sizes.",
  z.object({
    title: z.string(), widthM: z.number(), heightM: z.number(),
    items: z.array(z.object({ id: z.string(), label: z.string(), w: z.number().nullable().optional(), h: z.number().nullable().optional(), kind: z.string() })),
    layout: reactive(z.string()), lang: z.enum(["fr", "en"]),
  }),
  () => import("./components/instruments/SpatialBoard").then((m) => m.SpatialBoard.component),
);

export const EnvelopeBoard = defineLazy(
  "EnvelopeBoard",
  "Move budget envelopes between groups by dragging, or selecting the envelope then a destination. Moving never changes a price. Edit prices to update the remaining budget. Only provide the last limit when the spending cap is explicit, in the same currency. Supply only names and amounts the user gave, null for unknown amounts, 2–4 short group names, one currency and a blank JSON-string state. Never invent transactions.",
  z.object({
    title: z.string(),
    entries: z.array(z.object({ id: z.string(), label: z.string(), amount: z.number().nullable().optional(), group: z.string() })),
    groups: z.array(z.string()),
    currency: z.enum(["€", "$", "£"]), state: reactive(z.string()), lang: z.enum(["fr", "en"]), limit: z.number().optional(),
  }),
  () => Promise.all([import("./components/instruments/EnvelopeBoard"), import("@/styles/instrument-canvases.css")]).then(([m]) => m.EnvelopeBoard.component),
);

export const ReviewDeck = defineLazy(
  "ReviewDeck",
  "A deck of real two-sided flashcards. Turn a card, step between cards and keep which are known. Supply short question/answer pairs only when the user asks for revision cards. Bind state to a fresh empty string. No fabricated facts about supplied material.",
  z.object({
    title: z.string(),
    cards: z.array(z.object({ question: z.string(), answer: z.string() })),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]),
  }),
  () => Promise.all([
    import("./components/instruments/ReviewDeck"),
    import("@/styles/instrument-canvases.css"),
    import("./components/instruments/reviewDeck.css"),
  ]).then(([m]) => m.ReviewDeck.component),
);

export const MarkupBoard = defineLazy(
  "MarkupBoard",
  "Annotate a private image selected in this workspace. Clicking the image adds a real point and a freely editable label. No external URL, image generation, example marks or inferred image content. Bind blank string state. Works with keyboard or click.",
  z.object({ title: z.string(), state: reactive(z.string()), lang: z.enum(["fr", "en"]) }),
  () => Promise.all([import("./components/instruments/MarkupBoard"), import("@/styles/instrument-canvases.css")]).then(([m]) => m.MarkupBoard.component),
);

export const MediaItem = defineLazy(
  "MediaItem",
  'One image or video entry inside MediaBoard: unique id, short title, kind ("image" | "video"), optional caption, tags (up to 4 short labels), aspect ("auto" | "square" | "landscape" | "portrait"), optional note, and optional imageQuery: a short 2-4 word subject such as "Kyoto cedar room" that resolves one verified public Wikimedia Commons photo when no local file is attached. Never pass URLs. Full example: MediaItem("kyoto", "Cedar room", "image", "Quiet joinery", ["calm"], "landscape", "", "Kyoto cedar room").',
  z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(["image", "video"]).default("image"),
    caption: z.string().optional().default(""),
    tags: z.array(z.string()).max(4).optional().default([]),
    aspect: z.enum(["auto", "square", "landscape", "portrait"]).optional().default("auto"),
    note: z.string().optional(),
    imageQuery: z.string().optional(),
  }),
  () => import("./components/instruments/MediaBoard").then((m) => m.MediaItem.component),
);

export const MediaBoard = defineLazy(
  "MediaBoard",
  'An interactive local image & video board. Users can upload, drop, or paste private photos/videos (stored locally in IndexedDB, never sent as raw files), search verified public web photos (Wikimedia Commons, short query only), switch Grid / Arc views, inspect in a lightbox, edit captions/tags, and ask AI to group or reorder items in place via boardState. Bind boardState to a fresh empty string $state.',
  z.object({
    title: z.string(),
    items: z.array(MediaItem.ref),
    boardState: reactive(z.string()),
    lang: z.enum(["fr", "en"]).default("en"),
  }),
  () => import("./components/instruments/MediaBoard").then((m) => m.MediaBoard.component),
);

export const NotebookBoard = defineLazy(
  "NotebookBoard",
  'Interactive spiral notebook drawn by Forma’s avatar. Use for direct notebook/notes requests AND ambiguous drafting, brain-dump, meeting-prep, study-notes, speech/pitch outline, or free-writing prompts. Pass title, paperStyle ("lined" | "grid" | "dotted" | "blank"), starter lines (UPPERCASE for section, "[ ] task" for checkbox, "• item" for bullet), $notebook state bound to "", and lang ("fr" | "en").',
  z.object({
    title: z.string(),
    paperStyle: z.enum(["lined", "grid", "dotted", "blank"]).default("lined"),
    lines: z.array(z.string()).default([]),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).default("fr"),
  }),
  () => Promise.all([
    import("./components/notebook/NotebookBoard"),
    import("@/styles/adaptiveNotebook.css"),
    import("@/styles/notebookBoard.css"),
  ]).then(([m]) => m.NotebookBoard.component),
);
