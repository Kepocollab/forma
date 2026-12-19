import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";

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
