/** What the Trait should be doing, derived from real app events. Pure and testable. */

/** Persistent poses held as long as their cause lasts. */
export type TraitBase = "idle" | "listen" | "think" | "repair" | "work";

/** One-shot reactions; `key` lets the same reaction play twice in a row. */
export type TraitCueKind = "enter" | "wink" | "done" | "oops" | "stopped" | "shrink" | "grow";
export interface TraitCue { kind: TraitCueKind; key: number; }

const SHRINK = /plus\s+petite?s?|moins\s+grande?s?|r[ée]tr[ée]ci|rapetiss|compacte?|(?:r[ée]dui[st]e?|diminue)\s+(?:la\s+)?taille|smaller|shrink|tinier|more\s+compact|reduce\s+(?:the\s+)?size/i;
const GROW = /plus\s+grande?s?|plus\s+gros(?:se)?s?|agrandi|grossi|(?:augmente|accro[iî]s)\s+(?:la\s+)?taille|bigger|larger|enlarge|increase\s+(?:the\s+)?size/i;

/** A request to resize the interface makes the companion mime it once. */
export function sizeIntent(prompt: string): "shrink" | "grow" | null {
  const shrink = SHRINK.test(prompt);
  const grow = GROW.test(prompt);
  if (shrink === grow) return null;
  return shrink ? "shrink" : "grow";
}

export interface DockStreamState {
  isStreaming: boolean;
  repairing: boolean;
  /** At least one streamed line of the current run has arrived. */
  received: boolean;
}

/** Waiting for the first line is thinking; once lines arrive it is drawing. */
export function dockBase({ isStreaming, repairing, received }: DockStreamState): TraitBase {
  if (!isStreaming) return "idle";
  if (repairing) return "repair";
  return received ? "work" : "think";
}

export type RunEndPhase = "done" | "error" | "stopped";

export function endCue(phase: RunEndPhase): TraitCueKind {
  if (phase === "done") return "done";
  return phase === "error" ? "oops" : "stopped";
}

/** The home prompt's moods, translated into Trait poses. */
export type HomeMood = "entering" | "wink" | "idle" | "listening" | "thinking" | "conjuring" | "api-prompt";

export function homeBase(mood: HomeMood): TraitBase {
  if (mood === "thinking" || mood === "conjuring") return "think";
  if (mood === "listening" || mood === "api-prompt") return "listen";
  return "idle";
}
