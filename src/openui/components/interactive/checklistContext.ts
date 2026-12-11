import { createContext, useContext } from "react";

export interface CustomCheckItem {
  id: string;
  label: string;
  meta: string;
  checked: boolean;
}

export interface ChecklistStored {
  customItems: CustomCheckItem[];
  renamed: Record<string, string>;
}

export interface ChecklistState extends ChecklistStored {
  addItem: (label: string) => void;
  toggleCustom: (id: string) => void;
  rename: (id: string, label: string) => void;
}

/** Live checklist registry shared by ChecklistBoard with its rows. */
export const ChecklistContext = createContext<ChecklistState | null>(null);

export function useChecklist(): ChecklistState | null {
  return useContext(ChecklistContext);
}

/** Tolerant read of the persisted `checklist:<title>` form field. */
export function parseChecklistStored(value: unknown): ChecklistStored {
  const empty: ChecklistStored = { customItems: [], renamed: {} };
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  const record = value as Partial<ChecklistStored>;
  const customItems = Array.isArray(record.customItems)
    ? record.customItems.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const item = entry as Partial<CustomCheckItem>;
        if (typeof item.id !== "string" || typeof item.label !== "string") return [];
        return [
          {
            id: item.id,
            label: item.label,
            meta: typeof item.meta === "string" ? item.meta : "",
            checked: item.checked === true,
          },
        ];
      })
    : [];
  const renamed: Record<string, string> = {};
  if (record.renamed && typeof record.renamed === "object" && !Array.isArray(record.renamed)) {
    for (const [key, label] of Object.entries(record.renamed)) {
      if (typeof label === "string" && label.length > 0) renamed[key] = label;
    }
  }
  return { customItems, renamed };
}
