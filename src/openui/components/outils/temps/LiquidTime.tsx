/* Affichage liquide des chiffres (slot vertical + fondu optique + masque doux, 0 re-render 60fps). */
import { useEffect, useRef, useState, type JSX } from "react";
import { prefersReduced } from "../cadre/outilKit";

interface DigitSlotProps {
  readonly char: string;
  readonly index: number;
}

function LiquidDigit({ char, index }: DigitSlotProps): JSX.Element {
  const prevRef = useRef(char);
  const [roll, setRoll] = useState<{ from: string; to: string; key: number }>({ from: char, to: char, key: 0 });

  useEffect(() => {
    if (char === prevRef.current) return;
    const from = prevRef.current;
    prevRef.current = char;
    setRoll((cur) => ({ from, to: char, key: cur.key + 1 }));
  }, [char]);

  const displayTo = roll.to === " " ? "\u00A0" : roll.to;
  const displayFrom = roll.from === " " ? "\u00A0" : roll.from;
  const animated = roll.key > 0 && roll.from !== roll.to && roll.from.trim() !== "" && roll.to.trim() !== "";
  return (
    <span className="tm-dslot" data-slot={index}>
      <span className="tm-dghost" aria-hidden="true">{displayTo}</span>
      {animated ? (
        <span key={`out-${roll.key}`} className="tm-dout" aria-hidden="true">{displayFrom}</span>
      ) : null}
      <span key={`in-${roll.key}`} className={animated ? "tm-din" : "tm-dstatic"}>{displayTo}</span>
    </span>
  );
}

export interface LiquidTimeProps {
  readonly text: string;
  readonly running: boolean;
  readonly done: boolean;
}

export function LiquidTime({ text, running, done }: LiquidTimeProps): JSX.Element {
  if (done) {
    return (
      <span
        className="tm-done-lbl"
        style={prefersReduced() ? undefined : { display: "inline-block", animation: "tm-liquid-in 380ms var(--ease-settle) backwards" }}
      >
        {text}
      </span>
    );
  }
  return (
    <span className={`tm-liquid${running ? " is-running" : ""}`} aria-label={text}>
      {Array.from(text).map((ch, i) =>
        ch === ":" ? (
          <span key={`sep-${i}`} className="tm-sep" aria-hidden="true">:</span>
        ) : (
          <LiquidDigit key={`d-${i}`} char={ch} index={i} />
        ),
      )}
    </span>
  );
}
