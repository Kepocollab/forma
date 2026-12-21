/**
 * Real interactive calculator eliminating dead sliders:
 * binds `FormulaVar` controls via 120 Hz `FormaRange`, evaluates `expr` with our zero-`eval`
 * recursive-descent parser, and animates outputs with `LiquidValue` (`LiquidTime`).
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { useCallback, useMemo, useRef } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { FormaRange } from "../interactive/FormaRange";
import { LiquidValue, useRangeDragActive } from "../interactive/interactiveMotion";
import { clampNum, cleanText, formatCanvasNum, readElementProps, useCanvasCopy } from "./canvasKit";
import { evalSafeFormula, normalizeFormulaKey } from "./formulaEval";

interface RawVar {
  readonly key?: unknown;
  readonly label?: unknown;
  readonly value?: unknown;
  readonly min?: unknown;
  readonly max?: unknown;
  readonly step?: unknown;
  readonly unit?: unknown;
}

interface CleanVar {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
}

function parseValuesMap(raw: unknown): Record<string, number> {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const nk = normalizeFormulaKey(k);
      if (nk && typeof v === "number" && Number.isFinite(v)) out[nk] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export const FormulaVar = defineComponent({
  name: "FormulaVar",
  description:
    "One numeric slider variable inside LiveFormula: key (identifier used in expr), label, default value, min, max, step, optional unit.",
  props: z.object({
    key: z.string(),
    label: z.string(),
    value: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    unit: z.string().nullable().optional(),
  }),
  component: () => null,
});

export const LiveFormula = defineComponent({
  name: "LiveFormula",
  description:
    'Live self-computing formula calculator with 120 Hz sliders (title, expr e.g. "tokens * rate", resultLabel, unit, vars: FormulaVar[], $values JSON string). Zero dead sliders.',
  props: z.object({
    title: z.string(),
    expr: z.string(),
    resultLabel: z.string(),
    unit: z.string(),
    vars: z.array(FormulaVar.ref),
    values: reactive(z.string()),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang = host?.lang ?? "fr";
    const fr = lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const valuesField = useStateField("values", props.values);
    const drag = useRangeDragActive();
    const { copiedKey, copy } = useCanvasCopy();

    const title = cleanText(props.title, 72) || (fr ? "Calculateur" : "Calculator");
    const expr = cleanText(props.expr, 240);
    const resultLabel = cleanText(props.resultLabel, 48) || (fr ? "Résultat" : "Result");
    const unit = cleanText(props.unit, 24);

    const vars = useMemo<CleanVar[]>(() => {
      const raw = readElementProps<RawVar>(props.vars, "FormulaVar");
      const seen = new Set<string>();
      const out: CleanVar[] = [];
      for (let i = 0; i < raw.length && out.length < 6; i += 1) {
        const r = raw[i]!;
        const key = normalizeFormulaKey(cleanText(r.key, 32));
        if (!key || !/^[A-Za-z_]/.test(key) || seen.has(key)) continue;
        seen.add(key);
        const min = Number.isFinite(Number(r.min)) ? Number(r.min) : 0;
        const rawMax = Number.isFinite(Number(r.max)) ? Number(r.max) : min + 100;
        const max = rawMax > min ? rawMax : min + 1;
        const step = Number.isFinite(Number(r.step)) && Number(r.step) > 0 ? Number(r.step) : 1;
        const value = clampNum(Number.isFinite(Number(r.value)) ? Number(r.value) : min, min, max);
        const label = cleanText(r.label, 42) || key || `Var ${i + 1}`;
        const vUnit = cleanText(r.unit, 16);
        out.push({ key, label, value, min, max, step, unit: vUnit });
      }
      return out;
    }, [props.vars]);

    const initialMap = useMemo(() => {
      const map: Record<string, number> = {};
      for (const v of vars) map[v.key] = v.value;
      return map;
    }, [vars]);
    const overrides = useMemo(() => parseValuesMap(valuesField.value), [valuesField.value]);
    const currentMap = useMemo(() => {
      const map: Record<string, number> = {};
      for (const v of vars) {
        const ov = overrides[v.key];
        map[v.key] = ov !== undefined ? clampNum(ov, v.min, v.max) : v.value;
      }
      return map;
    }, [vars, overrides]);

    const computed = useMemo(() => evalSafeFormula(expr, currentMap), [expr, currentMap]);
    const initialComputed = useMemo(() => evalSafeFormula(expr, initialMap), [expr, initialMap]);
    const isDirty = useMemo(() => vars.some((v) => Math.abs((currentMap[v.key] ?? v.value) - v.value) > 1e-6), [vars, currentMap]);
    const resetPresent = usePanelPresence(isDirty, 180);
    const formattedResult = computed !== null ? formatCanvasNum(computed, lang, 2) : "—";
    const resultText = unit ? (unit === "$" ? `$${formattedResult}` : `${formattedResult} ${unit}`) : formattedResult;
    const deltaInfo = useMemo(() => {
      if (!isDirty || computed === null || initialComputed === null) return null;
      const diff = computed - initialComputed;
      if (Math.abs(diff) <= 1e-6) return null;
      const sign = diff > 0 ? "+" : "−";
      const absDiff = Math.abs(diff);
      const isCurrency = unit === "€" || unit === "$" || unit === "£";
      if (isCurrency) {
        const num = formatCanvasNum(absDiff, lang, 2);
        return { text: unit === "$" ? `${sign}$${num}` : `${sign}${num} ${unit}`, neg: diff < 0 };
      }
      if (Math.abs(initialComputed) > 1e-6) {
        const pct = Math.round((absDiff / Math.abs(initialComputed)) * 100);
        if (pct > 0) return { text: `${sign}${pct} %`, neg: diff < 0 };
      }
      const num = formatCanvasNum(absDiff, lang, 2);
      return { text: unit ? `${sign}${num} ${unit}` : `${sign}${num}`, neg: diff < 0 };
    }, [isDirty, computed, initialComputed, unit, lang]);
    const deltaPresent = usePanelPresence(Boolean(deltaInfo), 180);
    const lastDeltaRef = useRef<{ text: string; neg: boolean } | null>(null);
    if (deltaInfo) lastDeltaRef.current = deltaInfo;
    const shownDelta = deltaInfo ?? lastDeltaRef.current;

    const updateVar = useCallback((key: string, nextVal: number) => {
      const next = { ...currentMap, [key]: nextVal };
      valuesField.setValue(JSON.stringify(next));
    }, [currentMap, valuesField]);
    const handleReset = useCallback(() => { valuesField.setValue("{}"); }, [valuesField]);
    const copied = copiedKey === "res";

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-live-formula"
        data-canvas-ink="forest"
        data-ink="forest"
        aria-label={title}
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-formula-hero">
          <div className="min-w-0">
            <h3 className="tc-title">{title}</h3>
            <span className="tc-meta">{resultLabel}</span>
          </div>
          <div className="tc-formula-right">
            <div className="tc-formula-actions">
              {deltaPresent && shownDelta ? (
                <span
                  className="tc-formula-delta"
                  data-testid="live-formula-delta"
                  data-sign={shownDelta.neg ? "neg" : "pos"}
                  data-closing={!deltaInfo ? "true" : undefined}
                  aria-hidden={!deltaInfo || undefined}
                >
                  <LiquidValue text={shownDelta.text} active={!drag.dragging} />
                </span>
              ) : null}
              <div className="tc-formula-result whitespace-nowrap" data-testid="live-formula-result" title={expr || undefined}>
                <LiquidValue text={resultText} active={!drag.dragging} />
              </div>
              <button
                type="button"
                data-testid="live-formula-copy"
                data-copied={copied ? "true" : undefined}
                disabled={computed === null}
                onClick={() => copy(resultText, "res")}
                className="tc-icon-copy-btn forma-press"
                aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier le résultat" : "Copy result")}
                title={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier le résultat" : "Copy result")}
              >
                <span className="forma-copy-icon" aria-hidden="true">
                  <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
                  <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
                </span>
              </button>
            </div>
            {resetPresent ? (
              <button
                type="button"
                data-testid="live-formula-reset"
                data-closing={!isDirty ? "true" : undefined}
                inert={!isDirty}
                onClick={handleReset}
                className="tc-pill-btn tc-formula-reset forma-press"
              >
                <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
                <span>{fr ? "Réinitialiser" : "Reset"}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="tc-formula-vars" onPointerDownCapture={drag.onPointerDownCapture}>
          {vars.map((v) => {
            const val = currentMap[v.key] ?? v.value;
            const dec = v.step < 1 ? Math.min(3, String(v.step).split(".")[1]?.length ?? 1) : 0;
            const valStr = formatCanvasNum(val, lang, dec);
            return (
              <div key={v.key} className="tc-formula-row">
                <div className="tc-formula-row-head">
                  <span>{v.label}</span>
                  <strong>
                    <LiquidValue text={v.unit ? `${valStr} ${v.unit}` : valStr} active={!drag.dragging} />
                  </strong>
                </div>
                <FormaRange
                  min={v.min}
                  max={v.max}
                  step={v.step}
                  value={val}
                  defaultValue={v.value}
                  ariaLabel={v.label}
                  onChange={(next) => updateVar(v.key, next)}
                />
              </div>
            );
          })}
        </div>
      </section>
    );
  },
});
