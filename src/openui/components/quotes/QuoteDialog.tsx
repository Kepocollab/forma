import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { moneySymbols, parseCentsStrict, type ParsedQuoteOffer } from "@/context/impact/quotesMath";
import { quoteDraft, readDraft } from "@/context/impact/quoteReply";
import type { QuoteModel } from "@/context/impact/quoteModel";

function Shell({ title, fr, children, close }: { title: string; fr: boolean; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={dialog} className="fq-dialog" aria-label={title} onCancel={close}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const r = event.currentTarget.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
    }}>
    <div className="fq-line"><h3>{title}</h3>
      <button type="button" className="fq-btn fq-icon" aria-label={fr ? "Fermer" : "Close"} onClick={close}><X size={16} /></button>
    </div>
    {children}
  </dialog>;
}

export function CopyText({ label, text, disabled, fr, primary = false }: {
  label: string; text: string; disabled?: boolean; fr: boolean; primary?: boolean;
}) {
  const [status, set] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => set("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  return <button type="button" className={`fq-btn forma-press${primary ? " fq-main" : ""}`} disabled={disabled || !text.trim()}
    onClick={async () => {
      try { await navigator.clipboard.writeText(text); set("copied"); } catch { set("failed"); }
    }}>
    {status === "copied" ? <Check size={14} /> : <Copy size={14} />}
    <span aria-live="polite">{status === "copied" ? fr ? "Copié" : "Copied" : status === "failed" ? fr ? "Copie impossible" : "Copy failed" : label}</span>
  </button>;
}

export function QuoteDraftDialog({ model, vendor, close, save }: {
  model: QuoteModel; vendor?: string; close: () => void; save: (text: string) => void;
}) {
  const fr = model.book.lang === "fr";
  const current = quoteDraft(model, vendor);
  const draft = readDraft(model.reply, current);
  const [backup, setBackup] = useState("");
  return <Shell title={fr ? `Brouillon pour ${draft.vendor}` : `Draft for ${draft.vendor}`} fr={fr} close={close}>
    {draft.stale && <div className="fq-warning" role="status">
      <span>{fr ? "Les conditions ont changé. Ton texte est conservé." : "Terms changed. Your edits are safe."}</span>
      {current && <button className="fq-btn" type="button" onClick={() => { setBackup(model.reply); save(JSON.stringify(current)); }}>
        {fr ? `Actualiser pour ${current.vendor}` : `Update for ${current.vendor}`}
      </button>}
    </div>}
    <textarea aria-label={fr ? "Ma réponse" : "My reply"} data-testid="quote-reply-text" maxLength={8000} rows={5}
      value={draft.text} onChange={(e) => save(JSON.stringify({ key: draft.key, vendor: draft.vendor, text: e.target.value, edited: true }))} />
    <div className="fq-line">
      {backup ? <button className="fq-btn" type="button" onClick={() => { save(backup); setBackup(""); }}>{fr ? "Restaurer mon texte" : "Restore edits"}</button>
        : <small>{fr ? "Brouillon local · Aucun envoi" : "Local draft · Nothing sent"}</small>}
      <CopyText label={fr ? "Copier le texte" : "Copy text"} text={draft.text} disabled={draft.stale} fr={fr} primary />
    </div>
  </Shell>;
}

export function OfferEditDialog({ model, offer, close, save }: {
  model: QuoteModel; offer?: ParsedQuoteOffer; close: () => void; save: (changes: Record<string, number>, name?: string) => boolean;
}) {
  const fr = model.book.lang === "fr";
  const [error, setError] = useState("");
  const index = offer?.rowIndex ?? model.table.offers.length;
  const fields = model.book.columns.map((c, i) => {
    const cents = offer?.cells[i]?.cents;
    return { name: `$q${index}_${i}`, label: c.header,
      value: cents == null ? "" : String(cents / 100).replace(".", fr ? "," : ".") };
  });
  const leadKey = `$lead${index}`;
  fields.push({ name: leadKey, label: fr ? "Réception en jours" : "Arrival in days", value: String(offer?.deliveryDays ?? "") });
  const title = offer ? fr ? `Corriger · ${offer.name}` : `Edit · ${offer.name}` : fr ? "Ajouter une offre" : "Add offer";
  return <Shell title={title} fr={fr} close={close}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const changes: Record<string, number> = {};
      for (const field of fields) {
        const raw = String(form.get(field.name) ?? "").trim();
        if (raw === field.value) continue;
        const value = field.name === leadKey ? /^\d{1,4}$/.test(raw) ? Number(raw) : null : parseCentsStrict(raw);
        if (!raw) changes[field.name] = -1;
        else if (value === null || value < 0 || moneySymbols(raw).some(unit => unit !== model.book.currency)) {
          setError(fr ? "Vérifiez les montants, la devise et les jours entiers." : "Check amounts, currency and whole days.");
          return;
        }
        else changes[field.name] = value;
      }
      if ((!offer || Object.keys(changes).length) && !save(changes, offer ? undefined : String(form.get("vendor") ?? ""))) {
        setError(fr ? "Vérifiez le montant et indiquez un nom distinct." : "Check the amount and use a unique name.");
        return;
      }
      close();
    }}>
      {!offer && <label className="fq-line">{fr ? "Prestataire" : "Supplier"}
        <input name="vendor" required maxLength={70} placeholder={fr ? "Nom" : "Name"}/>
      </label>}
      {fields.map((field) => <label key={field.name} className="fq-line">
        {field.label}
        <input name={field.name} defaultValue={field.value} inputMode={field.name === leadKey ? "numeric" : "decimal"} maxLength={16}
          placeholder={fr ? "Inconnu" : "Unknown"}/>
      </label>)}
      {error && <span role="alert">{error}</span>}
      <div className="fq-line"><small>{!offer ? fr ? "Saisie sur cet appareil" : "Entered locally" : fr ? "La source reste intacte" : "Source unchanged"}</small>
        <button type="submit" className="fq-btn fq-main">{offer ? fr ? "Enregistrer" : "Save" : fr ? "Ajouter" : "Add"}</button>
      </div>
    </form>
  </Shell>;
}
