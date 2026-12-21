import { useCallback, type KeyboardEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { z } from "zod";

/** Segmented choice pill bar with sliding glass travel lens (2-5 options). */
export const ChoiceBar = defineComponent({
  name: "ChoiceBar",
  description:
    "Segmented choice control (2-5 short labels) bound to a string $variable.",
  props: z.object({
    name: z.string(),
    label: z.string(),
    value: reactive(z.string()),
    options: z.array(z.string()),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.name, props.value);
    const current = typeof field.value === "string" ? field.value : "";
    const options = Array.from(
      new Set(
        (props.options ?? []).filter((option): option is string => typeof option === "string" && option.trim().length > 0),
      ),
    );
    const lens = useTravelLens(current, options.join("|"));
    const roving = useRovingHighlight('[role="radio"]');
    const setGroupRef = useCallback((el: HTMLDivElement | null) => {
      lens.containerRef.current = el;
      roving.containerRef.current = el;
    }, [lens.containerRef, roving.containerRef]);

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (options.length === 0) return;
      const idx = Math.max(0, options.indexOf(current));
      let nextIdx = -1;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIdx = (idx + 1) % options.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIdx = (idx - 1 + options.length) % options.length;
      else if (event.key === "Home") nextIdx = 0;
      else if (event.key === "End") nextIdx = options.length - 1;
      const nextOption = options[nextIdx];
      if (nextIdx >= 0 && nextOption !== undefined) {
        event.preventDefault();
        field.setValue(nextOption);
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
        buttons[nextIdx]?.focus({ preventScroll: true });
      }
    };

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        data-testid="forma-choice-bar"
        className="forma-reveal flex flex-col gap-1.5"
      >
        <span className="px-3.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <div
          ref={setGroupRef}
          role="radiogroup"
          aria-label={props.label}
          onKeyDown={handleKeyDown}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
          className="forma-lens-group forma-roving-host relative flex flex-wrap gap-1 rounded-[16px] border border-[color:var(--line)] bg-[var(--surface-alt)] p-1"
        >
          <RovingPill style={roving.pillStyle} className="rounded-[12px]" />
          {lens.lensStyle ? (
            <span
              aria-hidden="true"
              data-testid="forma-travel-lens"
              className="forma-travel-lens rounded-[12px] border border-[color:var(--glass-capsule-border)]"
              style={lens.lensStyle}
            />
          ) : null}
          {options.map((option) => {
            const active = option === current;
            return (
              <button
                key={option}
                ref={lens.setItemRef(option)}
                type="button"
                role="radio"
                tabIndex={active || (!options.includes(current) && option === options[0]) ? 0 : -1}
                aria-checked={active}
                onClick={() => field.setValue(option)}
                className={`forma-press forma-focus-glow relative z-10 min-h-9 max-[639px]:min-h-11 flex-auto cursor-pointer whitespace-nowrap rounded-[12px] px-3 py-1.5 text-[12px] font-medium leading-4 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11 ${
                  active
                    ? lens.lensStyle
                      ? "text-[var(--fg)]"
                      : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                    : "text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
    );
  },
});
