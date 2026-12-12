import { defineComponent, defineFunction, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "@/openui/patchHighlight";
import { EvidenceMeasure } from "./EvidenceMeasure";
import { compareGrid, newMeasure, readGrid, type Grid, type Measure } from "./evidenceMath";
import { evidenceSummary, evidenceText } from "./evidenceText";

const fields = { names: z.array(z.string()), purpose: z.string(), lang: z.enum(["en", "fr"]) };

export const EvidenceSummary = defineFunction({
  name: "EvidenceSummary",
  description: "Live summary from the same four arguments as EvidenceGrid. Use inside @CopySummary for that grid.",
  params: z.object({ ...fields, evidence: z.string() }),
  returns: z.string(),
  fn: ({ names, purpose, lang, evidence }) => {
    const grid = readGrid(names, purpose, lang, evidence);
    return evidenceSummary(grid, compareGrid(grid, lang), lang, purpose);
  },
});

export const EvidenceGrid = defineComponent({
  name: "EvidenceGrid",
  description: "Compare named options when measurements are missing. Provide names, purpose or an empty string, language, and $evidence initialized to an empty string. Users enter actual values, constraints and priorities. Never invent scores.",
  props: z.object({ ...fields, evidence: reactive(z.string()) }),
  component: ({ props, bindSource }) => {
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const field = useStateField("evidence", props.evidence);
    const [undo, setUndo] = useState<Grid | null>(null);
    const [editing, setEditing] = useState<number | null>(null);
    const names = Array.isArray(props.names) ? props.names.filter(name => typeof name === "string" && name.trim()) : [];
    if (names.length < 2) return null;
    const lang = props.lang === "fr" ? "fr" : "en";
    const fr = lang === "fr";
    const purpose = typeof props.purpose === "string" ? props.purpose : "";
    const grid = readGrid(names, purpose, lang, field.value);
    const { rows, priority } = grid;
    const result = compareGrid(grid, lang);
    const { title, detail } = evidenceText(grid, result, lang);
    const readOnly = Boolean(host?.readOnly);
    function save(nextRows: Measure[], nextPriority = priority) {
      if (readOnly || streaming) return;
      field.setValue(JSON.stringify({ names, rows: nextRows, priority: nextPriority }));
      setUndo(null);
    }
    function addMeasure() {
      const firstIsPrice = rows.some(row => /price|cost|prix|coût/i.test(row.label));
      const label = firstIsPrice ? "" : fr ? "Prix" : "Price";
      setEditing(rows.length);
      save([...rows, newMeasure(label, fr && label ? "€" : "", names.length)]);
    }
    function removeMeasure(index: number) {
      const next = rows.filter((_, i) => i !== index);
      save(next, priority === null || priority === index || next.length === 1 ? null : priority - Number(index < priority));
      setUndo(grid);
      setEditing(null);
    }

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} data-testid="forma-evidence-grid"
        data-evidence-status={result.status} className={`forma-evidence forma-reveal ${patchClass(isPatched, pulseKey)}`}>
        <div className="ev-answer" aria-live="polite" aria-atomic="true">
          {purpose && <span className="ev-use">{purpose}</span>}
          <h3 key={`${result.status}:${title}`} className="forma-mask-roll">{title}</h3>
          <p>{detail}</p>
        </div>
        <fieldset disabled={readOnly || streaming}>
          {rows.map((row, i) => (
            <EvidenceMeasure key={i} names={names} row={row} index={i} lang={lang}
              result={result} readOnly={readOnly} priority={priority === i}
              onChange={next => save(rows.map((item, j) => i === j ? next : item))}
              onPrioritize={() => save(rows, priority === i ? null : i)}
              onRemove={() => removeMeasure(i)} focusLabel={editing === i} onFocused={() => setEditing(null)} />
          ))}
          {!readOnly && (
            <div className="ev-actions">
              {rows.length < 8 && (
                <button type="button" className="forma-press" onClick={addMeasure}>
                  <Plus size={16} aria-hidden />{fr ? "Ajouter un critère" : "Add measure"}
                </button>
              )}
              {undo && (
                <button type="button" className="forma-press" onClick={() => save(undo.rows, undo.priority)}>
                  <RotateCcw size={14} aria-hidden />{fr ? "Annuler la suppression" : "Undo removal"}
                </button>
              )}
            </div>
          )}
        </fieldset>
      </section>
    );
  },
});
