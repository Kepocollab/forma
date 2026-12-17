/**
 * Fire-and-forget run events for ambient UI (the companion). Carries no code or
 * prompt text: only which workspace received a line or how its run ended.
 */
export type RunSignal =
  | { workspaceId: string; type: "chunk" }
  | { workspaceId: string; type: "end"; phase: "done" | "error" | "stopped" };

type Listener = (signal: RunSignal) => void;

const listeners = new Set<Listener>();

export const runSignals = {
  emit(signal: RunSignal): void {
    for (const listener of listeners) {
      try { listener(signal); } catch { /* An ambient listener must never break a run. */ }
    }
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};
