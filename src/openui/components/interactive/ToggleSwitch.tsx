import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";

/**
 * Tactile on/off switch using the existing `.forma-switch` / `.forma-switch-thumb`
 * styles in `affect.css` (GPU compositor transform, neutral focus ring).
 */
export const ToggleSwitch = defineComponent({
  name: "ToggleSwitch",
  description:
    "Boolean on/off switch bound to a $variable. Optional short note shown only for critical impact/consent.",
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
        className="forma-reveal rounded-[16px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-3.5 py-2.5"
      >
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={props.label}
          data-testid="forma-toggle-switch"
          data-checked={checked ? "true" : "false"}
          onClick={() => field.setValue(!checked)}
          className="forma-switch forma-focus-glow flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] text-left"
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
            className={`relative h-6 w-10 shrink-0 rounded-full border transition-colors duration-200 motion-reduce:transition-none ${
              checked
                ? "border-[color:color-mix(in_srgb,var(--positive)_62%,var(--forma-graphite))] bg-[color-mix(in_srgb,var(--positive)_62%,var(--forma-graphite))]"
                : "border-[color:var(--control-edge)] bg-[color-mix(in_srgb,var(--fg)_10%,var(--surface-alt))]"
            }`}
          >
            <span
              className={`forma-switch-thumb absolute left-[1px] top-[1px] block h-5 w-5 rounded-full border bg-[var(--forma-ink)] shadow-[var(--shadow-thumb)] ${
                checked ? "border-transparent" : "border-[color:var(--control-edge)]"
              }`}
            />
          </span>
        </button>
      </div>
    );
  },
});
