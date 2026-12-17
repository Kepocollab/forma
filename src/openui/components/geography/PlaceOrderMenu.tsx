import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { popupPosition, usePanelPresence } from "@/components/studio/Popup";

interface PlaceOrderMenuProps {
  value: number;
  count: number;
  labels?: readonly string[];
  fr: boolean;
  disabled?: boolean;
  onChange: (nextIndex: number) => void;
}

/** Custom optical-glass stop-order selector replacing OS native `<select>` on PlaceBoard. */
export function PlaceOrderMenu({ value, count, labels = [], fr, disabled = false, onChange }: PlaceOrderMenuProps) {
  const [open, setOpen] = useState(false);
  const present = usePanelPresence(open);
  const [highlighted, setHighlighted] = useState(value);
  const [highlightRect, setHighlightRect] = useState({ y: 0, h: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const keyboardNavRef = useRef(false);
  const uid = useId().replace(/:/g, "");
  const listboxId = `${uid}-order-listbox`;
  const optionId = (index: number) => `${uid}-order-opt-${index}`;
  const ariaLabel = fr ? "Position du lieu" : "Place order";

  const clampIdx = (index: number) => (count <= 0 ? 0 : Math.min(Math.max(index, 0), count - 1));
  const openMenu = (index: number) => { setHighlighted(clampIdx(index)); setOpen(true); };
  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  const selectAt = (index: number, restoreFocus = keyboardNavRef.current) => {
    const clamped = clampIdx(index);
    if (clamped !== value) onChange(clamped);
    closeMenu(restoreFocus);
  };

  useLayoutEffect(() => {
    const trigger = triggerRef.current, list = listRef.current;
    if (!open || !trigger || !list) return;
    const place = () => {
      const bounds = trigger.getBoundingClientRect();
      const desiredW = labels.some(Boolean) ? Math.max(156, bounds.width) : Math.max(88, bounds.width);
      list.style.width = Math.min(window.innerWidth - 20, desiredW) + "px";
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const position = popupPosition(bounds, { width: list.offsetWidth, height: Math.min(264, list.scrollHeight) }, viewport, "start");
      list.dataset.up = String(position.up);
      list.style.left = position.left + "px";
      list.style.maxHeight = Math.min(264, position.max) + "px";
      list.style.top = position.up ? "auto" : position.edge + "px";
      list.style.bottom = position.up ? position.edge + "px" : "auto";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(trigger);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, count, labels]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = optionRefs.current[highlighted];
    if (el) setHighlightRect({ y: el.offsetTop, h: el.offsetHeight });
  }, [open, highlighted, count]);

  useEffect(() => {
    if (!open) return;
    const el = optionRefs.current[highlighted], list = listRef.current;
    if (el && list) {
      const y = el.getBoundingClientRect(), box = list.getBoundingClientRect();
      if (y.top < box.top) list.scrollTop -= box.top - y.top + 6;
      else if (y.bottom > box.bottom) list.scrollTop += y.bottom - box.bottom + 6;
    }
  }, [open, highlighted]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !triggerRef.current?.contains(event.target) && !listRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    keyboardNavRef.current = true;
    if (event.key === "Tab") { if (open) setOpen(false); return; }
    if (event.key === "Escape") {
      if (open) { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
      return;
    }
    if (count <= 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openMenu(value);
      else setHighlighted((i) => (i + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openMenu(value);
      else setHighlighted((i) => (i - 1 + count) % count);
    } else if (event.key === "Home") {
      if (open) { event.preventDefault(); setHighlighted(0); }
    } else if (event.key === "End") {
      if (open) { event.preventDefault(); setHighlighted(count - 1); }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) openMenu(value);
      else selectAt(highlighted, true);
    } else if (/^[1-9]$/.test(event.key) && Number(event.key) <= count) {
      event.preventDefault();
      selectAt(Number(event.key) - 1, true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && count > 0 ? optionId(highlighted) : undefined}
        data-testid="geo-order-trigger"
        disabled={disabled || count <= 1}
        onPointerDown={() => { keyboardNavRef.current = false; }}
        onClick={() => (open ? closeMenu(false) : openMenu(value))}
        onKeyDown={onKeyDown}
        className="geo-order geo-order-btn forma-press forma-focus-glow"
      >
        <span className="tabular-nums">{value + 1}</span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          aria-hidden="true"
          className={`shrink-0 text-[var(--fg-muted)] motion-safe:transition-transform duration-200 [transition-timing-function:var(--ease-morph)] ${open ? "rotate-180" : ""}`}
        />
      </button>

      {present && typeof document !== "undefined" ? createPortal(
        <div
          ref={listRef}
          inert={!open}
          data-closing={!open || undefined}
          data-forma-portal=""
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          data-testid="geo-order-menu"
          className="forma-select-menu forma-glass-popover fixed z-[80] overflow-y-auto overscroll-contain rounded-[16px] border border-[var(--glass-capsule-border)] p-1.5 shadow-[var(--shadow-z3)]"
        >
          <div className="relative">
            <span
              aria-hidden="true"
              className="forma-menu-highlight absolute inset-x-0 top-0"
              style={{ transform: `translate3d(0, ${highlightRect.y}px, 0)`, height: `${highlightRect.h}px` }}
            />
            {Array.from({ length: count }, (_, index) => {
              const selected = index === value;
              const occupant = labels[index];
              return (
                <div
                  key={index}
                  ref={(el) => { optionRefs.current[index] = el; }}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  data-highlighted={index === highlighted ? "true" : "false"}
                  onPointerEnter={() => setHighlighted(index)}
                  onPointerDown={() => { keyboardNavRef.current = false; }}
                  onClick={() => selectAt(index, false)}
                  className={`forma-row-hover relative z-10 flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] leading-4 ${
                    selected ? "font-semibold text-[var(--fg)]" : "font-medium text-[var(--fg)]"
                  }`}
                >
                  <span className="min-w-[2ch] shrink-0 tabular-nums">{index + 1}</span>
                  {occupant ? <span className="min-w-0 flex-1 truncate text-[12px] font-normal text-[var(--fg-muted)]">{occupant}</span> : <span className="flex-1" />}
                  {selected ? (
                    <svg viewBox="0 0 14 14" className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" aria-hidden="true">
                      <path d="M2.5 7.5L5.5 10.5L11.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="forma-tick-draw" />
                    </svg>
                  ) : (
                    <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
