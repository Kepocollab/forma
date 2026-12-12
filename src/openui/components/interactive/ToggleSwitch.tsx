import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";

/**
 * Tactile AffectUI switch: a sleek pill track with a precision thumb that
 * stretches +5px toward its travel direction while pressed (pure CSS in
 * `affect.css`, zero reflow, disabled under reduced motion).
 */
export const ToggleSwitch = defineComponent({
  name: "ToggleSwitch",
  description:
    "A tactile on/off switch bound to a boolean $variable. Clicking writes the flipped value back to $state immediately. The optional note renders quietly beneath the label. Use as a standalone settings row or inside a ControlPanel.",
  props: z.object({
    id: z.string(),
    label: z.string(),
    checked: reactive(z.boolean()),
    note: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.checked);
    const checked = field.value === true;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal rounded-[16px] bg-[var(--surface-alt)] px-3 py-2"
      >
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={props.label}
          data-testid="forma-toggle-switch"
          data-checked={checked ? "true" : "false"}
          onClick={() => field.setValue(!checked)}
          className="forma-switch flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
        >
          <span className="flex min-w-0 flex-col gap-px">
            <span className="truncate text-[13px] font-medium leading-4 text-[var(--fg)]">
              {props.label}
            </span>
            {props.note ? (
              <span className="text-[12px] leading-4 text-[var(--fg-muted)]">{props.note}</span>
            ) : null}
          </span>
          <span
            aria-hidden="true"
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${
              checked ? "bg-[var(--accent)]" : "bg-[var(--surface-hover)]"
            }`}
          >
            <span className={`forma-switch-thumb absolute left-0.5 top-0.5 block h-5 w-5 rounded-full border border-[var(--thumb-border)] shadow-[var(--shadow-thumb)] ${checked ? "bg-[var(--accent-fg)]" : "bg-[var(--thumb-bg)]"}`} />
          </span>
        </button>
      </div>
    );
  },
});
