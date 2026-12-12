import { createContext } from "react";
import type { PlanSchedule } from "@/plan/planTypes";

/** Only the unsaved home project substitutes an open action for the editor. */
export const TrialContext = createContext<{ open: () => void; baseline: PlanSchedule } | null>(null);
