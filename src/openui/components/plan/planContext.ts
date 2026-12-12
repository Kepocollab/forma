import { createContext, useContext } from "react";
import type { PlanTaskSpec, TaskStatus } from "@/plan/planTypes";

/** One registered PlanTask with the writers bound to its own $state fields. */
export interface PlanTaskEntry extends PlanTaskSpec {
  setDays: (days: number) => void;
  setStatus: (status: TaskStatus) => void;
  setOverlaps?: (overlaps: Record<string, number>) => void;
}

export interface PlanRegistry {
  register: (entry: PlanTaskEntry) => void;
  remove: (id: string) => void;
}

export const PlanContext = createContext<PlanRegistry | null>(null);

export function usePlanRegistry(): PlanRegistry | null {
  return useContext(PlanContext);
}
