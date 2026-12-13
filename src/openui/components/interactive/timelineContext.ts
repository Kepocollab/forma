import { createContext, useContext } from "react";

export interface TimelineEntry {
  id: string;
  window: string;
  phase: string;
  done: boolean;
}

export interface CustomTimelineItem {
  id: string;
  phase: string;
  title: string;
  window: string;
  note: string;
  done: boolean;
}

export interface TimelineStored {
  customItems: CustomTimelineItem[];
  renamed: Record<string, string>;
}

export interface TimelineState extends TimelineStored {
  activeFilter: string;
  matching: ReadonlySet<string> | null;
  entries: TimelineEntry[];
  registerItem: (entry: TimelineEntry) => void;
  removeItem: (id: string) => void;
  rename: (id: string, title: string) => void;
}

/** Live milestone registry shared by TimelineBoard with its rows. */
export const TimelineContext = createContext<TimelineState | null>(null);

export function useTimeline(): TimelineState | null {
  return useContext(TimelineContext);
}

/** Tolerant read of the persisted `timeline:<title>` form field. */
export function parseTimelineStored(value: unknown): TimelineStored {
  const empty: TimelineStored = { customItems: [], renamed: {} };
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  const record = value as Partial<TimelineStored>;
  const customItems = Array.isArray(record.customItems)
    ? record.customItems.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const item = entry as Partial<CustomTimelineItem>;
        if (typeof item.id !== "string" || typeof item.title !== "string") return [];
        return [
          {
            id: item.id,
            phase: typeof item.phase === "string" && item.phase ? item.phase : "Custom",
            title: item.title,
            window: typeof item.window === "string" ? item.window : "",
            note: typeof item.note === "string" ? item.note : "",
            done: item.done === true,
          },
        ];
      })
    : [];
  const renamed: Record<string, string> = {};
  if (record.renamed && typeof record.renamed === "object" && !Array.isArray(record.renamed)) {
    for (const [key, title] of Object.entries(record.renamed)) {
      if (typeof title === "string" && title.length > 0) renamed[key] = title;
    }
  }
  return { customItems, renamed };
}
