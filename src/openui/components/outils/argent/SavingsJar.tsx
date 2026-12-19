/* Outil 09 · Tirelire objectif (bocal SVG, clipPath strictement sur <g> parent non transformé — Erreur #4). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import { jarFillY, parseSavingsPaste, savingsEta } from "./argentLogic";
import { isDefaultArgentProps } from "./argentParsers";
import { useAnimatedRoll, useArgentToolState } from "./argentShared";
import { validateSavingsState } from "./argentState";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState } from "../cadre/outilBudgetStore";
import { SkyNumberInput } from "../cadre/SkyNumberInput";
import { CURRENCY_SYMBOL, EASE, addDays, anim, clamp, detectCurrency, emitOutilToast, fmtDate, formatMoney, pop, prefersReduced, shake, today } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";

const TOOL_ID = "tirelire";
const JAR_PATH = "M50 30V40C50 47 26 50 22 64V170Q22 190 42 190H108Q128 190 128 170V64C124 50 100 47 100 40V30";

export const SavingsJar = defineComponent({
  name: "SavingsJar",
  description:
    'Glass savings jar for a target goal. Adjust weekly pace slider or type any amount to drop coins into the jar and recalculate arrival date.',
  props: z.object({
    goal: z.string().default("Vélo"),
    target: z.number().default(600),
    saved: z.number().default(240),
    weekly: z.number().default(25),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const uid = useId().replace(/:/g, "");
    const rawTarget = Math.max(10, props.target || 600);
    const initialWeekly = clamp(Math.round((props.weekly || 25) / 5) * 5, 5, 100);
    const initialSaved = Math.max(0, props.saved ?? 240);
    const initialGoal = props.goal || (fr ? "Vélo" : "Bike");
    const currency = host?.currency ?? detectCurrency(initialGoal, lang);
    const sym = CURRENCY_SYMBOL[currency];
    const leadingSym = currency === "USD" || currency === "GBP" || lang === "en";
    const fmt = useCallback((n: number) => formatMoney(n, currency, lang), [currency, lang]);
    const propsSig = JSON.stringify({ goal: initialGoal, target: rawTarget, saved: initialSaved, weekly: initialWeekly, lang });
    const [targetOverride, setTargetOverride] = useState<number | null>(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) return null;
      if (!isDefaultArgentProps(TOOL_ID, propsSig)) return null;
      const stored = loadLastToolState<{ readonly sig?: string }>(TOOL_ID);
      if (!stored?.sig) return null;
      try {
        const parsed = JSON.parse(stored.sig) as { target?: unknown };
        return typeof parsed.target === "number" && parsed.target >= 10 ? parsed.target : null;
      } catch { return null; }
    });
    const lastRawSigRef = useRef(propsSig);
    useEffect(() => {
      if (propsSig === lastRawSigRef.current) return;
      lastRawSigRef.current = propsSig;
      setTargetOverride(null);
    }, [propsSig]);
    const target = targetOverride ?? rawTarget;
    const persistSig = JSON.stringify({ goal: initialGoal, target, saved: initialSaved, weekly: initialWeekly, lang });

    const fallback = useCallback(() => ({ goal: initialGoal, saved: initialSaved, weekly: initialWeekly }), [initialGoal, initialSaved, initialWeekly]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validateSavingsState, fallback, persistSig);

    const modelRef = useRef(model);
    modelRef.current = model;
    const timersRef = useRef<Set<number>>(new Set());
    useEffect(() => () => { timersRef.current.forEach((id) => window.clearTimeout(id)); }, []);

    const fillRef = useRef<SVGGElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const lidRef = useRef<SVGRectElement | null>(null);
    const coinsDropRef = useRef<SVGGElement | null>(null);
    const dateRef = useRef<HTMLSpanElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [draft, setDraft] = useState("");
    useEffect(() => () => { coinsDropRef.current?.replaceChildren(); }, []);

    const fillY = jarFillY(model.saved, target);
    const done = model.saved >= target;
    const weeks = savingsEta(model.saved, target, model.weekly);
    const etaText = useMemo(() => {
      if (done) return fr ? "objectif atteint" : "goal reached";
      const arrival = addDays(today(), weeks * 7);
      if (fr) return `atteint le ${fmtDate(arrival, { day: "numeric", month: "long" })}`;
      return `by ${arrival.toLocaleDateString("en-US", { day: "numeric", month: "long" })}`;
    }, [done, weeks, fr]);

    const savedText = fmt(model.saved);
    useAnimatedRoll(dateRef, etaText, done ? 0 : -weeks);

    const liftLid = useCallback(() => {
      anim(lidRef.current, [{ transform: "none" }, { transform: "translateY(-10px) rotate(-10deg)", offset: 0.36 }, { transform: "none" }], { duration: 460, easing: EASE.settle });
    }, []);

    const dropCoin = useCallback((targetSaved: number, delay = 0) => {
      if (prefersReduced() || !svgRef.current || !coinsDropRef.current || typeof document === "undefined") return;
      const src = svgRef.current.querySelector<SVGGElement>(`#jr-coin-${uid}`);
      if (!src) return;
      const coin = src.cloneNode(true) as SVGGElement;
      coin.removeAttribute("id"); coin.setAttribute("class", "jr-coin-fall");
      coinsDropRef.current.append(coin);
      const n = coinsDropRef.current.childElementCount;
      const lx = 75 + Math.sin(n * 2.3) * 6.5, ly = jarFillY(targetSaved, target) - 6.4, spin = ((n % 3) - 1) * 14;
      const a = anim(coin, [
        { transform: "translate(75px,31px) rotate(-14deg) scale(.9)", opacity: 0, easing: EASE.fall },
        { transform: "translate(75px,39px) rotate(8deg) scale(1)", opacity: 1, offset: 0.12, easing: EASE.fall },
        { transform: `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px) rotate(${spin}deg) scale(1,.93)`, opacity: 1, offset: 0.68, easing: EASE.settle },
        { transform: `translate(${lx.toFixed(1)}px,${(ly - 4.2).toFixed(1)}px) rotate(${spin - 4}deg) scale(1.03,1)`, opacity: 1, offset: 0.8, easing: EASE.fall },
        { transform: `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px) rotate(${spin}deg) scale(1,.95)`, opacity: 1, offset: 0.9, easing: EASE.settle },
        { transform: `translate(${lx.toFixed(1)}px,${(ly + 1).toFixed(1)}px) rotate(${spin}deg) scale(.92,.86)`, opacity: 0 },
      ], { duration: 620, delay, fill: "both" });
      if (a) a.onfinish = () => coin.remove(); else coin.remove();
    }, [target, uid]);

    const addSavings = useCallback((amount: number) => {
      if (readOnly || !(amount > 0)) return;
      const cur = modelRef.current;
      const coins = clamp(Math.ceil(amount / 10), 1, 3);
      if (!prefersReduced()) liftLid();
      for (let k = 0; k < coins; k += 1) dropCoin(cur.saved, k * 90);
      const apply = () => {
        const latest = modelRef.current;
        const resolved = Math.min(target, latest.saved + amount);
        commit({ ...latest, saved: resolved });
        if (latest.saved < target && resolved >= target) {
          anim(lidRef.current, [{ transform: "none" }, { transform: "translate(-6px,-10px) rotate(-18deg)", offset: 0.4 }, { transform: "none" }], { duration: 520, easing: EASE.spring });
          emitOutilToast(fr ? "Objectif atteint. Bravo." : "Goal reached. Well done.");
        }
      };
      if (prefersReduced() || typeof window === "undefined") { apply(); return; }
      const id = window.setTimeout(() => { timersRef.current.delete(id); apply(); }, 380);
      timersRef.current.add(id);
    }, [readOnly, target, dropCoin, liftLid, commit, fr]);

    const submitAdd = useCallback(() => {
      const v = parseSavingsPaste(draft);
      if (v !== null) { addSavings(v); setDraft(""); inputRef.current?.blur(); return; }
      shake(inputRef.current?.closest<HTMLElement>(".sky-in-wrap") ?? null);
    }, [draft, addSavings]);

    const onSignature = useCallback(() => {
      if (prefersReduced() || !fillRef.current) return;
      const fill = fillRef.current;
      fill.style.transition = "none";
      fill.style.transform = `translateY(${jarFillY(0, target).toFixed(1)}px)`;
      fill.getBoundingClientRect();
      fill.style.transition = "";
      liftLid();
      [0, 140, 280].forEach((d) => dropCoin(modelRef.current.saved, d));
      const id = window.setTimeout(() => { timersRef.current.delete(id); fill.style.transform = `translateY(${jarFillY(modelRef.current.saved, target).toFixed(1)}px)`; }, 420);
      timersRef.current.add(id);
    }, [target, dropCoin, liftLid]);

    const selection = useOutilSelection(["goal"]);
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".jr-amt, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onDown, true);
      return () => window.removeEventListener("pointerdown", onDown, true);
    }, [clearSelection]);
    const selectedText = selection.isSelected("goal")
      ? (fr ? `${model.goal} : ${fmt(model.saved)} / ${fmt(target)} · ${fmt(model.weekly)}/sem.` : `${model.goal}: ${fmt(model.saved)} / ${fmt(target)} · ${fmt(model.weekly)}/wk`)
      : "";

    const canPaste = useCallback((text: string) => !readOnly && parseSavingsPaste(text) !== null, [readOnly]);
    const onPasteText = useCallback((text: string) => {
      const amount = parseSavingsPaste(text);
      if (amount !== null) addSavings(amount);
    }, [addSavings]);

    return (
      <OutilFrame toolId={TOOL_ID} title={fr ? "Tirelire objectif" : "Savings jar"} ink="prussian"
        collapsedLabel={`${fmt(model.saved)} / ${fmt(target)}`} selectedText={selectedText}
        canPaste={canPaste} onPasteText={onPasteText} onSignature={onSignature}>
        <div className={`obj paper jr${done ? " is-done" : ""}`}>
          <div className="jr-jar">
            <svg ref={svgRef} className="jr-svg" viewBox="0 0 150 200" aria-hidden="true">
              <defs>
                <clipPath id={`jr-c-${uid}`}><path d={`${JAR_PATH}Z`} /></clipPath>
                <linearGradient id={`jr-gf-${uid}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#F7DC88" /><stop offset=".48" stopColor="#DFAB3E" /><stop offset="1" stopColor="#B57C1E" />
                </linearGradient>
                <linearGradient id={`jr-ge-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#A66E14" /><stop offset=".5" stopColor="#E5B952" /><stop offset="1" stopColor="#8C5B0E" />
                </linearGradient>
                <g id={`jr-coin-${uid}`}>
                  <ellipse cx="0" cy="5.2" rx="11.2" ry="3.4" fill="#4E3204" opacity=".28" />
                  <ellipse cx="0" cy="3.2" rx="11.2" ry="3.9" fill={`url(#jr-ge-${uid})`} />
                  <ellipse cx="0" cy="1.7" rx="11.2" ry="3.9" fill={`url(#jr-ge-${uid})`} stroke="#8C5B0E" strokeWidth=".5" />
                  <ellipse cx="0" cy="0" rx="11.2" ry="3.9" fill={`url(#jr-gf-${uid})`} stroke="#B57C1E" strokeWidth=".45" />
                  <ellipse cx="0" cy="0" rx="8.1" ry="2.55" fill="none" stroke="#8C5B0E" strokeWidth=".65" opacity=".55" />
                  <ellipse cx="0" cy="0" rx="5.7" ry="1.55" fill="none" stroke="#FFF7D6" strokeWidth=".55" opacity=".65" />
                  <path d="M-7.6-1.5Q-2-3.8 6.6-1.8" fill="none" stroke="#FFF7D6" strokeWidth="1.05" strokeLinecap="round" opacity=".85" />
                </g>
                <linearGradient id={`jr-bg-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#C9932C" stopOpacity=".36" /><stop offset="1" stopColor="#7A5110" stopOpacity=".58" />
                </linearGradient>
                <pattern id={`jr-p-${uid}`} width="24" height="23" patternUnits="userSpaceOnUse" patternTransform="translate(0 6)">
                  <use href={`#jr-coin-${uid}`} x="12" y="4.8" />
                  <use href={`#jr-coin-${uid}`} x="0" y="13.9" />
                  <use href={`#jr-coin-${uid}`} x="24" y="13.9" />
                </pattern>
              </defs>
              {/* Erreur #4 : clipPath uniquement sur le <g> parent fixe non transformé. */}
              <g clipPath={`url(#jr-c-${uid})`}>
                <g ref={fillRef} className="jr-fill" style={{ transform: `translateY(${fillY.toFixed(1)}px)` }}>
                  <rect x="0" y="7" width="150" height="213" fill={`url(#jr-bg-${uid})`} />
                  <rect x="0" y="6" width="150" height="214" fill={`url(#jr-p-${uid})`} />
                  <use href={`#jr-coin-${uid}`} x="31" y="6.2" />
                  <use href={`#jr-coin-${uid}`} x="119" y="6.4" />
                  <use href={`#jr-coin-${uid}`} x="53" y="4.6" />
                  <use href={`#jr-coin-${uid}`} x="97" y="4.8" />
                  <use href={`#jr-coin-${uid}`} x="75" y="3.8" />
                </g>
                <g ref={coinsDropRef} className="jr-coins" />
              </g>
              <path className="jr-glass" d={JAR_PATH} data-sk="" />
              <rect ref={lidRef} className="jr-lid" x="42" y="14" width="66" height="16" rx="4" data-sk="" />
              <path className="jr-shine" d="M34 76V160" />
            </svg>
          </div>

          <div className="jr-side">
            <span className="jr-name-wrap">
              <input className="ttl jr-name" value={model.goal} disabled={readOnly} maxLength={18} data-ink=""
                aria-label={fr ? "Objectif" : "Goal"} onChange={(e) => commit({ ...model, goal: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }} />
            </span>
            <div className="jr-amt" data-no-drag="" data-selected={selection.isSelected("goal") ? "true" : undefined}
              onClick={(e) => selection.toggleSelect("goal", { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}>
              <span className="num jr-saved" data-ink=""><LiquidTime text={savedText} running={false} done={false} /></span>
              <span className="jr-of">{fr ? "sur" : "of"} {fmt(target)}</span>
            </div>
            <div className="jr-eta">
              <span className="sec">{fr ? "À ce rythme" : "At this pace"}</span>
              <span ref={dateRef} className="jr-date" data-ink="">{etaText}</span>
            </div>
            <label className="jr-rate" data-no-drag="">
              <span>{fr ? "Par semaine" : "Per week"}</span>
              <b className="num"><LiquidTime text={fmt(model.weekly)} running={false} done={false} /></b>
              <input className="range" type="range" min={5} max={100} step={5} disabled={readOnly} value={model.weekly}
                style={{ "--p": `${((model.weekly - 5) / 95) * 100}%` } as CSSProperties}
                aria-label={fr ? "Épargne par semaine" : "Weekly savings"}
                onChange={(e) => commit({ ...model, weekly: Number(e.target.value) })} />
            </label>
            <form className="jr-add" style={{ width: "100%", gap: 8 }} inert={readOnly ? true : undefined} onSubmit={(e) => { e.preventDefault(); submitAdd(); }}>
              {leadingSym ? (
                <span className="sky-in-wrap" data-no-drag="" style={{ flex: 1, minWidth: 0, width: "100%" }}>
                  <input ref={inputRef} className="sky-in-native num" style={{ paddingLeft: 21 }} type="text" inputMode="decimal"
                    value={draft} placeholder="0" aria-label={fr ? "Montant à ajouter au bocal" : "Amount to add to the jar"}
                    onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, "").slice(0, 7))}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitAdd(); } else if (e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }} />
                  <span className="sky-in-mirror num" aria-hidden="true">
                    <span className="sky-suf" style={{ marginLeft: 0, marginRight: 3 }}>{sym}</span>
                    {draft.length === 0 ? <span className="sky-ph">0</span> : Array.from(draft).map((ch, idx) => <span key={`${idx}-${ch}`} className="sky-ch">{ch}</span>)}
                  </span>
                </span>
              ) : (
                <div style={{ flex: 1, minWidth: 0, display: "grid" }}>
                  <SkyNumberInput value={draft} onChange={setDraft} onSubmit={submitAdd} suffix={sym} inputRef={inputRef}
                    ariaLabel={fr ? "Montant à ajouter au bocal" : "Amount to add to the jar"} />
                </div>
              )}
              <button type="submit" className="jr-add-b" style={{ flex: "none" }} disabled={readOnly} aria-label={fr ? "Ajouter à la tirelire" : "Add to the jar"}
                onClick={(e) => pop(e.currentTarget, 0.92)}>+</button>
            </form>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
