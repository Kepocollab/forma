import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { popupPosition, usePanelPresence } from "./Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
export interface AtelierOption { value: string; label: string; disabled?: boolean }
export interface AtelierSelectProps {
  id?: string; testId?: string; ariaLabel?: string; value: string; options: ReadonlyArray<AtelierOption>;
  placeholder?: string; disabled?: boolean; className?: string; align?: "start" | "end"; onChange: (value: string) => void;
}
const MAX_HEIGHT = 320;
const TRIGGER = "relative flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-[12px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3.5 py-2 text-left leading-[1.3] text-[var(--fg)] forma-press forma-focus-glow disabled:cursor-not-allowed disabled:opacity-50";
export const selectedIndex = (options: ReadonlyArray<AtelierOption>, value: string): number =>
  options.findIndex((option) => option.value === value);
/** Calls onChange only when the enabled option differs; reports whether it was selectable. */
export function commitOption(option: AtelierOption | undefined, value: string, onChange: (value: string) => void): boolean {
  if (!option || option.disabled) return false;
  if (option.value !== value) onChange(option.value);
  return true;
}
export function stepIndex(options: ReadonlyArray<AtelierOption>, from: number, step: 1 | -1): number {
  for (let offset = 1; offset <= options.length; offset += 1) {
    const index = (((from + step * offset) % options.length) + options.length) % options.length;
    if (!options[index]?.disabled) return index;
  }
  return -1;
}
export function edgeIndex(options: ReadonlyArray<AtelierOption>, edge: "first" | "last"): number {
  return edge === "first" ? options.findIndex((option) => !option.disabled) : stepIndex(options, 0, -1);
}
/** Pure keyboard model shared by the trigger and the unit suite. */
export function atelierKey(key: string, open: boolean, highlighted: number, options: ReadonlyArray<AtelierOption>, value: string): { open: boolean; highlighted: number; commit?: string } | null {
  const start = () => { const index = selectedIndex(options, value); return index >= 0 && !options[index]?.disabled ? index : edgeIndex(options, "first"); };
  if (key === "Escape") return open ? { open: false, highlighted } : null;
  if (key === "ArrowDown") return { open: true, highlighted: open ? stepIndex(options, highlighted, 1) : start() };
  if (key === "ArrowUp") return { open: true, highlighted: open ? stepIndex(options, highlighted, -1) : start() };
  if (key === "Home" && open) return { open, highlighted: edgeIndex(options, "first") };
  if (key === "End" && open) return { open, highlighted: edgeIndex(options, "last") };
  if (key !== "Enter" && key !== " ") return null;
  if (!open) return { open: true, highlighted: start() };
  const option = options[highlighted];
  return { open: false, highlighted, commit: option && !option.disabled ? option.value : undefined };
}
export function AtelierOptionRow({ option, selected, active, id, rowRef, onHover, onSelect }: {
  option: AtelierOption; selected: boolean; active: boolean; id: string;
  rowRef: (element: HTMLDivElement | null) => void; onHover: () => void; onSelect: () => void;
}) {
  return (
    <div ref={rowRef} id={id} role="option" aria-selected={selected} aria-disabled={option.disabled || undefined}
      data-value={option.value} data-highlighted={active ? "true" : "false"} title={option.label}
      onPointerEnter={option.disabled ? undefined : onHover} onClick={option.disabled ? undefined : onSelect}
      className={`relative z-10 flex min-h-11 items-center gap-2 rounded-[10px] px-3 py-2 text-[13px] leading-4 ${option.disabled ? "cursor-not-allowed opacity-55" : "forma-row-hover cursor-pointer text-[var(--fg)]"} ${selected ? "font-semibold" : "font-medium"}`}>
      <span className="min-w-0 flex-1 truncate">{option.label}</span>
      {selected ? <Check size={14} strokeWidth={2.1} aria-hidden="true" className="shrink-0 text-[var(--signal)]" />
        : <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
    </div>
  );
}
/** Portaled warm-Atelier selector replacing OS-native `<select>` chrome across Forma tools. */
export function AtelierSelect({
  id, testId, ariaLabel, value, options, placeholder, disabled = false, className = "", align = "start", onChange,
}: AtelierSelectProps) {
  const [open, setOpen] = useState(false);
  const present = usePanelPresence(open, 160);
  const [highlighted, setHighlighted] = useState(0);
  const roving = useRovingHighlight('[role="option"]');
  const { showAt, clear } = roving;
  // The portal unmounts between opens: never re-mount a stale pill.
  useLayoutEffect(() => { if (!present) clear(); }, [present, clear]);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null), optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const current = selectedIndex(options, value), display = (current >= 0 ? options[current]?.label : undefined) ?? placeholder ?? value;
  const uid = useId().replace(/:/g, ""), listId = `${uid}-select-listbox`;
  const optionId = (index: number) => `${uid}-select-option-${index}`;

  const openMenu = (index: number) => { setHighlighted(Math.max(0, index)); setOpen(true); }, closeMenu = (restore: boolean) => { setOpen(false); if (restore) triggerRef.current?.focus({ preventScroll: true }); };
  const commit = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    commitOption(option, value, onChange);
    closeMenu(true);
  };
  useLayoutEffect(() => {
    const trigger = triggerRef.current, list = listRef.current;
    if (!open || !trigger || !list) return;
    const place = () => {
      const bounds = trigger.getBoundingClientRect();
      list.style.width = `${Math.min(window.innerWidth - 20, Math.max(220, bounds.width))}px`;
      const pos = popupPosition(bounds, { width: list.offsetWidth, height: Math.min(MAX_HEIGHT, list.scrollHeight) },
        { width: window.innerWidth, height: window.innerHeight }, align);
      list.dataset.up = String(pos.up); list.dataset.side = pos.up ? "above" : "below";
      list.style.left = `${pos.left}px`;
      list.style.maxHeight = `${Math.min(MAX_HEIGHT, pos.max)}px`;
      list.style.top = pos.up ? "auto" : `${pos.edge}px`;
      list.style.bottom = pos.up ? `${pos.edge}px` : "auto";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(trigger);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { observer.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, options.length, align]);
  useLayoutEffect(() => {
    if (!open) return;
    const element = optionRefs.current[highlighted], list = listRef.current;
    if (!element) return;
    if (list) {
      const item = element.getBoundingClientRect(), box = list.getBoundingClientRect();
      if (item.top < box.top) list.scrollTop -= box.top - item.top + 6;
      else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 6;
    }
    showAt(element);
  }, [open, highlighted, showAt]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (listRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => { if (event.key !== "Escape") return; event.preventDefault(); event.stopPropagation(); closeMenu(true); };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onEscape, true);
    return () => { window.removeEventListener("pointerdown", onPointerDown); window.removeEventListener("keydown", onEscape, true); };
  }, [open]);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Tab") { if (open) setOpen(false); return; }
    const next = atelierKey(event.key, open, highlighted, options, value);
    if (!next) return;
    event.preventDefault();
    if (next.commit !== undefined) { commit(options.findIndex((option) => option.value === next.commit)); return; }
    if (!next.open) closeMenu(true);
    else if (!open) openMenu(next.highlighted);
    else if (next.highlighted >= 0) setHighlighted(next.highlighted);
  };
  return (
    <>
      <button ref={triggerRef} id={id} type="button" role="combobox" aria-label={ariaLabel}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open ? optionId(highlighted) : undefined}
        data-testid={testId} disabled={disabled || options.length === 0} onKeyDown={onKeyDown}
        onClick={() => (open ? closeMenu(false) : openMenu(current >= 0 && !options[current]?.disabled ? current : edgeIndex(options, "first")))}
        className={`${TRIGGER} ${className}`.trim()}>
        <span className={`min-w-0 flex-1 truncate ${current < 0 ? "text-[var(--fg-muted)]" : ""}`}>{display}</span>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true"
          className={`shrink-0 text-[var(--fg-muted)] motion-safe:transition-transform motion-safe:duration-200 motion-safe:[transition-timing-function:var(--ease-morph)] ${open ? "rotate-180" : ""}`} />
      </button>
      {present && typeof document !== "undefined" ? createPortal(
        <div ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} inert={!open}
          data-forma-portal="" data-open={open} data-closing={!open || undefined}
          data-testid={testId ? `${testId}-menu` : "atelier-select-menu"}
          className="fs-popup forma-select-menu overflow-y-auto overscroll-contain rounded-[16px] p-1.5 shadow-[var(--shadow-z3)] [animation-timing-function:var(--ease-morph)]!">
          <div ref={roving.containerRef} className="relative forma-roving-host"
            onPointerMove={roving.onPointerMove} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} />
            {options.map((option, index) => (
              <AtelierOptionRow key={`${option.value}-${index}`} option={option} id={optionId(index)}
                selected={option.value === value} active={index === highlighted}
                rowRef={(element) => { optionRefs.current[index] = element; }}
                onHover={() => setHighlighted(index)} onSelect={() => commit(index)} />
            ))}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
