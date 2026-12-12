import { createContext, useContext } from "react";

/** An unscheduled idea hanging under a task in the mind map (never part of the schedule). */
export interface PlanIdeaEntry {
  id: string;
  parent: string;
  label: string;
  rename: (label: string) => void;
}

export interface IdeaRegistry {
  register: (entry: PlanIdeaEntry) => void;
  remove: (id: string) => void;
}

export const IdeaRegistryContext = createContext<IdeaRegistry | null>(null);
export const IdeaListContext = createContext<readonly PlanIdeaEntry[]>([]);

export function usePlanIdeas(): readonly PlanIdeaEntry[] {
  return useContext(IdeaListContext);
}

export function useIdeaRegistry(): IdeaRegistry | null {
  return useContext(IdeaRegistryContext);
}
