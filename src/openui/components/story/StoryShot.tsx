import { useEffect, useState } from "react";
import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { z } from "zod";

const KINDS = ["prompt", "diagram", "schedule", "board", "blocks"] as const;

function Art({ kind, caption }: { kind: string; caption: string }) {
  if (kind === "prompt") return <div className="fs-prompt">{caption || "…"}<span /></div>;
  if (kind === "diagram") return <div className="fs-sketch"><span /><span /><span /></div>;
  if (kind === "board") return <div className="fs-lanes"><span /><span /><span /></div>;
  if (kind === "blocks") return <div className="fs-towers"><span /><span /><span /></div>;
  return <div className="fs-schedule"><span /><span /><span /></div>;
}

/** One storyboard shot: a mini illustration, its title and its time range. */
export const StoryShot = defineComponent({
  name: "StoryShot",
  description: 'One shot of a StoryBoard: title, start and end in seconds, kind of mini illustration ("prompt" | "diagram" | "schedule" | "board" | "blocks") and an optional caption (the typed request for a "prompt" shot).',
  props: z.object({
    title: z.string(),
    start: z.number(),
    end: z.number(),
    kind: z.enum(KINDS),
    caption: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const streaming = useIsStreaming();
    const [drawn, setDrawn] = useState(!streaming);
    useEffect(() => {
      if (drawn) return;
      const frame = window.requestAnimationFrame(() => setDrawn(true));
      return () => window.cancelAnimationFrame(frame);
    }, [drawn]);
    return (
      <div {...(bindSource ? bindSource() : {})} className={`fs-shot${drawn ? " fs-drawn" : ""}`}>
        <div className="fs-art" aria-hidden="true">
          <Art kind={props.kind} caption={typeof props.caption === "string" ? props.caption : ""} />
        </div>
        <b>{props.title}</b>
        <span>{`${props.start} – ${props.end} s`}</span>
      </div>
    );
  },
});
