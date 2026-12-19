/* Calendrier déroulant stylé Forma (portal z-index max, survol liquide, 6 lignes fixes 0 saccade). */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type JSX } from "react";
import { createPortal } from "react-dom";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { clamp } from "./outilKit";

const MONTHS_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"] as const;
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const DAYS_FR = ["L", "M", "M", "J", "V", "S", "D"] as const;
const DAYS_EN = ["M", "T", "W", "T", "F", "S", "S"] as const;

function parseIso(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export interface OutilDatePickerProps {
  readonly open: boolean;
  readonly anchorEl: HTMLElement | null;
  readonly value: string;
  readonly lang: "fr" | "en";
  readonly onSelect: (iso: string) => void;
  readonly onClose: () => void;
}

export function OutilDatePicker({ open, anchorEl, value, lang, onSelect, onClose }: OutilDatePickerProps): JSX.Element | null {
  const present = usePanelPresence(open, 180);
  const roving = useRovingHighlight(".outil-dp-day");
  const popRef = roving.containerRef;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const initial = useMemo(() => parseIso(value), [value]);
  const [view, setView] = useState<{ y: number; m: number; dir: -1 | 0 | 1; seq: number }>(() => ({
    y: initial.getFullYear(), m: initial.getMonth(), dir: 0, seq: 0,
  }));

  useEffect(() => {
    if (!open) return;
    const d = parseIso(value);
    setView((v) => ({ y: d.getFullYear(), m: d.getMonth(), dir: 0, seq: v.seq + 1 }));
  }, [open, value]);

  useEffect(() => {
    if (!open || typeof requestAnimationFrame !== "function") return;
    const id = requestAnimationFrame(() => {
      const pop = popRef.current;
      if (!pop) return;
      const target = pop.querySelector<HTMLElement>(".outil-dp-day.is-sel, .outil-dp-day.is-today, .outil-dp-day:not(.is-out)") ?? pop;
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [open, popRef]);

  const stepMonth = useCallback((delta: -1 | 1) => {
    roving.clear();
    setView((v) => {
      const next = new Date(v.y, v.m + delta, 1, 12);
      return { y: next.getFullYear(), m: next.getMonth(), dir: delta, seq: v.seq + 1 };
    });
  }, [roving]);

  useLayoutEffect(() => {
    const pop = popRef.current;
    if (!open || !pop || !anchorEl || typeof window === "undefined") return;
    const place = () => {
      const a = anchorEl.getBoundingClientRect();
      const pw = pop.offsetWidth || 268;
      const ph = pop.offsetHeight || 292;
      const left = clamp(a.left, 8, Math.max(8, window.innerWidth - pw - 8));
      const below = a.bottom + 8;
      const top = below + ph <= window.innerHeight - 8 ? below : clamp(a.top - ph - 8, 8, Math.max(8, window.innerHeight - ph - 8));
      pop.style.left = `${left.toFixed(1)}px`;
      pop.style.top = `${top.toFixed(1)}px`;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, anchorEl, popRef]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && !popRef.current?.contains(t) && !anchorEl?.contains(t)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      const focusInside = Boolean(popRef.current?.contains(document.activeElement));
      closeRef.current();
      if (focusInside) anchorEl?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey, true); };
  }, [open, anchorEl, popRef]);

  // Fixed 42-cell (6-row) grid -> 0 px vertical jump across all months!
  const cells = useMemo(() => {
    const first = new Date(view.y, view.m, 1, 12);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(view.y, view.m, 1 - offset, 12);
    const todayIso = toIso(new Date());
    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx, 12);
      const iso = toIso(d);
      return { iso, day: d.getDate(), outside: d.getMonth() !== view.m, isToday: iso === todayIso, isSelected: iso === value };
    });
  }, [view.y, view.m, value]);

  if (!present && !open) return null;
  const fr = lang === "fr";
  const monthLabel = `${(fr ? MONTHS_FR : MONTHS_EN)[view.m]} ${view.y}`;
  const dayNames = fr ? DAYS_FR : DAYS_EN;

  const handleBlurCapture = (e: ReactFocusEvent<HTMLDivElement>) => {
    roving.onBlurCapture(e);
    if (!open) return;
    const related = e.relatedTarget as Node | null;
    if (related && !popRef.current?.contains(related) && !anchorEl?.contains(related)) closeRef.current();
  };

  const panel = (
    <div
      ref={popRef} role="dialog" tabIndex={-1} aria-label={fr ? "Choisir une date" : "Pick a date"}
      aria-hidden={!open || undefined} inert={!open || undefined}
      className="outil-dp" data-closing={!open || undefined} data-no-drag=""
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={handleBlurCapture}
    >
      <RovingPill style={roving.pillStyle} />
      <div className="outil-dp-head">
        <button type="button" className="step-b outil-dp-nav" aria-label={fr ? "Mois précédent" : "Previous month"} onClick={() => stepMonth(-1)}>
          <ChevronLeft size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <span key={`${view.y}-${view.m}`} className="outil-dp-month" data-dir={view.dir}>{monthLabel}</span>
        <button type="button" className="step-b outil-dp-nav" aria-label={fr ? "Mois suivant" : "Next month"} onClick={() => stepMonth(1)}>
          <ChevronRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
      <div className="outil-dp-dow" aria-hidden="true">
        {dayNames.map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div key={view.seq} className="outil-dp-grid" data-dir={view.dir}>
        {cells.map((c, idx) => (
          <button
            key={c.iso} type="button"
            className={`outil-dp-day num${c.outside ? " is-out" : ""}${c.isToday ? " is-today" : ""}${c.isSelected ? " is-sel" : ""}`}
            style={{ "--d-idx": idx } as CSSProperties}
            onClick={() => { onSelect(c.iso); onClose(); anchorEl?.focus({ preventScroll: true }); }}
          >
            {c.day}
          </button>
        ))}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(panel, document.body) : panel;
}
