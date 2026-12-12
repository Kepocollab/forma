import { useState } from "react";
import { getChromeCopy } from "./chromeCopy";
import type { ContextLang } from "@/context/types";
import { MAX_DECISION_NOTE_CHARS } from "@/engine/workspaceStore";

/** A private note can be reviewed and cleared without changing the decision. */
export function DecisionNoteBar({ note, onSave, lang = "en" }: {
  note: string; onSave: (note: string) => void; lang?: ContextLang;
}) {
  const [draft, setDraft] = useState(note);
  const copy = getChromeCopy(lang);
  return <form className="fs-write" onSubmit={(event) => {
    event.preventDefault();
    onSave(draft);
  }}>
    <textarea autoFocus aria-label={lang === "fr" ? "Note" : "Decision note"} rows={4} value={draft}
      maxLength={MAX_DECISION_NOTE_CHARS} placeholder={copy.notePlaceholder} onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSave(draft); }
      }}/>
    <div><small>{draft.length}/{MAX_DECISION_NOTE_CHARS}</small><button type="submit" className="fs-primary">{copy.save}</button></div>
  </form>;
}
