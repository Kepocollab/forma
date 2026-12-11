import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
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
    const [flipUp, setFlipUp] = useState(false);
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

    // Smart viewport flip: open above the trigger only when space below is
    // tight (< 260px) and there is room above.
    useLayoutEffect(() => {
      if (!open) return;
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      setFlipUp(window.innerHeight - rect.bottom < 260 && rect.top > 260);
    }, [open]);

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
      if (element && typeof element.scrollIntoView === "function") element.scrollIntoView({ block: "nearest" });
    }, [open, highlighted]);

    useEffect(() => {
      if (!open) return;
      const onPointerDown = (event: PointerEvent): void => {
        if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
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
        className={`forma-reveal relative flex flex-col gap-1 ${open ? "z-30" : ""}`}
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
          aria-controls={listboxId}
          aria-labelledby={`${labelId} ${valueId}`}
          aria-activedescendant={open && options.length > 0 ? optionId(highlighted) : undefined}
          data-testid="forma-select"
          disabled={options.length === 0}
          onClick={() => {
            if (open) closeMenu(false);
            else openMenu(selectedIndex >= 0 ? selectedIndex : 0);
          }}
          onKeyDown={onTriggerKeyDown}
          className="forma-press flex w-full cursor-pointer items-center gap-2 rounded-[16px] bg-[var(--surface-alt)] px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
        >
          <span id={valueId} className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-[var(--fg)]">
            {displayValue}
          </span>
          <ChevronDown
            size={15}
            strokeWidth={1.9}
            aria-hidden="true"
            className={`shrink-0 text-[var(--fg-muted)] transition-transform duration-300 [transition-timing-function:cubic-bezier(0.45,0,0.15,1)] ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {open ? (
          <div
            id={listboxId}
            role="listbox"
            aria-labelledby={labelId}
            data-testid="forma-select-menu"
            data-up={flipUp ? "true" : "false"}
            className={`forma-select-menu forma-glass-popover absolute inset-x-0 z-50 max-h-[248px] overflow-y-auto overscroll-contain rounded-[16px] border border-[var(--line)] p-1.5 ${
              flipUp ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"
            }`}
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
                    className={`forma-row-hover relative z-10 flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] leading-4 ${
                      selected ? "font-semibold text-[var(--fg)]" : "font-medium text-[var(--fg)]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{option}</span>
                    {selected ? (
                      <svg viewBox="0 0 14 14" className="h-3.5 w-3.5 shrink-0 text-[var(--fg)]" aria-hidden="true">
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
          </div>
        ) : null}
      </div>
    );
  },
});
