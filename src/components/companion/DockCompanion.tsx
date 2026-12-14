import { useEffect, useRef, useState, type JSX } from "react";
import { runSignals } from "@/hooks/runSignals";
import { TraitCompanion } from "./trait/TraitCompanion";
import type { TraitActor } from "./trait/traitActor";
import { dockBase, endCue, sizeIntent, type TraitCue, type TraitCueKind } from "./trait/traitCues";

export interface DockCompanionProps {
  workspaceId: string;
  isStreaming: boolean;
  streamPhase?: string;
  lang: "fr" | "en";
  /** The last prompt sent from the dock; a new key is a new request. */
  submitted: { prompt: string; key: number } | null;
  onActivate: () => void;
}

/**
 * The Trait beside the command capsule while a tool is open. It thinks until the
 * first streamed line, draws (one nod per line) while OpenUI streams, then
 * celebrates, apologises or shrugs depending on how the run really ended.
 */
export function DockCompanion({ workspaceId, isStreaming, streamPhase, lang, submitted, onActivate }: DockCompanionProps): JSX.Element {
  const actorRef = useRef<TraitActor | null>(null);
  const [received, setReceived] = useState(false);
  const [cue, setCue] = useState<TraitCue | null>(null);
  const [wasStreaming, setWasStreaming] = useState(isStreaming);
  const [seenSubmit, setSeenSubmit] = useState(submitted?.key ?? 0);
  const play = (kind: TraitCueKind): void => setCue((prev) => ({ kind, key: (prev?.key ?? 0) + 1 }));

  if (isStreaming !== wasStreaming) {
    setWasStreaming(isStreaming);
    if (isStreaming) setReceived(false);
  }
  if (submitted && submitted.key !== seenSubmit) {
    setSeenSubmit(submitted.key);
    const resize = sizeIntent(submitted.prompt);
    if (resize) play(resize);
  }

  useEffect(() => runSignals.subscribe((signal) => {
    if (signal.workspaceId !== workspaceId) return;
    if (signal.type === "chunk") { setReceived(true); actorRef.current?.pulse(); return; }
    setCue((prev) => ({ kind: endCue(signal.phase), key: (prev?.key ?? 0) + 1 }));
  }), [workspaceId]);

  const base = dockBase({ isStreaming, repairing: /repair|répar/i.test(streamPhase ?? ""), received });
  const fr = lang === "fr";
  const label = isStreaming
    ? (fr ? "Forma construit ton outil" : "Forma is building your tool")
    : (fr ? "Forma, ton compagnon. Ouvrir la commande" : "Forma, your companion. Open the command");

  return (
    <span className="forma-dock-companion">
      <TraitCompanion base={base} cue={cue} tether="leash" label={label} actorRef={actorRef}
        testId="forma-dock-companion" onActivate={isStreaming ? undefined : onActivate} />
    </span>
  );
}
