/* Champ montant interactif : chaque chiffre saisi tombe du ciel en fondu fluide. */
import { useRef, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";

export interface SkyNumberInputProps {
  readonly value: string;
  readonly placeholder?: string;
  readonly suffix?: string;
  readonly ariaLabel: string;
  readonly onChange: (next: string) => void;
  readonly onSubmit: () => void;
  readonly inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function SkyNumberInput({
  value, placeholder = "0", suffix = "€", ariaLabel, onChange, onSubmit, inputRef,
}: SkyNumberInputProps): JSX.Element {
  const localRef = useRef<HTMLInputElement | null>(null);
  const ref = inputRef ?? localRef;
  const chars = Array.from(value);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); const target = e.currentTarget; onSubmit(); target.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); }
  };

  return (
    <span className="sky-in-wrap" data-no-drag="">
      <input
        ref={ref}
        className="sky-in-native num"
        type="text"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          const clean = e.target.value.replace(/[^\d.,]/g, "").slice(0, 7);
          onChange(clean);
        }}
        onKeyDown={onKeyDown}
      />
      <span className="sky-in-mirror num" aria-hidden="true">
        {chars.length === 0 ? (
          <span className="sky-ph">{placeholder}</span>
        ) : (
          chars.map((ch, idx) => (
            <span key={`${idx}-${ch}`} className="sky-ch">{ch}</span>
          ))
        )}
        {suffix ? <span className="sky-suf">{suffix}</span> : null}
      </span>
    </span>
  );
}
