import { useLayoutEffect, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { formatOverlaps, isTaskStatus, parseOverlaps, type TaskStatus } from "@/plan/planTypes";
import { usePlanRegistry, type PlanTaskEntry } from "./planContext";


/**
 * One project task. Renders nothing itself: it registers its id, name, duration, dependencies
 * and status (bound to its own $state fields) with the parent ProjectPlan, which draws every view.
 */
export const PlanTask = defineComponent({
  name: "PlanTask",
  description:
    'A project task inside ProjectPlan: stable ASCII id, display name, duration in days bound to $d<Id>, dependency ids (tasks it waits for), status bound to $s<Id> ("todo" | "doing" | "done"), a Lucide icon name and fixed=true for a one-day milestone.',
  props: z.object({
    id: z.string(),
    name: z.string(),
    days: reactive(z.number()),
    after: z.array(z.string()).optional(),
    status: reactive(z.string()).optional(),
    icon: z.string().optional(),
    fixed: z.boolean().optional(),
    overlaps: reactive(z.string()).optional(),
  }),
  component: ({ props }) => {
    const days = useStateField(`days:${props.id}`, props.days);
    const status = useStateField(`status:${props.id}`, props.status);
    const overlapsField = useStateField(`overlaps:${props.id}`, props.overlaps);
    const registry = usePlanRegistry();
    const writers = useRef({ days: days.setValue, status: status.setValue, overlaps: overlapsField.setValue });
    writers.current = { days: days.setValue, status: status.setValue, overlaps: overlapsField.setValue };
    const register = registry?.register;
    const remove = registry?.remove;
    const id = typeof props.id === "string" ? props.id : "";
    const dayValue = Number(days.value);
    const statusValue: TaskStatus = isTaskStatus(status.value) ? status.value : "todo";
    const after = Array.isArray(props.after) ? props.after.filter((dep): dep is string => typeof dep === "string") : [];
    const afterKey = after.join("|");
    const overlapsMap = parseOverlaps(overlapsField.value);
    const overlapsKey = formatOverlaps(overlapsMap);

    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      if (!register || id.length === 0 || !Number.isFinite(dayValue) || dayValue < 1) return;
      const entry: PlanTaskEntry = {
        id,
        name: typeof props.name === "string" && props.name ? props.name : id,
        days: Math.round(dayValue),
        after: afterKey ? afterKey.split("|") : [],
        status: statusValue,
        icon: typeof props.icon === "string" ? props.icon : "circle-dot",
        fixed: props.fixed === true,
        ...(overlapsKey ? { overlaps: parseOverlaps(overlapsKey) } : {}),
        setDays: (value) => writers.current.days(value),
        setStatus: (value) => writers.current.status(value),
        setOverlaps: (value) => writers.current.overlaps(formatOverlaps(value)),
      };
      register(entry);
    }, [register, id, props.name, dayValue, afterKey, statusValue, props.icon, props.fixed, overlapsKey]);
    return null;
  },
});
