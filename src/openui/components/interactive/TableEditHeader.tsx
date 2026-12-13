import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { peerWarning, useReturningField, useWritingField } from "@/components/dock/useWritingField";
import { MAX_TABLE_CELL, validTableCell, type TableEditIntent, type TableRowWitness } from "./tableLiteralEdits";
import type { TableDraftStatus } from "./tableDraftTarget";
import type { FieldDraft } from "@/components/dock/fieldDesk";
import { tableAnchor, type useTableEditor } from "./tableEditorControl";
import { useTableEditorVisibility } from "./tableEditScroll";

type HeaderProps = { title: string; count: string; fr: boolean; editor: ReturnType<typeof useTableEditor> };

export function TableEditHeader({ title, count, editor }: HeaderProps) {
  const { editorId } = editor;
  return (
    <div className="table-edit-header">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5">
        <h3 id={editorId + "-heading"} tabIndex={-1} className="font-[family-name:var(--font-display)] text-[14px] font-semibold leading-5 tracking-[-0.015em] text-[var(--fg)]">{title}</h3>
        <div className="table-edit-tools">
          <span className="table-edit-count whitespace-nowrap tabular-nums">{count}</span>
        </div>
      </header>
    </div>
  );
}

export function TableEditSlot({ editor, fr }: Pick<HeaderProps, "editor" | "fr">) {
  const { editorId, mounted, editing, status, close, restore, commit } = editor;
  if (!mounted) return null;
  return (
    <div id={editorId} className="table-edit-reveal" data-open={!!editing} inert={!editing}>
      <TableRowEditForm column={mounted.column} returning={mounted.draft} fr={fr} witness={mounted.witness} clue={mounted.clue} rowNumber={mounted.rowNumber}
        status={status} onCancel={close} onRestore={restore} onCommit={commit} />
    </div>
  );
}

