import { useEffect, useRef, useState } from "react";
import type { OpenLoop } from "@/engine/todayDigest";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";

const UNDO_MS = 5000;

export interface LoopIntent {
  label: string;
  message: string;
  mutates: boolean;
}

/** One visible action per loop; only a real move earns an undo. */
export function loopIntent(loop: OpenLoop, lang: "fr" | "en"): LoopIntent {
  const fr = lang === "fr";
  if (loop.kind === "carry") {
    return {
      label: fr ? "Déplacer à aujourd’hui" : "Move to today",
      message: fr ? "Déplacé à aujourd’hui" : "Moved to today",
      mutates: true,
    };
  }
  if (loop.kind === "tomorrow") {
    return {
      label: fr ? "Déplacer à demain" : "Move to tomorrow",
      message: fr ? "Déplacé à demain" : "Moved to tomorrow",
      mutates: true,
    };
  }
  return { label: fr ? "Ouvrir" : "Open", message: "", mutates: false };
}

export interface OpenLoopsProps {
  loops: readonly OpenLoop[];
  lang: "fr" | "en";
  reducedMotion: boolean;
  onOpen: (workspaceId: string) => void;
  onCarry: (loop: OpenLoop) => boolean;
  onUndo: (workspaceId: string) => boolean;
  inkFor?: (workspaceId: string) => Ink;
}

interface Note {
  loopId: string;
  workspaceId: string;
  message: string;
}

const defaultInk = (workspaceId: string): Ink => workspaceInk({ id: workspaceId });

/**
 * At most three open loops, each resolved by one click. A move collapses its
 * row in place and leaves a five-second Undo wired to the home history, so a
 * reload still shows the committed result.
 */
export function OpenLoops({
  loops, lang, reducedMotion, onOpen, onCarry, onUndo, inkFor = defaultInk,
}: OpenLoopsProps) {
  const fr = lang === "fr";
  const [frozen, setFrozen] = useState<OpenLoop[] | null>(null);
  const [gone, setGone] = useState<readonly string[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState<string | null>(null);
  const noteTimer = useRef<number | null>(null);
  const collapseFrame = useRef<number | null>(null);

  useEffect(() => () => {
    if (noteTimer.current !== null) window.clearTimeout(noteTimer.current);
    if (collapseFrame.current !== null) window.cancelAnimationFrame(collapseFrame.current);
  }, []);

  const rows = (frozen ?? loops).slice(0, 3);
  if (!rows.length) return null;
  const open = rows.filter(loop => !gone.includes(loop.id)).length;

  function stopTimer() {
    if (noteTimer.current !== null) {
      window.clearTimeout(noteTimer.current);
      noteTimer.current = null;
    }
  }

  function clearEverything() {
    stopTimer();
    setNote(null);
    setGone([]);
    setFrozen(null);
  }

  function act(loop: OpenLoop) {
    const intent = loopIntent(loop, lang);
    if (!intent.mutates) {
      onOpen(loop.workspaceId);
      return;
    }
    if (!onCarry(loop)) {
      setError(fr ? "Déplacement impossible. Ouvre l’espace." : "Could not move it. Open the space.");
      return;
    }
    stopTimer();
    setError(null);
    setFrozen(current => current ?? loops.slice(0, 3));
    setNote({ loopId: loop.id, workspaceId: loop.workspaceId, message: intent.message });
    if (collapseFrame.current !== null) window.cancelAnimationFrame(collapseFrame.current);
    collapseFrame.current = window.requestAnimationFrame(() => {
      collapseFrame.current = null;
      setGone(current => current.includes(loop.id) ? current : [...current, loop.id]);
    });
    noteTimer.current = window.setTimeout(clearEverything, UNDO_MS);
  }

  function undo() {
    if (!note) return;
    stopTimer();
    if (!onUndo(note.workspaceId)) {
      setError(fr ? "Annulation impossible. Ouvre l’espace." : "Could not undo. Open the space.");
      setNote(null);
      setGone([]);
      setFrozen(null);
      return;
    }
    setError(null);
    setGone(current => current.filter(id => id !== note.loopId));
    setNote(null);
    setFrozen(null);
  }

  return (
    <section className={reducedMotion ? "today-loops" : "today-loops today-loops-enter"}
      aria-label={fr ? "En attente" : "Waiting on you"} data-testid="today-loops">
      <p className="today-loops-label">
        <span>{fr ? "En attente" : "Waiting on you"}</span>
        <span className="today-loops-count" data-testid="today-loops-count">{open}</span>
      </p>
      <div className="today-loop-list">
        {rows.map(loop => {
          const intent = loopIntent(loop, lang);
          const hidden = gone.includes(loop.id);
          return (
            <div key={loop.id} className="today-loop" data-ink={inkFor(loop.workspaceId)}
              data-gone={hidden} data-testid="today-loop">
              <div className="today-loop-clip" inert={hidden}>
                <div className="today-loop-row">
                  <span className="today-loop-mark" aria-hidden="true" />
                  <span className="today-loop-text" title={loop.text}>{loop.text}</span>
                  <button type="button" className="today-loop-action forma-focus-glow forma-press"
                    data-action={intent.mutates ? "carry" : "open"} onClick={() => act(loop)}>
                    {intent.label}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="today-loop-note" data-open={Boolean(note)}>
        <div className="today-loop-note-clip" inert={!note}>
          <div className="today-loop-note-row" role="status" aria-live="polite">
            {note && <><span>{note.message}</span>
              <button type="button" className="today-loop-undo forma-focus-glow forma-press" onClick={undo}>
                {fr ? "Annuler" : "Undo"}
              </button></>}
          </div>
        </div>
      </div>
      {error && <p className="today-loop-error" role="alert">{error}</p>}
    </section>
  );
}
