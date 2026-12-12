import { defineFunction } from "@openuidev/react-lang";
import { z } from "zod";

export function planWindow(horizon: number, unit: "week" | "day", phase: number): string {
  const count = Math.max(1, Math.min(unit === "week" ? 52 : 90, Math.round(horizon)));
  const index = Math.max(0, Math.min(3, Math.round(phase) - 1));
  const first = Math.min(count, Math.floor(index * count / 4) + 1);
  const last = Math.max(first, Math.floor((index + 1) * count / 4));
  const name = unit === "week" ? "Week" : "Day";
  return first === last ? name + " " + first : name + "s " + first + "–" + last;
}

export const PlanWindow = defineFunction({
  name: "PlanWindow",
  description: "Label the relative days or weeks occupied by one of four phases, based on the current horizon (1 for the first phase). Not a calendar date.",
  params: z.object({ horizon: z.number(), unit: z.enum(["week", "day"]), phase: z.number() }),
  returns: z.string(),
  fn: ({ horizon, unit, phase }) => planWindow(horizon, unit, phase),
});
