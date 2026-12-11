import { action, defineComponent, useFormName, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useWidthMorph } from "@/hooks/useWidthMorph";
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
    const [liveCount, setLiveCount] = useState<number | null>(null);
    const [copied, setCopied] = useState(false);
    const copyTimer = useRef<number | null>(null);
    const actionRef = useRef<HTMLButtonElement | null>(null);
    const headerWave = useOpticalWave("positive");
    const isCopyLabel = (props.actionLabel ?? "").startsWith("Copy");
    useWidthMorph(actionRef, copied ? "✓ Copied" : (props.actionLabel ?? ""));

    useEffect(() => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    }, []);

    useEffect(() => {
      setLiveCount(null);
    }, [props.badge]);

    useEffect(() => {
      const handler = (event: Event) => {
        const count = (event as CustomEvent<{ count?: unknown }>).detail?.count;
        if (typeof count === "number" && Number.isFinite(count)) setLiveCount(count);
      };
      window.addEventListener("forma:matrix-count", handler);
      return () => window.removeEventListener("forma:matrix-count", handler);
    }, []);

    const isFinalistBadge = props.badge ? /^\d+\s+finalists?$/i.test(props.badge) : false;
    const badgeText =
      isFinalistBadge && liveCount !== null
        ? `${liveCount} ${liveCount === 1 ? "finalist" : "finalists"}`
        : props.badge;
    const handlePress = (event: MouseEvent<HTMLButtonElement>) => {
      headerWave.trigger(event, "positive");
      if (isCopyLabel) {
        setCopied(true);
        if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopied(false), 900);
      }
      if (press) void triggerAction(props.actionLabel ?? "Continue", formName, press);
    };

    return (
      <header
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 text-balance text-[clamp(1.65rem,2.3vw,1.95rem)] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--fg)]">
            <span className="forma-mask-clip max-w-full">
              <span key={props.title} className="forma-mask-roll">
                {props.title}
              </span>
            </span>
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
            ref={actionRef}
            type="button"
            onPointerDown={headerWave.onPointerDown}
            onClick={handlePress}
            disabled={isStreaming}
            className="forma-press forma-wave-host inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-transparent bg-[var(--surface-alt)] px-3.5 text-[13px] font-medium leading-none text-[var(--fg)] transition-colors duration-[180ms] hover:border-[color:var(--line)] hover:bg-[var(--surface-hover)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            <span key={copied ? "copied" : "rest"} className="forma-blur-swap">
              {copied && isCopyLabel ? "✓ Copied" : props.actionLabel}
            </span>
          </button>
        ) : null}
      </header>
    );
  },
});
