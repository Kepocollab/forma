/* Outil 10 · Prix au kilo (balance SVG à fléau orientable ±12°, unités g/kg/cl/L/pièce). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import {
  UNITS,
  type ScaleItemData,
  computeScaleVerdict,
  formatPerUnit,
  parseScaleItem,
  parseScalePaste,
} from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateScaleState } from "./argentState";
import { OutilFrame } from "../cadre/OutilFrame";
import { CURRENCY_SYMBOL, clamp, detectCurrency, num, parseNum, pop, prefersReduced } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";

const TOOL_ID = "kilo";

function blurOnEnterEsc(e: ReactKeyboardEvent<HTMLInputElement>): void {
  if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); }
}

function panTranslate(deg: number, side: "a" | "b"): string {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  if (side === "a") return `translate(${(120 - 120 * c).toFixed(2)}px,${(-120 * s).toFixed(2)}px)`;
  return `translate(${(120 * c - 120).toFixed(2)}px,${(120 * s).toFixed(2)}px)`;
}

export const UnitPriceScale = defineComponent({
  name: "UnitPriceScale",
  description:
    'Unit-price balance comparing item A and item B across g, kg, ml, cl, L, pièce ("Pâtes, petit paquet:2.49:500:g").',
  props: z.object({
    itemA: z.string().default("Pâtes, petit paquet:2.49:500:g"),
    itemB: z.string().default("Pâtes, grand paquet:4.29:1:kg"),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const currency = host?.currency ?? detectCurrency(`${props.itemA} ${props.itemB}`, lang);
    const sym = CURRENCY_SYMBOL[currency];
    const leadingSym = currency === "USD" || currency === "GBP" || lang === "en";
    const propsSig = JSON.stringify({ itemA: props.itemA, itemB: props.itemB, lang });

    const fallback = useCallback(() => {
      const defA: ScaleItemData = { name: fr ? "Pâtes, petit paquet" : "Small pasta pack", price: 2.49, qty: 500, unit: "g" };
      const defB: ScaleItemData = { name: fr ? "Pâtes, grand paquet" : "Large pasta pack", price: 4.29, qty: 1, unit: "kg" };
      return { a: parseScaleItem(props.itemA, defA), b: parseScaleItem(props.itemB, defB) };
    }, [propsSig, fr]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validateScaleState, fallback);
    const [drafts, setDrafts] = useState<Partial<Record<"a:p" | "a:q" | "b:p" | "b:q", string>>>({});

    const { pa, pb, verdict } = useMemo(
      () => computeScaleVerdict(model.a, model.b, lang),
      [model.a, model.b, lang],
    );
    const isIncompatible = Boolean(pa && pb && pa.base !== pb.base);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const beamRef = useRef<SVGGElement | null>(null);
    const panARef = useRef<SVGGElement | null>(null);
    const panBRef = useRef<SVGGElement | null>(null);
    const rafRef = useRef(0);
    useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

    const perAText = formatPerUnit(pa, currency, lang);
    const perBText = formatPerUnit(pb, currency, lang);

    const selection = useOutilSelection(["a", "b"]);
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".bl-tag, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onDown, true);
      return () => window.removeEventListener("pointerdown", onDown, true);
    }, [clearSelection]);

    const onSignature = useCallback(() => {
      if (prefersReduced() || !rootRef.current) return;
      cancelAnimationFrame(rafRef.current);
      const box = rootRef.current;
      box.classList.add("no-tr");
      const end = verdict.theta;
      const t1 = performance.now();
      const applyTilt = (deg: number) => {
        if (beamRef.current) beamRef.current.style.transform = `rotate(${deg.toFixed(2)}deg)`;
        if (panARef.current) panARef.current.style.transform = panTranslate(deg, "a");
        if (panBRef.current) panBRef.current.style.transform = panTranslate(deg, "b");
      };
      const step = (nowMs: number) => {
        const p = clamp((nowMs - t1) / 900, 0, 1);
        applyTilt(end + (-8 - end) * Math.exp(-5 * p) * Math.cos(p * 9.4) * (1 - p * 0.2));
        if (p < 1) { rafRef.current = requestAnimationFrame(step); return; }
        applyTilt(end);
        box.classList.remove("no-tr");
      };
      rafRef.current = requestAnimationFrame(step);
    }, [verdict.theta]);

    const selectedText = useMemo(() => {
      if (!selection.hasSelection) return "";
      const parts = (["a", "b"] as const)
        .filter((k) => selection.isSelected(k))
        .map((k) => `${k.toUpperCase()} · ${model[k].name} : ${formatPerUnit(k === "a" ? pa : pb, currency, lang)}`);
      return `${parts.join(" | ")} · ${verdict.text}`;
    }, [selection, model, pa, pb, verdict.text, currency, lang]);

    const canPaste = useCallback((text: string) => !readOnly && parseScalePaste(text) !== null, [readOnly]);
    const onPasteText = useCallback((text: string) => {
      const parsed = parseScalePaste(text);
      if (!parsed || readOnly) return;
      const targetKey: "a" | "b" = selection.isSelected("b") && !selection.isSelected("a") ? "b" : "a";
      commit({ ...model, [targetKey]: { ...model[targetKey], ...parsed } });
      setDrafts((d) => ({ ...d, [`${targetKey}:p`]: undefined, [`${targetKey}:q`]: undefined }));
    }, [readOnly, selection, model, commit]);

    return (
      <OutilFrame
        toolId={TOOL_ID}
        title={fr ? "Prix au kilo" : "Unit price"}
        ink="prussian"
        collapsedLabel={verdict.winner ? `${verdict.winner.toUpperCase()} −${verdict.diffPct} %` : (fr ? "Balance" : "Scale")}
        selectedText={selectedText}
        canPaste={canPaste}
        onPasteText={onPasteText}
        onSignature={onSignature}
      >
        <div ref={rootRef} className="obj paper bl">
          <svg className="bl-svg" viewBox="0 0 380 112" aria-hidden="true">
            <path className="bl-post" d="M190 28V100M160 104H220" data-sk="" />
            <g ref={beamRef} className="bl-beam" style={{ transform: `rotate(${verdict.theta.toFixed(2)}deg)` }}>
              <line x1="70" y1="28" x2="310" y2="28" data-sk="" />
            </g>
            <circle className="bl-pivot" cx="190" cy="28" r="4.5" />
            <g ref={panARef} className="bl-pan" data-k="a" style={{ transform: panTranslate(verdict.theta, "a") }}>
              <path d="M70 28L46 66M70 28L94 66" className="bl-str" />
              <path d="M36 66H104Q100 86 70 86Q40 86 36 66Z" className="bl-dish" data-sk="" />
              <text x="70" y="76" dominantBaseline="central">A</text>
            </g>
            <g ref={panBRef} className="bl-pan" data-k="b" style={{ transform: panTranslate(verdict.theta, "b") }}>
              <path d="M310 28L286 66M310 28L334 66" className="bl-str" />
              <path d="M276 66H344Q340 86 310 86Q280 86 276 66Z" className="bl-dish" data-sk="" />
              <text x="310" y="76" dominantBaseline="central">B</text>
            </g>
          </svg>

          <div className="bl-tags" data-no-drag="">
            {(["a", "b"] as const).map((k) => {
              const item = model[k];
              const pKey = `${k}:p` as const;
              const qKey = `${k}:q` as const;
              const pStr = drafts[pKey] ?? (item.price > 0 ? num(item.price, 2, lang) : "");
              const qStr = drafts[qKey] ?? (item.qty > 0 ? num(item.qty, 2, lang) : "");
              return (
                <div
                  key={k}
                  className={`bl-tag${verdict.winner === k ? " is-win" : ""}`}
                  data-k={k}
                  data-selected={selection.isSelected(k) ? "true" : undefined}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("input, button, label")) return;
                    selection.toggleSelect(k, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
                  }}
                >
                  <div className="bl-tag-h">
                    <button
                      type="button"
                      className="bl-letter"
                      aria-pressed={selection.isSelected(k)}
                      aria-label={fr ? `Sélectionner ${k.toUpperCase()}` : `Select ${k.toUpperCase()}`}
                      onClick={(e) => {
                        pop(e.currentTarget, 0.9);
                        selection.toggleSelect(k, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
                      }}
                    >
                      {k.toUpperCase()}
                    </button>
                    <span className="bl-name-wrap">
                      <input
                        className="bl-name"
                        disabled={readOnly}
                        value={item.name}
                        maxLength={22}
                        aria-label={`${fr ? "Produit" : "Product"} ${k.toUpperCase()}`}
                        onChange={(e) => commit({ ...model, [k]: { ...item, name: e.target.value } })}
                        onKeyDown={blurOnEnterEsc}
                      />
                    </span>
                  </div>
                  <div className="bl-fields" style={{ gap: 3, margin: "5px 0 4px" }}>
                    <label style={{ gap: 2 }}>
                      {leadingSym ? <span>{sym}</span> : null}
                      <input
                        className="num bl-price"
                        style={{ width: 40, textAlign: leadingSym ? "left" : "right" }}
                        inputMode="decimal"
                        disabled={readOnly}
                        value={pStr}
                        aria-label={`${fr ? "Prix" : "Price"} ${k.toUpperCase()}`}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setDrafts((d) => ({ ...d, [pKey]: raw }));
                          const parsed = parseNum(raw);
                          commit({ ...model, [k]: { ...item, price: parsed > 0 ? parsed : 0 } });
                        }}
                        onBlur={() => setDrafts((d) => ({ ...d, [pKey]: undefined }))}
                        onKeyDown={blurOnEnterEsc}
                      />
                      {!leadingSym ? <span>{sym}</span> : null}
                    </label>
                    <span className="bl-sep">{fr ? "pour" : "for"}</span>
                    <label>
                      <input
                        className="num bl-q"
                        style={{ width: 36 }}
                        inputMode="decimal"
                        disabled={readOnly}
                        value={qStr}
                        aria-label={`${fr ? "Quantité" : "Quantity"} ${k.toUpperCase()}`}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setDrafts((d) => ({ ...d, [qKey]: raw }));
                          const parsed = parseNum(raw);
                          commit({ ...model, [k]: { ...item, qty: parsed > 0 ? parsed : 0 } });
                        }}
                        onBlur={() => setDrafts((d) => ({ ...d, [qKey]: undefined }))}
                        onKeyDown={blurOnEnterEsc}
                      />
                    </label>
                    <button
                      type="button"
                      className="chip bl-unit"
                      disabled={readOnly}
                      data-u={item.unit}
                      aria-label={`${fr ? "Changer l'unité" : "Change unit"} (${item.unit === "pièce" && !fr ? "unit" : item.unit})`}
                      style={{ minWidth: 38, gap: 2, paddingInline: 6 }}
                      onClick={(e) => {
                        const nextUnit = UNITS[(UNITS.indexOf(item.unit) + 1) % UNITS.length] ?? "g";
                        pop(e.currentTarget, 0.9);
                        commit({ ...model, [k]: { ...item, unit: nextUnit } });
                      }}
                    >
                      <span>{item.unit === "pièce" && !fr ? "unit" : item.unit}</span>
                      {!readOnly ? <span aria-hidden="true" style={{ fontSize: 12, lineHeight: 1, opacity: 0.72 }}>▾</span> : null}
                    </button>
                  </div>
                  <div className="bl-per">
                    <b className="num" data-ink="">
                      <LiquidTime text={k === "a" ? perAText : perBText} running={false} done={false} />
                    </b>
                    <span className="bl-win">{fr ? "le moins cher" : "best value"}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            className="bl-verdict"
            data-ink=""
            data-error={isIncompatible ? "true" : undefined}
            role={isIncompatible ? "alert" : undefined}
            style={isIncompatible ? { color: "var(--verm)" } : undefined}
          >
            {verdict.text}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
