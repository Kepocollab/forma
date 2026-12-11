import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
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

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal flex flex-col gap-2"
      >
        <span className="px-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <div
          role="radiogroup"
          aria-label={props.label}
          className="flex flex-wrap gap-1 rounded-[12px] bg-[var(--surface-alt)] p-1"
        >
          {options.map((option) => {
            const active = option === current;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => field.setValue(option)}
                className={`forma-press flex-auto cursor-pointer whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium leading-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
                  active
                    ? "bg-[var(--surface)] text-[var(--fg)]"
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
