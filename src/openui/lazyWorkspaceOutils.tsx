/* Définitions OpenUI paresseuses (React.lazy + Suspense) des 3 objets Google Workspace. */
import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";

function defineLazyWorkspace<T extends z.ZodObject<z.ZodRawShape>>(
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
      <Suspense fallback={<div className="min-h-[240px] w-full max-w-[440px]" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

const langSchema = z.enum(["fr", "en"]).default("fr");
const stateSchema = reactive(z.string());

export const GmailStack = defineLazyWorkspace(
  "GmailStack",
  'Physical Gmail envelope stack with 3D flap open, one-line reply, shuffle, archive, filters ("inbox"|"unread"|"archive"|"trash"|"spam"|"all") and search query. Pass filter, query, $state, lang.',
  z.object({
    filter: z.enum(["inbox", "unread", "archive", "trash", "spam", "all"]).default("inbox"),
    query: z.string().default(""),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/workspace").then((m) => m.GmailStack.component),
);

export const DriveTray = defineLazyWorkspace(
  "DriveTray",
  "Google Drive desk tray with 4 fanned visual document previews and smooth GPU FLIP focus. Pass query, focusFirst (boolean), $state, lang.",
  z.object({
    query: z.string().default(""),
    focusFirst: z.boolean().default(false),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/workspace").then((m) => m.DriveTray.component),
);

export const CalendarPlanner = defineLazyWorkspace(
  "CalendarPlanner",
  'Google Calendar vertical day planner with 5-day liquid tabs, free-time slots, drag/resize events, and quick block popover. Pass day ("YYYY-MM-DD"), $state, lang.',
  z.object({
    day: z.string().default("2026-12-15"),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/workspace").then((m) => m.CalendarPlanner.component),
);

export const ALL_WORKSPACE_COMPONENTS = [GmailStack, DriveTray, CalendarPlanner] as const;
export const ALL_WORKSPACE_REFS = [GmailStack.ref, DriveTray.ref, CalendarPlanner.ref] as const;

export function preloadWorkspaceChunks(): void {
  void import("./components/outils/workspace");
}
