import { Plus, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import { AtelierSelect } from "./AtelierSelect";
import { readTabDraft, setTabDraft } from "@/engine/tabDraft";
import { hasOffer, quoteEntryIssues, type QuoteRow } from "./quoteEntry";
import "./quoteEntry.css";

const CURRENCIES = ["€", "$", "£"].map((symbol) => ({ value: symbol, label: symbol }));

const fresh = (): QuoteRow => ({ name: "", amount: "", days: "" });
const offersDraft = z.object({
  values: z.array(z.object({ name: z.string(), amount: z.string(), days: z.string() })).min(2).max(12),
  unit: z.string().max(3), days: z.string().max(4),
});
const fields = ["name", "amount", "days"] as const;
const cell = (s: string) => `"${s.trim().replaceAll('"','""')}"`;

export function EnterQuotes({ fr, compare, cancel }: {
  fr: boolean; compare: (csv: string, goal: string) => void; cancel: () => void;
}) {
  const [draft] = useState(() => readTabDraft("home", "quotes", offersDraft));
  const [values, setValues] = useState(draft?.values ?? [fresh(), fresh()]);
  // React row identity is local to this editor; neither drafts nor CSV gain extra fields.
  const [keys, setKeys] = useState(() => values.map((_, i) => i));
  const nextKey = useRef(keys.length);
  const [unit, setUnit] = useState(draft?.unit ?? (fr ? "€" : "$"));
  const [days, setDays] = useState(draft?.days ?? "");
  const form = useRef<HTMLFormElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const prefix = useId();
  const [reported, setReported] = useState<string[]>([]);
  const issues = reported.length ? quoteEntryIssues(values, unit, days, fr) : null;
  const filled = days || values.some(row => row.name || row.amount || row.days);
  useEffect(() => {
    setTabDraft("home", "quotes", filled ? { values, unit, days } : null);
  }, [days, filled, unit, values]);

  useLayoutEffect(() => {
    const name = pendingFocus.current;
    if (!name) return;
    pendingFocus.current = null;
    const target = form.current?.elements.namedItem(name);
    if (target instanceof HTMLInputElement) {
      target.focus({ preventScroll: true });
      target.closest(".qe-field")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [values, reported]);

  const cols = [fr ? "Prestataire" : "Supplier", fr ? "Total livré" : "Total incl. delivery", fr ? "Délai (j)" : "Days"];
  const maximum = fr ? "Jours maximum" : "Maximum days";
  function feedback(name: string) {
    const message = reported.includes(name) && issues?.get(name);
    const id = `${prefix}-error-${name}`;
    return {
      input: { name, "aria-invalid": message ? true : undefined, "aria-describedby": message ? id : undefined },
      error: message && <p id={id} role={name === reported[0] ? "alert" : undefined}>{message}</p>,
    };
  }
  const maxFeedback = feedback("limit");
  const submit = () => {
    const errors = [...quoteEntryIssues(values, unit, days, fr).keys()];
    setReported(errors);
    if (errors.length) {
      pendingFocus.current = errors[0]!;
      return;
    }
    const rows = values.filter(hasOffer);
    const headers = [cols[0]!, `${fr ? "Total livraison comprise" : "Total incl delivery"} ${unit}`, fr ? "Délai jours" : "Arrival days"];
    const csv = [headers, ...rows.map(v => [v.name, v.amount, v.days])].map(row => row.map(cell).join(";")).join("\n");
    compare(csv, (fr ? "Comparer les devis" : "Compare quotes") + (days ? fr ? ` sous ${days} jours` : ` within ${days} days` : ""));
  };
  function add() {
    pendingFocus.current = `name-${values.length}`;
    setKeys([...keys, nextKey.current++]);
    setValues([...values, fresh()]);
  }
  function remove(i: number) {
    pendingFocus.current = `name-${Math.min(i, values.length - 2)}`;
    setKeys(keys.filter((_, n) => n !== i));
    setValues(values.filter((_, n) => n !== i));
    setReported([]);
  }
  return <form ref={form} className="fs-entry qe-editor" data-testid="manual-quotes"
    onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <div className="fs-entry-head">
      <span className="inline-flex items-center gap-2">
        <span className="text-[13px] text-[var(--fg-muted)]">{fr ? "Devise" : "Currency"}</span>
        <AtelierSelect testId="quote-currency" align="end" value={unit} options={CURRENCIES}
          ariaLabel={fr ? "Devise" : "Currency"} className="w-[84px]" onChange={setUnit} />
      </span>
      <button type="button" className="fs-icon" onClick={cancel} aria-label={fr ? "Fermer" : "Close"}><X size={16}/></button>
    </div>
    <div className="fs-row qe-head" aria-hidden="true">{cols.map(label => <span key={label}>{label}</span>)}</div>
    {values.map((row, i) => <div key={keys[i]} className="fs-row qe-offer" role="group"
      aria-label={fr ? `Offre ${i + 1}` : `Offer ${i + 1}`}>
      {fields.map((key, column) => {
        const name = `${key}-${i}`;
        const { input, error } = feedback(name);
        const label = `${cols[column]} ${i + 1}`;
        return <div key={key} className={`qe-field qe-${key}`}>
          <label>
            <span>{key === "name" ? label : cols[column]}</span>
            <input {...input} type="text" inputMode={column === 1 ? "decimal" : column === 2 ? "numeric" : "text"}
              data-testid={`quote-${name}`} autoFocus={!i && column === 0} maxLength={column === 0 ? 70 : column === 1 ? 14 : 4}
              aria-label={label} value={row[key]} placeholder={column ? "—" : fr ? "Nom" : "Name"}
              onChange={e => setValues(values.map((v, index) => i === index ? { ...v, [key]: e.target.value } : v))}/>
          </label>
          {error}
        </div>;
      })}
      {i >= 2 && <button className="fs-icon" type="button"
        aria-label={fr ? `Retirer l’offre ${i + 1}` : `Remove offer ${i + 1}`} onClick={() => remove(i)}><X size={16}/></button>}
    </div>)}
    {values.length < 12 && <button className="fs-new" type="button" onClick={add}>
      <Plus size={14}/>{fr ? "Ajouter une offre" : "Add offer"}
    </button>}
    {draft && filled && <button className="fs-new" type="button" onClick={() => {
      pendingFocus.current = "name-0";
      setValues([fresh(), fresh()]); setKeys(keys.slice(0, 2)); setDays(""); setReported([]);
    }}>{fr ? "Effacer le brouillon" : "Clear draft"}</button>}
    <div className="fs-entry-end">
      <div className="qe-field">
        <label>{maximum} <input {...maxFeedback.input} aria-label={maximum}
          inputMode="numeric" maxLength={4} value={days} placeholder="—" onChange={e => setDays(e.target.value)}/></label>
        {maxFeedback.error}
      </div>
      <button type="submit" className="fs-primary forma-press">{fr ? "Comparer" : "Compare"}</button>
    </div>
  </form>;
}
