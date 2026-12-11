import { createContext, useContext } from "react";

export interface TimelineEntry {
  id: string;
  phase: string;
  done: boolean;
}

export interface TimelineState {
  activeFilter: string;
  entries: TimelineEntry[];
  registerItem: (entry: TimelineEntry) => void;
  removeItem: (id: string) => void;
}

/** Live milestone registry shared by TimelineBoard with its rows. */
export const TimelineContext = createContext<TimelineState | null>(null);

export function useTimeline(): TimelineState | null {
  return useContext(TimelineContext);
}
