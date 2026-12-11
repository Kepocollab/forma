import { action, defineComponent, useFormName, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";

type Variant = "primary" | "secondary" | "ghost";

const variantClass: Record<Variant, string> = {
  primary: "bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90",
  secondary: "bg-[var(--surface-alt)] text-[var(--fg)] hover:bg-[var(--surface-hover)]",
  ghost: "bg-transparent text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]",
};

export const ActionButton = defineComponent({
  name: "ActionButton",
  description:
    'A tactile button that fires onPress. variant: "primary" for the single next step, "secondary" for alternatives, "ghost" for quiet dismiss or navigation.',
  props: z.object({
    label: z.string(),
    variant: z.enum(["primary", "secondary", "ghost"]),
    onPress: action(),
  }),
  component: ({ props, bindSource }) => {
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const isStreaming = useIsStreaming();
    const press = props.onPress;
    const handlePress = () => {
      if (press) void triggerAction(props.label, formName, press);
    };

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        onClick={handlePress}
        disabled={isStreaming || !press}
        className={`forma-press inline-flex h-[34px] cursor-pointer items-center justify-center rounded-[8px] px-3.5 text-[12.5px] font-medium leading-none disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${variantClass[props.variant]}`}
      >
        {props.label}
      </button>
    );
  },
});

export const ActionStrip = defineComponent({
  name: "ActionStrip",
  description:
    "A wrapping row of ActionButton blocks for the next steps of a surface. Use at most one primary button per strip.",
  props: z.object({ items: z.array(ActionButton.ref) }),
  component: ({ props, renderNode, bindSource }) => (
    <div
      {...(bindSource ? bindSource() : {})}
      className="forma-reveal flex flex-wrap items-center gap-2 border-t border-[color:var(--line)] pt-1"
    >
      {renderNode(props.items ?? [])}
    </div>
  ),
});
