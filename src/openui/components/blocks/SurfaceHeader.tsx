import { action, defineComponent, useFormName, useGetFieldValue, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { chooseBoardField } from "@/engine/boardFields";
import { useFormaHost } from "../../hostContext";
import { parseStoredCandidates } from "../interactive/weightedContext";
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
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const getField = useGetFieldValue();
    const source = host?.matrixBadge;
    const isFinalistBadge = props.badge ? /^\d+\s+finalists?$/i.test(props.badge) : false;
    let badgeText = props.badge;
    if (isFinalistBadge && source) {
      const [, stored] = chooseBoardField(source.address, field => getField(undefined, field));
      const custom = parseStoredCandidates(stored);
      const count = new Set([...source.baseIds, ...custom.map(item => item.id)]).size;
      badgeText = `${count} ${count === 1 ? "finalist" : "finalists"}`;
    }
    const handlePress = () => {
      if (press && !readOnly && !isStreaming) void triggerAction(props.actionLabel ?? "Continue", formName, press);
    };

    return (
      <header
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 text-balance text-[clamp(1.65rem,2.3vw,1.95rem)] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--fg)] [overflow-wrap:anywhere]">
            {props.title}
          </h2>
          {props.badge ? (
            <span className="max-w-[14rem] shrink-0 truncate rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
              <span className="forma-mask-clip">
                <span key={badgeText ?? ""} className="forma-mask-roll">
                  {badgeText}
                </span>
              </span>
            </span>
          ) : null}
        </div>
        {props.actionLabel && press ? (
          <button
            type="button"
            onClick={handlePress}
            disabled={isStreaming || readOnly}
            className="forma-press inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent bg-[var(--surface-alt)] px-4 text-[13px] font-medium leading-none text-[var(--fg)] transition-colors duration-[180ms] hover:border-[color:var(--line)] hover:bg-[var(--surface-hover)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            {props.actionLabel}
          </button>
        ) : null}
      </header>
    );
  },
});
