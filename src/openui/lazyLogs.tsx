/* OpenUI definition of LogStream, loaded on demand so the home bundle stays light. */
import { lazy, Suspense } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "./hostContext";

const LazyLogStream = lazy(async () => ({ default: (await import("./components/logs/LogStream")).LogStream }));

export const LogStream = defineComponent({
  name: "LogStream",
  description: 'Live log stream the host reads itself (never write lines). Pass title, sources (subset of ["git","github","forma"]), level ("all"|"err"), lang. Use for logs, history, recent commits, CI failures or "what happened" questions.',
  props: z.object({
    title: z.string().default("Logs"),
    sources: z.array(z.enum(["git", "github", "forma"])).default(["git", "github", "forma"]),
    level: z.enum(["all", "err"]).default("all"),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const lang = props.lang ?? host?.lang ?? "en";
    return (
      <Suspense fallback={<div className="min-h-[220px] w-full max-w-[780px]" aria-busy="true" />}>
        <LazyLogStream title={props.title} sources={props.sources} level={props.level} lang={lang} />
      </Suspense>
    );
  },
});
