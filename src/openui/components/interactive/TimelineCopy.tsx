import { useRef, useState, type KeyboardEvent } from "react";
import { useFormaHost } from "../../hostContext";

export type TimelineLanguage = "fr" | "en";

export function useTimelineLanguage(fallback: TimelineLanguage = "en"): TimelineLanguage {
  return useFormaHost()?.lang ?? (typeof document === "undefined" || !document.documentElement.lang
    ? fallback : /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
}

export const timelineCopy = {
  fr: {
    add: "Ajouter", addMilestone: "Ajouter un jalon", title: "Titre", titleName: "Nom du jalon",
    phase: "Phase", phaseName: "Phase du jalon", period: "Période", periodName: "Période du jalon",
    cancel: "Annuler", rename: "Renommer", all: "Tout", allPhases: "Toutes les phases",
    filter: "Filtrer par phase", noPhase: "Sans phase", empty: "Aucun jalon pour l’instant.",
    noMatch: "Aucun jalon pour ce filtre.", periodFilter: "Filtrer les jalons par période",
    clearPeriod: "Toutes les périodes",
  },
  en: {
    add: "Add", addMilestone: "Add milestone", title: "Title", titleName: "Milestone title",
    phase: "Phase", phaseName: "Milestone phase", period: "Window", periodName: "Milestone window",
    cancel: "Cancel", rename: "Rename", all: "All", allPhases: "All",
    filter: "Filter by phase", noPhase: "No phase", empty: "No milestones yet.",
    noMatch: "No milestones match this filter.", periodFilter: "Filter milestones by period",
    clearPeriod: "Clear period filter",
  },
} as const;

export const renameTimelineClass = "forma-press grid size-9 shrink-0 place-items-center self-center rounded-full text-[var(--fg-muted)] opacity-0 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)] group-hover:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:opacity-100";

/** Returning focus on keyboard finishes must not steal focus from natural blur/Tab. */
export function useTimelineRename() {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" && event.key !== "Enter") return;
    if (event.nativeEvent.isComposing) { event.stopPropagation(); return; }
    returnFocus.current = true;
  }
  function finish() {
    setEditing(false);
    if (returnFocus.current) button.current?.focus({ preventScroll: true });
    returnFocus.current = false;
  }
  return { editing, start: () => setEditing(true), keyDown, finish, button };
}
