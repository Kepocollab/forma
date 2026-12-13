import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { popupPosition, usePanelPresence } from "@/components/studio/Popup";
import { ChevronDown } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";

interface HighlightRect {
  y: number;
  h: number;
}

export const SelectControl = defineComponent({
  name: "SelectControl",
  description:
    "A compact studio dropdown selector. Bind value to a $variable and pass 2–12 short option strings (currency, region, cadence, category, level). Selecting writes the chosen string back to $state immediately.",
  props: z.object({
    name: z.string(),
    label: z.string(),
    value: reactive(z.string()),
    options: z.array(z.string()),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.name, props.value);
    const options = (props.options ?? []).filter((option) => typeof option === "string");
    const current = typeof field.value === "string" ? field.value : "";
    const selectedIndex = options.indexOf(current);
    const displayValue = current || "Select…";
    const [open, setOpen] = useState(false);
    const present = usePanelPresence(open);
    const listRef = useRef<HTMLDivElement | null>(null);
    const [highlighted, setHighlighted] = useState(0);
    const [highlight, setHighlight] = useState<HighlightRect>({ y: 0, h: 0 });
    const rootRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
    const uid = useId().replace(/:/g, "");
    const labelId = `${uid}-label`;
    const valueId = `${uid}-value`;
    const listboxId = `${uid}-listbox`;
    const optionId = (index: number): string => `${uid}-option-${index}`;

    const clampIndex = (index: number): number =>
      options.length === 0 ? 0 : Math.min(Math.max(index, 0), options.length - 1);

    const openMenu = (index: number): void => {
      setHighlighted(clampIndex(index));
      setOpen(true);
    };

    const closeMenu = (returnFocus: boolean): void => {
      setOpen(false);
      if (returnFocus) triggerRef.current?.focus();
    };

    const selectAt = (index: number): void => {
      const option = options[index];
      if (option !== undefined) field.setValue(option);
      closeMenu(true);
    };

    useLayoutEffect(() => {
      const trigger = triggerRef.current, list = listRef.current;
      if (!open || !trigger || !list) return;
      const place = () => {
        const bounds = trigger.getBoundingClientRect();
        list.style.width = Math.min(window.innerWidth - 20, Math.max(164, bounds.width)) + "px";
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        const position = popupPosition(bounds, { width: list.offsetWidth, height: Math.min(248,list.scrollHeight) }, viewport, "start");
        list.dataset.up = String(position.up);
        list.style.left = position.left + "px";
        list.style.maxHeight = Math.min(248, position.max) + "px";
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
    }, [open, options.length]);

    // Single gliding highlight pill: measure the highlighted option geometry
    // (works for variable-height rows) before paint.
    useLayoutEffect(() => {
      if (!open) return;
      const element = optionRefs.current[highlighted];
      if (element) setHighlight({ y: element.offsetTop, h: element.offsetHeight });
    }, [open, highlighted, options.length]);

    useEffect(() => {
      setHighlighted((index) => (options.length === 0 ? 0 : Math.min(Math.max(index, 0), options.length - 1)));
    }, [options.length]);

    useEffect(() => {
      if (!open) return;
      const element = optionRefs.current[highlighted];
      const list = listRef.current;
      if (element && list) {
        const y = element.getBoundingClientRect(), box = list.getBoundingClientRect();
        if (y.top < box.top) list.scrollTop -= box.top - y.top + 6;
        else if (y.bottom > box.bottom) list.scrollTop += y.bottom - box.bottom + 6;
      }
    }, [open, highlighted]);

    useEffect(() => {
      if (!open) return;
      const onPointerDown = (event: PointerEvent): void => {
        if (event.target instanceof Node && !rootRef.current?.contains(event.target) && !listRef.current?.contains(event.target)) setOpen(false);
      };
      window.addEventListener("pointerdown", onPointerDown);
      return () => window.removeEventListener("pointerdown", onPointerDown);
    }, [open]);

    const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
      if (event.key === "Tab") {
        if (open) setOpen(false);
        return;
      }
      if (event.key === "Escape") {
        if (open) {
          event.preventDefault();
          closeMenu(true);
        }
        return;
      }
      if (options.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : 0);
        else setHighlighted((index) => (index + 1) % options.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : options.length - 1);
        else setHighlighted((index) => (index - 1 + options.length) % options.length);
      } else if (event.key === "Home") {
        if (open) {
          event.preventDefault();
          setHighlighted(0);
        }
      } else if (event.key === "End") {
        if (open) {
          event.preventDefault();
          setHighlighted(options.length - 1);
        }
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : 0);
        else selectAt(highlighted);
      }
    };

    return (
      <div
        ref={rootRef}
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal relative flex flex-col gap-1"
      >
        <span id={labelId} className="px-0.5 text-[13px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          aria-labelledby={`${labelId} ${valueId}`}
          aria-activedescendant={open && options.length > 0 ? optionId(highlighted) : undefined}
          data-testid="forma-select"
          disabled={options.length === 0}
          onClick={() => {
            if (open) closeMenu(false);
            else openMenu(selectedIndex >= 0 ? selectedIndex : 0);
          }}
          onKeyDown={onTriggerKeyDown}
          className="forma-press forma-focus-glow flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[16px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-3 py-2 text-left transition-[border-color,background-color] duration-150 hover:border-[color:var(--line-strong)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span id={valueId} className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-[var(--fg)]">
            {displayValue}
          </span>
          <ChevronDown
            size={15}
            strokeWidth={1.9}
            aria-hidden="true"
            className={`shrink-0 text-[var(--fg-muted)] motion-safe:transition-transform duration-300 [transition-timing-function:cubic-bezier(0.45,0,0.15,1)] ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {present ? createPortal(
          <div
            ref={listRef} inert={!open} data-closing={!open || undefined} data-forma-portal=""
            id={listboxId}
            role="listbox"
            aria-labelledby={labelId}
            data-testid="forma-select-menu"
            className="forma-select-menu forma-glass-popover fixed z-[80] max-h-[248px] overflow-y-auto overscroll-contain rounded-[16px] border border-[var(--glass-capsule-border)] p-1.5 shadow-[var(--shadow-z3)]"
          >
            <div className="relative">
              <span
                aria-hidden="true"
                className="forma-menu-highlight absolute inset-x-0 top-0"
                style={{ transform: `translate3d(0, ${highlight.y}px, 0)`, height: `${highlight.h}px` }}
              />
              {options.map((option, index) => {
                const selected = index === selectedIndex;
                return (
                  <div
                    key={`${option}-${index}`}
                    ref={(element) => {
                      optionRefs.current[index] = element;
                    }}
                    id={optionId(index)}
                    role="option"
                    aria-selected={selected}
                    data-highlighted={index === highlighted ? "true" : "false"}
                    onPointerEnter={() => setHighlighted(index)}
                    onClick={() => selectAt(index)}
                    className={`forma-row-hover relative z-10 flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] leading-4 ${
                      selected ? "font-semibold text-[var(--fg)]" : "font-medium text-[var(--fg)]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{option}</span>
                    {selected ? (
                      <svg viewBox="0 0 14 14" className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" aria-hidden="true">
                        <path
                          d="M2.5 7.5L5.5 10.5L11.5 3.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          pathLength={1}
                          className="forma-tick-draw"
                        />
                      </svg>
                    ) : (
                      <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>, document.body
        ) : null}
      </div>
    );
  },
});
