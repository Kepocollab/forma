/**
 * Niveau 0 pure translation / unit-conversion reflex card:
 * zero header chrome, zero KPIs, calibrated Prussian hair-bar, and 1-click Copy.
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { action, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { cleanText, copyCanvasText } from "./canvasKit";

export const TranslateCard = defineComponent({
  name: "TranslateCard",
  description:
    'Niveau 0 pure translation or unit conversion bubble (translation, pair e.g. "EN -> FR", optional short nuance). Never add SurfaceHeader above it.',
  props: z.object({
    translation: z.string(),
    pair: z.string(),
    nuance: z.string().nullable().optional(),
    onCopy: action().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<number | null>(null);

    useEffect(() => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    }, []);

    const translation = cleanText(props.translation, 900);
    const pair = cleanText(props.pair, 40) || "→";
    const nuance = cleanText(props.nuance, 240);

    const handleCopy = () => {
      if (!translation) return;
      void copyCanvasText(translation);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => { timerRef.current = null; setCopied(false); }, 1400);
    };

    return (
      <article
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-translate-card"
        data-canvas-ink="prussian"
        data-ink="prussian"
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-trans-body">
          <p className="m-0">{translation}</p>
          {nuance ? <p className="tc-trans-nuance m-0">{nuance}</p> : null}
        </div>
        <footer className="tc-trans-foot">
          <span>{pair}</span>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!translation}
            data-copied={copied ? "true" : undefined}
            className="tc-pill-btn forma-press"
            aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy")}
          >
            <span className="forma-copy-icon" aria-hidden="true">
              <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
              <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
            </span>
            <span>{copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy")}</span>
          </button>
        </footer>
      </article>
    );
  },
});
