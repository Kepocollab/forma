import "@/styles/adaptiveWorkspace.css";
import { ChevronDown, X } from "lucide-react";
import { useEffect, useState, type CSSProperties, type DragEvent } from "react";
import { clock } from "@/day/clock";
import type { DispatchResult, EntityAction, EntityGraph, NoteEntity } from "@/entities/types";

export interface AdaptiveNotesProps {
  note: NoteEntity;
  graph: EntityGraph;
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onNotify: (message: string, undoable?: boolean) => void;
}

function findNextFreeSlot(graph: EntityGraph, date: string, duration = 30): number {
  const occupied = graph.timeBlocks
    .filter((b) => b.date === date)
    .map((b) => [b.startMin, b.endMin] as const);
  for (let m = 540; m + duration <= 1200; m += 30) {
    if (!occupied.some(([s, e]) => m < e && s < m + duration)) return m;
  }
  return 540;
}

function focusTarget(selector: string) {
  const el = document.querySelector<HTMLElement>(selector);
  el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

export function AdaptiveNotes({ note, graph, lang, dispatch, onNotify }: AdaptiveNotesProps) {
  const fr = lang === "fr";
  const [titleDraft, setTitleDraft] = useState(note.title);
  const [bodyDraft, setBodyDraft] = useState(note.content);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setTitleDraft(note.title);
      setBodyDraft(note.content);
    }
  }, [note.title, note.content, editing]);

  const linkedTask = note.linkedTaskId ? graph.tasks.find((t) => t.id === note.linkedTaskId) : undefined;
  const linkedEvent = note.linkedEventId ? graph.timeBlocks.find((b) => b.id === note.linkedEventId) : undefined;

  const commitDraft = () => {
    setEditing(false);
    const nextTitle = titleDraft.trim() || note.title || (fr ? "Note" : "Note");
    if (nextTitle !== titleDraft) setTitleDraft(nextTitle);
    if (nextTitle !== note.title || bodyDraft !== note.content) {
      dispatch({ type: "update_note", noteId: note.id, title: nextTitle, content: bodyDraft });
    }
  };

  const handleDragStart = (event: DragEvent<HTMLElement>) => {
    if (editing) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("application/x-forma-entity", JSON.stringify({ kind: "note", id: note.id }));
    event.dataTransfer.setData("text/plain", note.title);
    event.dataTransfer.effectAllowed = "copyMove";
  };

  const toTask = () => {
    const label = titleDraft.trim() || note.title;
    const res = dispatch({ type: "add_task", title: label, category: "work", estimatedMinutes: 30 });
    const created = res.graph.tasks[res.graph.tasks.length - 1];
    if (created) {
      dispatch({ type: "link_entity", sourceKind: "note", sourceId: note.id, targetKind: "task", targetId: created.id });
      onNotify(fr ? `Note liée à la tâche « ${created.title} »` : `Note linked to task "${created.title}"`, true);
    }
  };

  const toSchedule = () => {
    const label = titleDraft.trim() || note.title;
    const date = graph.visuals.calendar.selectedDate;
    const startMin = findNextFreeSlot(graph, date, 30);
    const res = dispatch({
      type: "add_time_block",
      noteId: note.id,
      title: label,
      date,
      startMin,
      endMin: startMin + 30,
      category: "work",
    });
    const created = res.graph.timeBlocks[res.graph.timeBlocks.length - 1];
    if (created) {
      dispatch({ type: "link_entity", sourceKind: "note", sourceId: note.id, targetKind: "event", targetId: created.id });
      onNotify(fr ? `Planifiée à ${clock(startMin)}` : `Scheduled at ${clock(startMin)}`, true);
    }
  };

  const toNotebook = () => {
    const label = titleDraft.trim() || note.title;
    dispatch({ type: "add_notebook_item", item: { kind: "note_ref", text: label, entityId: note.id } });
    dispatch({ type: "update_note", noteId: note.id, inNotebook: true });
    onNotify(fr ? "Ajoutée au carnet" : "Added to notebook", true);
  };

  const removeNote = () => {
    dispatch({ type: "delete_note", noteId: note.id });
    onNotify(fr ? "Note supprimée" : "Note deleted", true);
  };

  const rawColor = note.color?.trim();
  const noteTint = !rawColor || rawColor.toUpperCase() === "#F6F1E7" ? "#F5E8B8" : rawColor;
  const style = { "--note-tint": noteTint } as CSSProperties;

  return (
    <article
      className="ad-panel ad-note-card"
      style={style}
      draggable={!editing}
      onDragStart={handleDragStart}
      data-entity-note={note.id}
      data-testid={`adaptive-note-${note.id}`}
      aria-label={note.title}
    >
      <div className="ad-head ad-note-head" style={{ marginBottom: note.collapsed ? 0 : 8 }}>
        <input
          type="text"
          className="ad-note-title-input"
          value={titleDraft}
          aria-label={fr ? "Titre de la note" : "Note title"}
          placeholder={fr ? "Titre…" : "Title…"}
          onFocus={() => setEditing(true)}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setTitleDraft(note.title);
              setEditing(false);
              e.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="ad-icon-btn ad-note-toggle"
          aria-expanded={!note.collapsed}
          aria-label={note.collapsed ? (fr ? "Déplier la note" : "Expand note") : (fr ? "Replier la note" : "Collapse note")}
          onClick={() => dispatch({ type: "update_note", noteId: note.id, collapsed: !note.collapsed })}
        >
          <ChevronDown size={15} className="ad-note-chevron" data-collapsed={note.collapsed} aria-hidden="true" />
        </button>
      </div>

      <div className="forma-liquid-expand" data-open={!note.collapsed} aria-hidden={note.collapsed} inert={note.collapsed}>
        <div className="forma-liquid-inner">
          <textarea
            className="ad-note-body"
            value={bodyDraft}
            aria-label={fr ? "Contenu de la note" : "Note content"}
            placeholder={fr ? "Écrire une note…" : "Write a note…"}
            onFocus={() => setEditing(true)}
            onChange={(e) => setBodyDraft(e.target.value)}
            onBlur={commitDraft}
          />

          {(linkedEvent || linkedTask) && (
            <div className="ad-task-pills" style={{ marginTop: 6 }}>
              {linkedEvent && (
                <button
                  type="button"
                  className="ad-pill"
                  data-linked="true"
                  onClick={() => focusTarget(`[data-entity-block="${linkedEvent.id}"]`)}
                >
                  {clock(linkedEvent.startMin)} · {linkedEvent.title}
                </button>
              )}
              {linkedTask && (
                <button
                  type="button"
                  className="ad-pill"
                  data-linked="true"
                  onClick={() => focusTarget(`[data-entity-task="${linkedTask.id}"]`)}
                >
                  {linkedTask.status === "done" ? "✓ " : ""}{linkedTask.title}
                </button>
              )}
            </div>
          )}

          <div className="ad-note-tools">
            {!linkedTask && (
              <button type="button" className="ad-pill" onClick={toTask}>
                {fr ? "→ Tâche" : "→ Task"}
              </button>
            )}
            {!linkedEvent && (
              <button type="button" className="ad-pill" onClick={toSchedule}>
                {fr ? "→ Planifier" : "→ Schedule"}
              </button>
            )}
            {!note.inNotebook && (
              <button type="button" className="ad-pill" onClick={toNotebook}>
                {fr ? "→ Carnet" : "→ Notebook"}
              </button>
            )}
            <button
              type="button"
              className="ad-icon-btn"
              style={{ marginLeft: "auto" }}
              aria-label={fr ? `Supprimer la note ${note.title}` : `Delete note ${note.title}`}
              onClick={removeNote}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
