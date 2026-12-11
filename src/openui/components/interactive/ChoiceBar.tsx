import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useTravelLens } from "@/hooks/useTravelLens";
import { z } from "zod";

export const ChoiceBar = defineComponent({
  name: "ChoiceBar",
  description:
    'A segmented control. Bind value to a $variable and keep options to a short list of 2–5 labels: clicking writes the chosen label back to $state immediately.',
  props: z.object({
    name: z.string(),
    label: z.string(),
    value: reactive(z.string()),
    options: z.array(z.string()),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.name, props.value);
    const current = typeof field.value === "string" ? field.value : "";
    const options = (props.options ?? []).filter((option) => typeof option === "string");
    const lens = useTravelLens(current, options.join("|"));

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal flex flex-col gap-1"
      >
        <span className="px-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <div
          ref={lens.containerRef}
          role="radiogroup"
          aria-label={props.label}
          className="forma-lens-group relative flex flex-wrap gap-1 rounded-[16px] bg-[var(--surface-alt)] p-1"
        >
          {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-[12px]" style={lens.lensStyle} /> : null}
          {options.map((option) => {
            const active = option === current;
            return (
              <button
                key={option}
                ref={lens.setItemRef(option)}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => field.setValue(option)}
                className={`forma-press relative z-10 flex-auto cursor-pointer whitespace-nowrap rounded-[12px] px-2.5 py-1 text-[12px] font-medium leading-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
                  active
                    ? lens.lensStyle
                      ? "text-[var(--fg)]"
                      : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                    : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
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
