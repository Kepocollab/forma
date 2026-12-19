/* Inline add composer & quiet utility footer for SubDial. */
import "@/styles/outils-bill-edit.css";
import { useRef, useState, type FormEvent } from "react";
import { parseNum, shake } from "../cadre/outilKit";

interface SubDialFooterProps {
  readonly fr: boolean;
  readonly readOnly: boolean;
  readonly onAdd: (name: string, price: number) => void;
  readonly onCopy: () => void;
  readonly onReset: () => void;
}

export function SubDialFooter({ fr, readOnly, onAdd, onCopy, onReset }: SubDialFooterProps) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const nameRef = useRef<HTMLInputElement | null>(null);
  const priceRef = useRef<HTMLInputElement | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const cleanName = name.trim().slice(0, 32);
    const parsedPrice = parseNum(price);
    if (!cleanName) { shake(nameRef.current); return; }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) { shake(priceRef.current); return; }
    onAdd(cleanName, Math.round(parsedPrice * 100) / 100);
    setName("");
    setPrice("");
    nameRef.current?.focus();
  };

  return (
    <>
      {!readOnly ? (
        <form className="outil-inline-add" data-no-drag="" data-testid="sub-add-form" onSubmit={submit}>
          <input
            ref={nameRef}
            type="text"
            className="outil-inline-in"
            value={name}
            maxLength={32}
            placeholder={fr ? "Ajouter un abonnement…" : "Add subscription…"}
            aria-label={fr ? "Nom de l'abonnement" : "Subscription name"}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setName(""); setPrice(""); e.currentTarget.blur(); } }}
          />
          <input
            ref={priceRef}
            type="text"
            inputMode="decimal"
            className="num outil-inline-in outil-inline-num"
            value={price}
            placeholder={fr ? "0,00 €" : "0.00"}
            aria-label={fr ? "Prix mensuel" : "Monthly price"}
            onChange={(e) => setPrice(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setName(""); setPrice(""); e.currentTarget.blur(); } }}
          />
          <button type="submit" className="outil-inline-btn" aria-label={fr ? "Ajouter" : "Add"}>+</button>
        </form>
      ) : null}
      <div className="outil-util-foot" data-no-drag="">
        <button type="button" className="outil-util-btn" data-testid="sub-copy-summary" onClick={onCopy}>
          {fr ? "Copier" : "Copy"}
        </button>
        {!readOnly ? (
          <button type="button" className="outil-util-btn" data-testid="sub-reset" onClick={onReset}>
            {fr ? "Réinitialiser" : "Reset"}
          </button>
        ) : null}
      </div>
    </>
  );
}
