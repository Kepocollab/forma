import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import { readTabDraft, setTabDraft } from "@/engine/tabDraft";
import { moneySymbols, parseCentsStrict } from "@/context/impact/quotesMath";

const fresh = () => ({ name: "", amount: "", days: "" });
const offersDraft = z.object({
  values: z.array(z.object({ name: z.string(), amount: z.string(), days: z.string() })).min(2).max(12),
  unit: z.string().max(3), days: z.string().max(4),
});

export function EnterQuotes({ fr, compare, cancel }: {
  fr: boolean; compare: (csv: string, goal: string) => void; cancel: () => void;
}) {
  const [draft] = useState(() => readTabDraft("home", "quotes", offersDraft));
  const [values, setValues] = useState(draft?.values ?? [fresh(), fresh()]);
  const [unit, setUnit] = useState(draft?.unit ?? (fr ? "€" : "$"));
  const [days, setDays] = useState(draft?.days ?? "");
  const [error, setError] = useState("");
  const filled = days || values.some(row => row.name || row.amount || row.days);
  useEffect(() => {
    setTabDraft("home", "quotes", filled ? { values, unit, days } : null);
  }, [days, filled, unit, values]);
  const cols = [fr ? "Prestataire" : "Supplier", fr ? "Total livré" : "Total incl. delivery", fr ? "Délai (j)" : "Days"];
  const fields = ["name", "amount", "days"] as const;
  const cell = (s: string) => `"${s.trim().replaceAll('"','""')}"`;
  const submit = () => {
    const rows = values.filter(v => v.name.trim() || v.amount.trim() || v.days);
    const names = new Set(rows.map(v => v.name.trim().toLowerCase()));
    if (rows.length < 2 || names.size < rows.length || names.has("")) {
      setError(fr ? "Donne un nom différent à chaque offre." : "Give each offer a distinct name.");
      return;
    }
    const invalid = rows.some(v => (parseCentsStrict(v.amount) ?? -1) < 0 ||
      moneySymbols(v.amount).some(m => m !== unit) || (v.days && !/^\d{1,4}$/.test(v.days)));
    if (invalid || (days && !/^\d{1,4}$/.test(days))) {
      setError(fr ? "Vérifie les montants, la devise et les jours entiers." : "Check amounts, currency and whole days.");
      return;
    }
    const fields = [cols[0]!, `${fr ? "Total livraison comprise" : "Total incl delivery"} ${unit}`, fr ? "Délai jours" : "Arrival days"];
    const csv = [fields, ...rows.map(v => [v.name, v.amount, v.days])].map(row => row.map(cell).join(";")).join("\n");
    compare(csv, (fr ? "Comparer les devis" : "Compare quotes") + (days ? fr ? ` sous ${days} jours` : ` within ${days} days` : ""));
  };
  return <form className="fs-entry" data-testid="manual-quotes" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <div className="fs-entry-head">
      <strong>{fr ? "Saisir les offres" : "Enter offers"}</strong>
      <select value={unit} aria-label={fr ? "Devise" : "Currency"} onChange={(e) => setUnit(e.target.value)}>
        {["€", "$", "£"].map(symbol => <option key={symbol}>{symbol}</option>)}
      </select>
      <button type="button" className="fs-icon" onClick={cancel} aria-label={fr ? "Fermer" : "Close"}><X size={16}/></button>
    </div>
    <div className="fs-row">{cols.map(label => <span key={label}>{label}</span>)}</div>
    {values.map((row, i) => <div key={i} className="fs-row">
      {fields.map((key, column) => <input key={key} type="text" inputMode={column === 1 ? "decimal" : column === 2 ? "numeric" : "text"}
        data-testid={`quote-${key}-${i}`} autoFocus={!i && column === 0} maxLength={column === 0 ? 70 : column === 1 ? 14 : 4}
        aria-label={`${cols[column]} ${i + 1}`} value={row[key]} placeholder={column ? "—" : fr ? "Nom" : "Name"}
        onChange={e => { setError(""); setValues(values.map((v, index) => i === index ? { ...v, [key]: e.target.value } : v)); }}/>)}
      {i >= 2 && <button className="fs-icon" type="button" aria-label={fr ? "Retirer" : "Remove"}
        onClick={() => setValues(values.filter((_v, index) => index !== i))}><X size={14}/></button>}
    </div>)}
    {values.length < 12 && <button className="fs-new" type="button" onClick={() => setValues([...values, fresh()])}>
      <Plus size={14}/>{fr ? "Ajouter une offre" : "Add offer"}
    </button>}
    {error && <p role="alert">{error}</p>}
    {draft && filled && <button className="fs-new" type="button" onClick={() => {
      setValues([fresh(), fresh()]); setDays(""); setError("");
    }}>{fr ? "Effacer le brouillon" : "Clear draft"}</button>}
    <div className="fs-entry-end">
      <label>{fr ? "Jours maximum" : "Maximum days"} <input aria-label={fr ? "Jours maximum" : "Maximum days"}
        inputMode="numeric" maxLength={4} value={days} placeholder="—" onChange={e => setDays(e.target.value)}/></label>
      <button type="submit" className="fs-primary forma-press">{fr ? "Comparer" : "Compare"}</button>
    </div>
  </form>;
}
