import { useLayoutEffect, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useIdeaRegistry } from "./ideaContext";

/** An idea under a task branch of the mind map: id, parent task id and a renamable label bound to $state. */
export const PlanIdea = defineComponent({
  name: "PlanIdea",
  description: "An unscheduled idea shown under its parent task in the ProjectPlan mind map. id, parent task id, label bound to a $variable so the user can rename it. Ideas never change dates.",
  props: z.object({
    id: z.string(),
    parent: z.string(),
    label: reactive(z.string()),
  }),
  component: ({ props }) => {
    const label = useStateField(`idea:${props.id}`, props.label);
    const registry = useIdeaRegistry();
    const writer = useRef(label.setValue);
    writer.current = label.setValue;
    const id = typeof props.id === "string" ? props.id : "";
    const text = typeof label.value === "string" ? label.value : "";
    const register = registry?.register;
    const remove = registry?.remove;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      if (!register || !id || typeof props.parent !== "string") return;
      register({ id, parent: props.parent, label: text, rename: (value) => { const clean = value.trim(); if (clean && clean !== text) writer.current(clean); } });
    }, [register, id, props.parent, text]);
    return null;
  },
});
