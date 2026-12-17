import { ArrowDown, ArrowUp, Star, X } from "lucide-react";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { measureValue, type Decision, type EvidenceLanguage, type Measure } from "./evidenceMath";
import { rowTitle } from "./evidenceText";

interface Props {
  names: string[];
  row: Measure;
  index: number;
  result: Decision;
  lang: EvidenceLanguage;
  priority: boolean;
  readOnly: boolean;
  focusLabel: boolean;
  onFocused: () => void;
  onChange: (measure: Measure) => void;
  onRemove: () => void;
  onPrioritize: () => void;
}

function advance(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  const inputs = Array.from(event.currentTarget.closest("fieldset")?.querySelectorAll<HTMLInputElement>("[data-measure-entry]") ?? []);
  const next = inputs[inputs.indexOf(event.currentTarget) + 1];
  if (next) { next.focus(); next.select(); }
  else event.currentTarget.blur();
}

export function EvidenceMeasure({
  names, row, index, result, lang, priority, readOnly, focusLabel, onFocused, onChange, onRemove, onPrioritize,
}: Props) {
  const titleRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!focusLabel) return;
    titleRef.current?.focus();
    titleRef.current?.select();
    onFocused();
  }, [focusLabel, onFocused]);
  const fr = lang === "fr";
  const label = rowTitle(row.label, index, lang);
  const measured = result.rows[index]!;
  const lower = row.goal === "min";
  const Arrow = lower ? ArrowDown : ArrowUp;
  const direction = lower ? fr ? "Le plus bas" : "Lower wins" : fr ? "Le plus haut" : "Higher wins";
  const invalidLimit = Boolean(row.limit.trim()) && measured.limit === null;
  const multi = result.rows.length > 1;
  const nameLabel = `${fr ? "Nom du critère" : "Measure name"} ${index + 1}`;
  function update(patch: Partial<Measure>) { onChange({ ...row, ...patch }); }
  function changeValues(start: number, entries: string[]) {
    const values = row.values.slice();
    values.splice(start, entries.length, ...entries);
    update({ values });
  }
  return (
    <section className="ev-measure" aria-label={label}>
      <div className="ev-settings">
        <label className="ev-name">
          <input ref={titleRef} aria-label={nameLabel} maxLength={80}
            className={readOnly ? undefined : "border-b border-transparent transition-colors duration-150 hover:border-[var(--line-strong)] focus:border-[var(--focus-ring-edge)]"}
            value={row.label} placeholder={fr ? "Nom du critère" : "Measure name"}
            onChange={event => update({ label: event.target.value })} />
        </label>
        <div className="ev-tuning">
          <input className="ev-unit" aria-label={`${fr ? "Unité" : "Unit"} · ${label}`} maxLength={16}
            value={row.unit} placeholder={fr ? "Unité" : "Unit"} onChange={event => update({ unit: event.target.value })} />
          <button type="button" className="forma-press" aria-label={`${label} · ${direction}`}
            onClick={() => update({ goal: lower ? "max" : "min" })}>
            <Arrow size={14} aria-hidden />{direction}
          </button>
          {(!readOnly || row.limit) && (
            <label className="ev-limit">
              <span aria-hidden>{lower ? "≤" : "≥"}</span>
              <input aria-label={`${fr ? "Limite" : "Limit"} · ${label}`} inputMode="decimal" maxLength={24}
                placeholder={lower ? "Max" : "Min"} value={row.limit} aria-invalid={invalidLimit}
                onChange={event => update({ limit: event.target.value })} />
            </label>
          )}
        </div>
        {multi && (
          <div className="ev-adjust">
            <button type="button" aria-label={`${fr ? "Priorité" : "Priority"} · ${label}`}
              aria-pressed={priority} onClick={onPrioritize} className="forma-press">
              <Star size={15} aria-hidden fill={priority ? "currentColor" : "none"}/>
              {fr ? "Priorité" : "Priority"}
            </button>
            {!readOnly && (
              <button type="button" aria-label={`${fr ? "Retirer" : "Remove"} · ${label}`}
                onClick={onRemove} className="forma-press">
                <X size={15} aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>
      <div className="ev-options" data-count={names.length}>
        {names.map((name, i) => {
          const value = row.values[i] ?? "";
          const n = measured.values[i];
          const failed = measured.failures[i];
          const invalid = Boolean(value.trim()) && n == null;
          const leading = result.leaders.includes(i);
          const span = measured.max - measured.min || 1;
          const fraction = (n ?? 0) / span;
          return (
            <label key={name} data-candidate-id={name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}
              data-leading={leading} data-excluded={failed} className="ev-cell">
              <span className="ev-candidate">{name}</span>
              <span className="ev-amount">
                <input aria-label={`${name} · ${label}`} aria-invalid={invalid} inputMode="decimal"
                  data-measure-entry="" autoComplete="off" maxLength={24} placeholder="—" value={value}
                  onKeyDown={advance} onChange={event => changeValues(i, [event.target.value])}
                  onPaste={event => {
                    const values = event.clipboardData.getData("text").trim().split(/[\t\n]/).map(s => s.trim());
                    if (values.length < 2 || values.length + i > names.length ||
                      values.some(v => v.length > 24 || measureValue(v, lang, row.label) === null)) return;
                    event.preventDefault();
                    changeValues(i, values);
                  }} />
                {row.unit && <span>{row.unit}</span>}
              </span>
              {n != null && <span className="ev-track" aria-hidden>
                <span style={{ transform: `translateX(${-100 * measured.min / span}%) scaleX(${fraction})` }} />
              </span>}
              {failed && <span className="ev-failure">{fr ? "Hors limite" : "Outside limit"}</span>}
            </label>
          );
        })}
      </div>
    </section>
  );
}
