import { action, defineComponent, useFormName, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";

export const SurfaceHeader = defineComponent({
  name: "SurfaceHeader",
  description:
    'Top of one surface: a display title, an optional quiet badge such as "Draft" or "3 options", and an optional compact primary button that fires onPress. Use once, as the first child of Surface.',
  props: z.object({
    title: z.string(),
    badge: z.string().optional(),
    actionLabel: z.string().optional(),
    onPress: action().optional(),
  }),
  component: ({ props, bindSource }) => {
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const isStreaming = useIsStreaming();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const press = props.onPress;
    const handlePress = () => {
      if (press) void triggerAction(props.actionLabel ?? "Continue", formName, press);
    };

    return (
      <header
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <h2 className="min-w-0 text-balance text-[clamp(1.35rem,2vw,1.75rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-[var(--fg)]">
            {props.title}
          </h2>
          {props.badge ? (
            <span className="max-w-[14rem] shrink-0 truncate rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[11px] font-medium leading-4 text-[var(--fg-muted)]">
              {props.badge}
            </span>
          ) : null}
        </div>
        {props.actionLabel && press ? (
          <button
            type="button"
            onClick={handlePress}
            disabled={isStreaming}
            className="forma-press inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent)] px-3 text-[12px] font-medium leading-none text-[var(--accent-fg)] hover:opacity-90 disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            {props.actionLabel}
          </button>
        ) : null}
      </header>
    );
  },
});
