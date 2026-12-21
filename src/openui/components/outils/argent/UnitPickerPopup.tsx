/* Popover Forma ancré pour le choix d'unité dans UnitPriceScale (portail z-index >= 2147482900, RovingPill). */
import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type JSX } from "react";
import { Popup } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { UNITS, type UnitKind } from "./argentLogic";
import { pop } from "../cadre/outilKit";

export interface UnitPickerPopupProps {
  readonly value: UnitKind;
  readonly lang: "fr" | "en";
  readonly disabled: boolean;
  readonly onSelect: (unit: UnitKind) => void;
}

function unitLabel(unit: UnitKind, fr: boolean): string {
  return unit === "pièce" && !fr ? "unit" : unit;
}

export function UnitPickerPopup({ value, lang, disabled, onSelect }: UnitPickerPopupProps): JSX.Element {
  const fr = lang === "fr";
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();
  const roving = useRovingHighlight(".bl-unit-opt");
  const currentLabel = unitLabel(value, fr);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="chip bl-unit"
        disabled={disabled}
        data-u={value}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${fr ? "Changer l'unité" : "Change unit"} (${currentLabel})`}
        onClick={(e) => {
          pop(e.currentTarget, 0.9);
          setOpen((prev) => !prev);
        }}
      >
        <span>{currentLabel}</span>
        {!disabled ? <ChevronDown className="bl-unit-chev" size={12} strokeWidth={2} aria-hidden="true" /> : null}
      </button>

      <Popup
        open={open}
        anchor={triggerRef}
        close={() => setOpen(false)}
        align="end"
        kind="menu"
        id={menuId}
        testId="bl-unit-menu"
        label={fr ? "Choisir une unité" : "Choose a unit"}
      >
        <div
          ref={roving.containerRef}
          className="forma-roving-host bl-unit-menu"
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="bl-unit-pill" />
          {UNITS.map((unit) => {
            const active = unit === value;
            return (
              <button
                key={unit}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className="bl-unit-opt"
                onClick={() => {
                  setOpen(false);
                  if (unit !== value) onSelect(unit);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                <span>{unitLabel(unit, fr)}</span>
                <svg className="bl-unit-mark" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2.2 6.3l2.4 2.3L9.8 3.3" pathLength={1} className={active ? "forma-tick-draw" : "forma-tick"} />
                </svg>
              </button>
            );
          })}
        </div>
      </Popup>
    </>
  );
}