type FormProps = {
  column:number; returning?: FieldDraft;
  fr: boolean; witness: TableRowWitness; clue: string; rowNumber: number; status: TableDraftStatus;
  onCancel: () => void; onRestore: () => void; onCommit: (intent: TableEditIntent,column:number) => boolean;
};
function TableRowEditForm({ column, returning, fr, witness, clue, rowNumber, status, onCancel, onRestore, onCommit }: FormProps) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const keepVisible = useTableEditorVisibility(form);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const lastField = useRef(returning?.index ?? column);
  const lastEdit = useRef(lastField.current);
  const resumeFocus = useRef(false);
  const submitting = useRef(false);
  const [draft, setDraft] = useState(() => returning?.values ?? [...witness.cells]);
  const [error, setError] = useState<{ index?: number; message: string } | null>(null);
  const unchanged = draft.every((value, index) => witness.cells[index] === value);
  const {peerChanged}=useReturningField();
  const blocked = peerChanged || status !== "ready";
  const claim = useWritingField(!blocked);
  function connect(node: HTMLInputElement, index: number, name: string) {
    lastField.current = index;
    claim(node, {
      baseline:witness.cells,
      draft: { ...tableAnchor(witness), index, values:draft },
      address: JSON.stringify(["table", witness.table, witness.row, witness.id, index]),
      place: (fr ? "Ligne " : "Row ") + rowNumber, name,
      accept: validTableCell,
      put: value => {
        lastEdit.current = index;
        setError(null);
        setDraft(prev => prev.map((cell, i) => i === index ? value : cell));
      },
    });
  }
  const warning = status === "other" ? fr ? "Une autre ligne est sélectionnée." : "A different row is selected."
    : status === "filtered" ? fr ? "Le filtre masque cette ligne." : "The filter hides this row."
    : fr ? "Le tableau a changé : ce brouillon ne peut plus être enregistré." : "The table changed. This draft cannot be saved.";
  useLayoutEffect(() => {
    inputs.current[lastField.current]?.focus({ preventScroll: true });
    if (!returning) inputs.current[lastField.current]?.select();
    keepVisible();
  }, [keepVisible, returning]);
  useLayoutEffect(() => {
    if (status !== "ready") return;
    if (resumeFocus.current) {
      resumeFocus.current = false;
      inputs.current[lastField.current]?.focus({ preventScroll: true });
    }
    keepVisible();
  }, [keepVisible, status]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || unchanged || blocked || event.currentTarget.querySelector("[data-field-rail] .field-retouch")) return;
    const invalid = draft.findIndex((cell, index) => !validTableCell(cell) || (index === 0 && !cell.trim()));
    if (invalid >= 0) {
      setError({ index: invalid, message: fr ? "Vérifie le texte de cette cellule." : "Check the text in this cell." });
      inputs.current[invalid]?.focus();
      return;
    }
    submitting.current = true;
    const changed=lastEdit.current;
    const target=draft[changed]!==witness.cells[changed] ? changed : draft.findIndex((cell,i)=>cell!==witness.cells[i]);
    if (!onCommit({ witness, cells: draft },target)) {
      submitting.current = false;
      setError({ message: fr ? "L’enregistrement n’a pas abouti. Rien n’a été remplacé." : "Could not save the row. Nothing was replaced." });
    }
  }

  return (
    <form ref={form} className="table-editor" data-testid="table-row-editor" data-target-status={status}
      aria-labelledby={id + "-title"} aria-describedby={id + "-original"}
      onSubmit={submit} onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault(); event.stopPropagation(); onCancel();
      }}>
      <div className="table-editor-heading">
        <h4 id={id + "-title"}>{witness.cells[0]}</h4>
        <p id={id + "-original"} className="table-edit-count">
          {clue ? (fr ? "Avant : " : "Before: ") + clue : fr ? "Ligne " + rowNumber + " à l’ouverture" : "Row " + rowNumber + " when opened"}
        </p>
      </div>
      <div className="table-editor-fields">
        {witness.columns.map((label, index) => (
          <div key={label} className="table-editor-field" data-pickup-row="">
            <label htmlFor={id + "-" + index}>{label}</label>
            <input id={id + "-" + index} name={"cell-" + index} type="text" maxLength={MAX_TABLE_CELL}
              autoComplete="off" readOnly={peerChanged} required={index === 0} value={draft[index] ?? ""}
              aria-invalid={error?.index === index || undefined} aria-describedby={error?.index === index ? id + "-error" : undefined}
              ref={element => { inputs.current[index] = element; }}
              onFocus={event => connect(event.currentTarget, index, label)}
              onChange={event => {
                connect(event.currentTarget, index, label);
                lastEdit.current = index;
                const value = event.target.value;
                setError(null);
                setDraft(prev => prev.map((cell, i) => i === index ? value : cell));
              }} />
            <span data-pickup-seat="" />
          </div>
        ))}
      </div>
      <div role="status" className="table-editor-status">
        {blocked && <>
          <span>{peerChanged ? peerWarning(fr) : warning}</span>
          {!peerChanged && status !== "changed" && <button type="button" className="table-edit-trigger forma-press" data-testid="table-edit-resume"
            onClick={() => { resumeFocus.current = true; onRestore(); }}>
            {fr ? "Reprendre cette ligne" : "Return to this row"}
          </button>}
        </>}
      </div>
      {error && !peerChanged && <p role="alert" id={id + "-error"} className="table-editor-error">{error.message}</p>}
      <div className="table-editor-actions">
        <div data-field-rail="" />
        <button type="button" className="table-edit-trigger forma-press forma-focus-glow" onClick={onCancel}>{fr ? "Annuler" : "Cancel"}</button>
        <button type="submit" className="table-edit-save forma-press forma-focus-glow" disabled={unchanged || blocked}>{fr ? "Enregistrer" : "Save changes"}</button>
      </div>
    </form>
  );
}
