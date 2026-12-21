/**
 * Niveau 1 instant definition / lexical gloss card:
 * Newsreader serif term heading + calm metadata + crisp definition + optional nuance.
 * Stands alone for lexical words, or sits below `InkScene` when a sketch clarifies the concept.
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { Check, Copy } from "lucide-react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CanvasInkSchema, cleanText, isCanvasInk, resolveCanvasInk, useCanvasCopy } from "./canvasKit";

export const GlossCard = defineComponent({
  name: "GlossCard",
  description:
    'Niveau 1 instant word or concept definition card (term, meta e.g. "n. f. · physique", definition, optional nuance/example, optional ink). Pair below InkScene ONLY when a drawing clarifies the concept.',
  props: z.object({
    term: z.string(),
    meta: z.union([z.string(), z.number()]).nullable().optional(),
    definition: z.string(),
    nuance: z.string().nullable().optional(),
    ink: CanvasInkSchema.nullable().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const { copiedKey, copy } = useCanvasCopy();
    const term = cleanText(props.term, 96);
    const meta = typeof props.meta === "number" && Number.isFinite(props.meta)
      ? String(props.meta)
      : cleanText(props.meta, 84);
    const definition = cleanText(props.definition, 420);
    const rawNuance = cleanText(props.nuance, 240);
    const nuanceInk = rawNuance.toLowerCase();
    const nuanceAsInk = !isCanvasInk(props.ink) && isCanvasInk(nuanceInk);
    const ink = resolveCanvasInk(nuanceAsInk ? nuanceInk : props.ink, "ink");
    const nuance = nuanceAsInk ? "" : rawNuance;
    const copyPayload = definition ? `${term} — ${definition}` : term;
    const copied = copiedKey === "gloss";

    return (
      <article
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-gloss-card"
        data-canvas-ink={ink}
        data-ink={ink}
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-gloss-body">
          <div className="tc-gloss-row" data-has-meta={meta ? "true" : undefined}>
            <h3 className="tc-gloss-term">{term}</h3>
            {meta ? <span className="tc-gloss-meta">{meta}</span> : null}
            {copyPayload ? (
              <button
                type="button"
                data-testid="gloss-card-copy"
                data-copied={copied ? "true" : undefined}
                onClick={() => copy(copyPayload, "gloss")}
                className="tc-icon-copy-btn tc-gloss-copy forma-press"
                aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier la définition" : "Copy definition")}
                title={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier la définition" : "Copy definition")}
              >
                <span className="forma-copy-icon" aria-hidden="true">
                  <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
                  <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
                </span>
              </button>
            ) : null}
          </div>
          {definition ? <p className="tc-gloss-def">{definition}</p> : null}
          {nuance ? <p className="tc-gloss-nuance">{nuance}</p> : null}
        </div>
      </article>
    );
  },
});
