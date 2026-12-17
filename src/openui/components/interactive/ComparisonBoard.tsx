import { defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import type { ActionValue } from "../../types";
import { ComparisonContext } from "./comparisonContext";
import { OptionRow } from "./OptionRow";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";

export const ComparisonBoard = defineComponent({
  name: "ComparisonBoard",
  description:
    "A single-contour list of OptionRow blocks with one selected option. Bind selected to a $variable: clicking a row updates it immediately and fires that row's onSelect when present.",
  props: z.object({
    title: z.string(),
    selected: reactive(z.string()),
    items: z.array(OptionRow.ref),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const roving = useRovingHighlight('[role="radio"]');
    const selected = typeof field.value === "string" ? field.value : "";
    const select = (id: string, action?: ActionValue) => {
      field.setValue(id);
      if (action) void triggerAction(`Selected ${id}`, formName, action);
    };

    return (
      <section
        {...bind} {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <h3 className="px-0.5 text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
          {props.title}
        </h3>
        <div className="overflow-hidden rounded-[22px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div role="radiogroup" aria-label={props.title} ref={roving.containerRef} className="forma-roving-host divide-y divide-[color:var(--line)]"
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} className="forma-roving-flush" />
            <ComparisonContext.Provider value={{ selected, select }}>
              {renderNode(props.items ?? [])}
            </ComparisonContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
