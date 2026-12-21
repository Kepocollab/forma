/* Inline add-dish composer & Copy->Check utility footer for BillSplit. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy } from "lucide-react";
import { parseNum, shake } from "../cadre/outilKit";

interface BillAddItemRowProps {
  readonly fr: boolean;
  readonly readOnly: boolean;
  readonly onAddItem: (name: string, price: number) => void;
}

export function BillAddItemRow({ fr, readOnly, onAddItem }: BillAddItemRowProps) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const nameRef = useRef<HTMLInputElement | null>(null);
  const priceRef = useRef<HTMLInputElement | null>(null);
  const nameBeforeRef = useRef("");
  const priceBeforeRef = useRef("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const cleanName = name.trim().slice(0, 40);
    const parsedPrice = parseNum(price);
    if (!cleanName) { shake(nameRef.current); return; }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) { shake(priceRef.current); return; }
    onAddItem(cleanName, Math.round(parsedPrice * 100) / 100);
    setName("");
    setPrice("");
    nameBeforeRef.current = "";
    priceBeforeRef.current = "";
    nameRef.current?.focus();
  };

  if (readOnly) return null;
  return (
    <form className="outil-inline-add" data-no-drag="" data-testid="bill-add-item" onSubmit={submit}>
      <input
        ref={nameRef}
        type="text"
        className="outil-inline-in"
        value={name}
        maxLength={40}
        placeholder={fr ? "Ajouter un plat…" : "Add item…"}
        aria-label={fr ? "Nouveau plat" : "New item"}
        onFocus={() => { nameBeforeRef.current = name; }}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setName(nameBeforeRef.current);
            e.currentTarget.blur();
          }
        }}
      />
      <input
        ref={priceRef}
        type="text"
        inputMode="decimal"
        className="num outil-inline-in outil-inline-num"
        value={price}
        placeholder={fr ? "0,00 €" : "0.00"}
        aria-label={fr ? "Prix du nouveau plat" : "New item price"}
        onFocus={() => { priceBeforeRef.current = price; }}
        onChange={(e) => setPrice(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setPrice(priceBeforeRef.current);
            e.currentTarget.blur();
          }
        }}
      />
      <button type="submit" className="outil-inline-btn" aria-label={fr ? "Ajouter" : "Add"}>+</button>
    </form>
  );
}

export function BillUtilityFooter({
  fr, readOnly, advancesOpen = false, onToggleAdvances, onCopy, onReset,
}: {
  readonly fr: boolean;
  readonly readOnly: boolean;
  readonly advancesOpen?: boolean;
  readonly onToggleAdvances?: () => void;
  readonly onCopy: () => void;
  readonly onReset: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);

  useEffect(() => () => { window.clearTimeout(timerRef.current); }, []);

  const handleCopy = () => {
    onCopy();
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="outil-util-foot" data-no-drag="">
      {!readOnly && onToggleAdvances ? (
        <button
          type="button"
          className="outil-util-btn"
          data-testid="bill-toggle-advances"
          aria-pressed={advancesOpen}
          onClick={onToggleAdvances}
        >
          {fr ? "Avances" : "Advances"}
        </button>
      ) : null}
      <button
        type="button"
        className="outil-util-btn"
        data-testid="bill-copy-summary"
        data-copied={copied ? "true" : "false"}
        onClick={handleCopy}
      >
        <span className="forma-copy-icon" aria-hidden="true">
          <Copy size={12} strokeWidth={1.85} className="forma-copy-glyph" aria-hidden="true" />
          <Check size={12} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
        </span>
        <span className="forma-label-swap">
          <span className="forma-label-swap-idle" aria-hidden={copied || undefined}>
            {fr ? "Copier le résumé" : "Copy summary"}
          </span>
          <span className="forma-label-swap-active" aria-hidden={!copied || undefined}>
            {fr ? "Copié" : "Copied"}
          </span>
        </span>
      </button>
      {!readOnly ? (
        <button type="button" className="outil-util-btn" data-testid="bill-reset" onClick={onReset}>
          {fr ? "Réinitialiser" : "Reset"}
        </button>
      ) : null}
    </div>
  );
}
