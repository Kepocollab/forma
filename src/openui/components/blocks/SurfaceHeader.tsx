import { action, defineComponent, useFormName, useGetFieldValue, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { chooseBoardField } from "../../boardFieldTypes";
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
    const fr = host?.lang === "fr";
    const readOnly = Boolean(host?.readOnly);
    const getField = useGetFieldValue();
    const source = host?.matrixBadge;
    const countBadgeMatch = props.badge ? /^\d+\s+(finalists?|finalistes?|options?|choix)$/i.exec(props.badge.trim()) : null;
    let badgeText = props.badge;
    if (countBadgeMatch && source) {
      const [, stored] = chooseBoardField(source.address, field => getField(undefined, field));
      const custom = parseStoredCandidates(stored);
      const count = new Set([...source.baseIds, ...custom.map(item => item.id)]).size;
      const isFinalist = /^finalist/i.test(countBadgeMatch[1] ?? "");
      badgeText = isFinalist
        ? `${count} ${fr ? (count === 1 ? "finaliste" : "finalistes") : (count === 1 ? "finalist" : "finalists")}`
        : `${count} ${count === 1 ? "option" : "options"}`;
    }
    const handlePress = () => {
      if (press && !readOnly && !isStreaming) void triggerAction(props.actionLabel ?? (fr ? "Continuer" : "Continue"), formName, press);
    };

    return (
      <header
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-surface-header=""
        className={`forma-reveal flex flex-wrap items-end justify-between gap-x-3 gap-y-2 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex min-w-0 items-baseline gap-x-2.5">
          <h2 className="min-w-0 text-balance text-[var(--fg)] [overflow-wrap:anywhere]">
            {props.title}
          </h2>
          {props.badge ? (
            <span className="max-w-full whitespace-normal break-words border-s border-[color:var(--line-strong)] ps-2.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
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
            className="forma-press forma-focus-glow inline-flex min-h-[36px] max-[639px]:min-h-[44px] [@media(pointer:coarse)]:min-h-[44px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full border border-[color:var(--line-strong)] bg-[var(--surface-alt)] px-3.5 text-[13px] font-medium leading-none text-[var(--fg)] transition-[background-color,border-color,opacity,transform] duration-150 ease-[var(--ease-tactile)] motion-reduce:transition-none [@media(hover:hover)]:hover:border-[color:var(--control-edge)] [@media(hover:hover)]:hover:bg-[var(--surface-hover)] disabled:cursor-default disabled:opacity-40"
          >
            {props.actionLabel}
          </button>
        ) : null}
      </header>
    );
  },
});
