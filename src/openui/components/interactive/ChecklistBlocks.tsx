import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Check } from "lucide-react";
import { z } from "zod";

export const CheckItem = defineComponent({
  name: "CheckItem",
  description:
    'One checklist row bound to its own boolean $variable. Clicking anywhere on the row toggles it and writes back to $state. meta is quiet right-aligned text such as "due Fri". Use inside ChecklistBoard.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    checked: reactive(z.boolean()),
    meta: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.checked);
    const checked = field.value === true;
    const toggle = () => field.setValue(!checked);

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={toggle}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-[180ms] hover:bg-[var(--surface-hover)] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
      >
        <span
          aria-hidden="true"
          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-[background-color,border-color,color] duration-200 ${
            checked
              ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]"
              : "border-[color:var(--line-strong)] text-transparent"
          }`}
        >
          <Check
            className={`h-3 w-3 transition-transform duration-200 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none ${
              checked ? "scale-100" : "scale-0"
            }`}
            strokeWidth={3}
          />
        </span>
        <span
          className={`min-w-0 flex-1 text-[13.5px] leading-5 transition-colors duration-200 ${
            checked
              ? "text-[var(--fg-muted)] line-through decoration-[color:var(--line-strong)]"
              : "text-[var(--fg)]"
          }`}
        >
          {props.label}
        </span>
        {props.meta ? (
          <span className="shrink-0 text-[11.5px] leading-4 tabular-nums text-[var(--fg-muted)]">
            {props.meta}
          </span>
        ) : null}
      </button>
    );
  },
});

export const ChecklistBoard = defineComponent({
  name: "ChecklistBoard",
  description:
    "A single-contour checklist panel of CheckItem rows separated by hairlines. Use for action plans and onboarding; each item toggles independently and stays live through $state.",
  props: z.object({ title: z.string(), items: z.array(CheckItem.ref) }),
  component: ({ props, renderNode, bindSource }) => (
    <section
      {...(bindSource ? bindSource() : {})}
      aria-label={props.title}
      className="forma-reveal flex flex-col gap-2.5"
    >
      <h3 className="px-0.5 text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
        {props.title}
      </h3>
      <div className="overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)]">
        <div className="divide-y divide-[color:var(--line)]">{renderNode(props.items ?? [])}</div>
      </div>
    </section>
  ),
});
