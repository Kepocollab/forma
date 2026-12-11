import { action, defineComponent, useFormName, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useOpticalWave, type WaveTone } from "@/hooks/useOpticalWave";
import { useWidthMorph } from "@/hooks/useWidthMorph";
import { z } from "zod";

type Variant = "primary" | "secondary" | "ghost";

const variantClass: Record<Variant, string> = {
  primary: "bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90",
  secondary: "bg-[var(--surface-alt)] text-[var(--fg)] hover:bg-[var(--surface-hover)]",
  ghost: "bg-transparent text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]",
};

function hasPatchStep(press: unknown): boolean {
  if (typeof press !== "object" || press === null || !("steps" in press)) return false;
  const steps: unknown = press.steps;
  if (!Array.isArray(steps)) return false;
  return steps.some(
    (step: unknown) =>
      typeof step === "object" && step !== null && "type" in step && step.type === "custom_action" &&
      "name" in step && typeof step.name === "string" && /patch/i.test(step.name),
  );
}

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
    const [confirmed, setConfirmed] = useState(false);
    const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const btnRef = useRef<HTMLButtonElement | null>(null);
    useWidthMorph(btnRef, confirmed);
    const wave = useOpticalWave("signal");
    const labelLower = props.label.toLowerCase();
    const waveTone: WaveTone | null =
      hasPatchStep(press) || /(stress|patch|tighten|trim|cut)/.test(labelLower)
        ? "warm"
        : labelLower.includes("copy") || props.variant === "primary"
          ? "positive"
          : null;

    useEffect(
      () => () => {
        if (confirmTimer.current) clearTimeout(confirmTimer.current);
      },
      [],
    );

    const handlePress = (event: MouseEvent<HTMLButtonElement>) => {
      if (!press || isStreaming) return;
      if (waveTone) wave.trigger(event, waveTone);
      void triggerAction(props.label, formName, press);
      if (props.variant !== "primary") return;
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirmed(true);
      confirmTimer.current = setTimeout(() => {
        setConfirmed(false);
        confirmTimer.current = null;
      }, 900);
    };

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        ref={btnRef}
        type="button"
        onPointerDown={wave.onPointerDown}
        onClick={handlePress}
        disabled={isStreaming || !press}
        className={`forma-press inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] font-medium leading-none disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${variantClass[props.variant]}${waveTone ? " forma-wave-host" : ""}${waveTone && props.variant === "primary" ? " forma-wave-on-accent" : ""}`}
      >
        {confirmed && props.variant === "primary" ? (
          <Check aria-hidden="true" className="forma-merge-check h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)]" strokeWidth={2.4} />
        ) : null}
        <span key={confirmed ? "confirmed" : "idle"} className="forma-blur-swap">{props.label}</span>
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
      className="forma-reveal flex flex-wrap items-center gap-2 border-t border-[color:var(--line)] pt-2.5"
    >
      {renderNode(props.items ?? [])}
    </div>
  ),
});
