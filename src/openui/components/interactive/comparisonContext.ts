import { createContext, useContext } from "react";
import type { ActionValue } from "../../types";

export interface ComparisonSelection {
  selected: string;
  select: (id: string, action?: ActionValue) => void;
}

/** Selection state shared by ComparisonBoard with every OptionRow it renders. */
export const ComparisonContext = createContext<ComparisonSelection | null>(null);

export function useComparisonSelection(): ComparisonSelection | null {
  return useContext(ComparisonContext);
}
