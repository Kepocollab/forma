/* 17 · Hydratation — grand verre gradué SVG (<g clipPath> fixe), formatLiters sans zéros superflus, onde 2 cycles. */
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-vivant.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { EASE, anim, clamp, emitOutilToast, formatLiters, nowMin, pop, prefersReduced } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { formatWaterSelection, parseWaterPaste } from "./vivantClipboard";
import { hydrateWaterState, readToolFallback, writeToolSnapshot } from "./vivantHydrate";
import { waterLevelY, waterPaceLine, waterTimelineX, type WaterState } from "./vivantLogic";
import { useRollReveal } from "./vivantMotion";
import { GLASS_PATH, WAVE_PATH } from "./vivantSvg";

const schema = z.object({
  goalMl: z.number().default(2000),
  drinks: z.array(z.number()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const WaterGlass = defineComponent({
  name: "WaterGlass",
  description:
    "Interactive daily hydration glass with SVG level, 8h-22h intake dots, +25 cl / +50 cl / Undo controls, and pace guidance. Pass goalMl, initial drinks in ml, reactive $state, and lang.",
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const uid = useId().replace(/:/g, "");
    const clipId = `wt-c-${uid}`;

    const goalMl = typeof props.goalMl === "number" && Number.isFinite(props.goalMl) ? clamp(Math.round(props.goalMl), 500, 5000) : 2000;
    const initDrinks = Array.isArray(props.drinks) ? props.drinks.filter((n): n is number => typeof n === "number" && Number.isFinite(n)) : [];
    const propsSig = JSON.stringify({ goalMl, initDrinks });

    const [fallback, setFallback] = useState<WaterState | null>(() => {
      if (streaming) return null;
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      return raw.startsWith("{") ? null : readToolFallback<WaterState>("eau", propsSig);
    });
    const wasStreamingRef = useRef(streaming);
    const prevSigRef = useRef(propsSig);

    useEffect(() => {
      if (streaming) {
        wasStreamingRef.current = true;
        return;
      }
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      if (raw.startsWith("{")) {
        wasStreamingRef.current = false;
        prevSigRef.current = propsSig;
        setFallback((prev) => (prev === null ? prev : null));
        return;
      }
      if (wasStreamingRef.current || prevSigRef.current !== propsSig) {
        wasStreamingRef.current = false;
        prevSigRef.current = propsSig;
        setFallback(readToolFallback<WaterState>("eau", propsSig));
      }
    }, [streaming, field.value, propsSig]);

    const waterState = hydrateWaterState(field.value, initDrinks, fallback);
    const selection = useOutilSelection(["summary"]);
    const btnsRoving = useRovingHighlight(".wt-btns button:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el?.closest(".wt-summary, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const waterRef = useRef<SVGGElement | null>(null);
    const waveRef = useRef<SVGGElement | null>(null);
    const streamRef = useRef<HTMLSpanElement | null>(null);
    const dotsRef = useRef<HTMLSpanElement | null>(null);
    const paceRef = useRef<HTMLDivElement | null>(null);
    const waveAnimRef = useRef<Animation | null>(null);
    const undoAnimRef = useRef<Animation | null>(null);
    const dotRafRef = useRef(0);
    const undoingRef = useRef(false);
    const drinksRef = useRef(waterState.drinks);
    drinksRef.current = waterState.drinks;

    const total = waterState.drinks.reduce((acc, d) => acc + d.ml, 0);
    const currentMin = nowMin();
    const volText = formatLiters(total, lang);
    const goalText = formatLiters(goalMl, lang);
    const paceText = waterPaceLine(total, currentMin, goalMl, lang).replace(/\b(glass(?:es)?)\s+(left)\b/i, "$1\u00A0$2");
    const paceMatch = paceText.match(/^(.*?)(\d+)(.*)$/);
    useRollReveal(paceRef, paceText.replace(/\d+/g, "#"));

    useEffect(() => () => {
      if (dotRafRef.current) cancelAnimationFrame(dotRafRef.current);
      waveAnimRef.current?.cancel();
      undoingRef.current = false;
      undoAnimRef.current?.cancel();
    }, []);

    const triggerRipple = useCallback(() => {
      const waveEl = waveRef.current;
      if (prefersReduced() || !waveEl || typeof waveEl.animate !== "function") return;
      waveAnimRef.current?.cancel();
      waveAnimRef.current = waveEl.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(65px)" }],
        { duration: 1200, iterations: 2, easing: "linear" },
      );
    }, []);

    const triggerPour = useCallback(() => {
      anim(streamRef.current, [{ transform: "scaleY(0)", opacity: 1 }, { transform: "scaleY(1)", opacity: 1, offset: 0.45 }, { transform: "scaleY(1)", opacity: 0 }], { duration: 420, easing: EASE.settle });
    }, []);

    const commit = useCallback(
      (next: WaterState) => {
        if (readOnly || streaming) return;
        setFallback(null);
        field.setValue(JSON.stringify(next));
        writeToolSnapshot("eau", propsSig, next);
      },
      [field, propsSig, readOnly, streaming],
    );

    const addDrink = useCallback((ml: number, buttonEl?: HTMLElement | null) => {
      if (readOnly || streaming) return;
      const nextDrinks = [...drinksRef.current, { t: nowMin(), ml }];
      if (buttonEl) pop(buttonEl, 0.92);
      triggerPour(); triggerRipple(); commit({ drinks: nextDrinks });
      if (dotRafRef.current) cancelAnimationFrame(dotRafRef.current);
      dotRafRef.current = window.requestAnimationFrame(() => { dotRafRef.current = 0; const lastDot = dotsRef.current?.lastElementChild; if (lastDot instanceof HTMLElement) pop(lastDot, 0.2); });
      if (total < goalMl && total + ml >= goalMl) emitOutilToast(fr ? `${goalText}. Objectif atteint.` : `${goalText}. Goal reached.`);
    }, [commit, fr, goalMl, goalText, readOnly, streaming, total, triggerPour, triggerRipple]);

    const onSignature = useCallback(() => {
      const waterEl = waterRef.current;
      if (prefersReduced() || !waterEl) return;
      waterEl.style.transition = "none";
      waterEl.style.transform = `translateY(${waterLevelY(0, goalMl).toFixed(1)}px)`;
      void waterEl.getBoundingClientRect();
      waterEl.style.transition = "";
      triggerPour();
      triggerRipple();
      window.requestAnimationFrame(() => {
        waterEl.style.transform = `translateY(${waterLevelY(total, goalMl).toFixed(1)}px)`;
      });
    }, [goalMl, total, triggerPour, triggerRipple]);

    const undoDrink = () => {
      if (readOnly || streaming || undoingRef.current || drinksRef.current.length === 0) return;
      const targetIdx = drinksRef.current.length - 1;
      triggerRipple();
      const lastDot = dotsRef.current?.lastElementChild;
      if (prefersReduced() || !(lastDot instanceof HTMLElement) || typeof lastDot.animate !== "function") {
        commit({ drinks: drinksRef.current.slice(0, targetIdx) });
        return;
      }
      undoingRef.current = true;
      const a = lastDot.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0)", opacity: 0 }], { duration: 160, easing: EASE.tactile, fill: "forwards" });
      undoAnimRef.current = a;
      const finish = () => {
        if (!undoingRef.current) return;
        undoingRef.current = false;
        undoAnimRef.current = null;
        commit({ drinks: drinksRef.current.filter((_, idx) => idx !== targetIdx) });
      };
      a.onfinish = finish;
      a.oncancel = finish;
    };

    const toggleSummary = () => (selection.isSelected("summary") ? selection.clearSelection() : selection.toggleSelect("summary"));
    const selectedText = selection.isSelected("summary") ? formatWaterSelection(total, goalMl, currentMin, lang) : "";

    return (
      <OutilFrame
        toolId="eau"
        title={fr ? "Hydratation" : "Hydration"}
        ink="forest"
        collapsedLabel={`${volText} / ${goalText}`}
        selectedText={selectedText}
        canPaste={(txt) => !readOnly && parseWaterPaste(txt) !== null}
        onPasteText={(txt) => {
          const ml = parseWaterPaste(txt);
          if (ml !== null) addDrink(ml);
        }}
        onSignature={onSignature}
      >
        <div
          {...(bindSource ? bindSource() : {})}
          className={`obj paper wt${total >= goalMl ? " is-full" : ""}`}
          data-testid="outil-eau"
        >
          <div className="wt-glass">
            <svg className="wt-svg" viewBox="0 0 160 196" aria-hidden="true">
              <defs><clipPath id={clipId}><path d={`${GLASS_PATH}Z`} /></clipPath></defs>
              <g clipPath={`url(#${clipId})`}>
                <g ref={waterRef} className="wt-water" style={{ transform: `translateY(${waterLevelY(total, goalMl).toFixed(1)}px)` }}>
                  <g ref={waveRef} className="wt-wave"><path d={WAVE_PATH} /></g>
                  <rect x="0" y="20" width="130" height="200" />
                </g>
              </g>
              <path className="wt-glass-l" d={GLASS_PATH} data-sk="" />
              <path className="wt-grad" d="M111 64h-9M108 104h-9M105 144h-9" data-sk="" />
              <text className="wt-gl" x="119" y="64" dominantBaseline="middle">{formatLiters(goalMl * 0.75, lang)}</text>
              <text className="wt-gl" x="119" y="104" dominantBaseline="middle">{formatLiters(goalMl * 0.5, lang)}</text>
              <text className="wt-gl" x="119" y="144" dominantBaseline="middle">{formatLiters(goalMl * 0.25, lang)}</text>
            </svg>
            <span ref={streamRef} className="wt-stream" aria-hidden="true" />
          </div>

          <div className="wt-side">
            <div
              className="wt-summary"
              role="button"
              tabIndex={0}
              aria-pressed={selection.isSelected("summary")}
              data-selected={selection.isSelected("summary") ? "true" : undefined}
              onClick={toggleSummary}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSummary(); } }}
              onContextMenu={() => { if (!selection.isSelected("summary")) selection.toggleSelect("summary"); }}
            >
              <div className="wt-amt">
                <span className="num wt-v" data-ink=""><LiquidTime text={volText} running={false} done={false} /></span>
                <span className="wt-of">{fr ? `sur ${goalText}` : `of ${goalText}`}</span>
              </div>
              <div ref={paceRef} className="wt-pace" data-ink="">
                {paceMatch ? (
                  <>{paceMatch[1]}<span className="num"><LiquidTime text={paceMatch[2] ?? ""} running={false} done={false} /></span>{paceMatch[3]}</>
                ) : paceText}
              </div>
            </div>

            <div
              ref={btnsRoving.containerRef} className="wt-btns forma-roving-host"
              onPointerMove={btnsRoving.onPointerMove} onPointerLeave={btnsRoving.onPointerLeave}
              onFocusCapture={btnsRoving.onFocusCapture} onBlurCapture={btnsRoving.onBlurCapture}
            >
              <RovingPill style={btnsRoving.pillStyle} />
              <button type="button" className="btn-primary" disabled={readOnly} onClick={(e: ReactMouseEvent<HTMLButtonElement>) => addDrink(250, e.currentTarget)}>{fr ? "+ 25 cl" : "+ 250 ml"}</button>
              <button type="button" className="chip" disabled={readOnly} onClick={(e: ReactMouseEvent<HTMLButtonElement>) => addDrink(500, e.currentTarget)}>{fr ? "+ 50 cl" : "+ 500 ml"}</button>
              <button
                type="button"
                className="link wt-undo"
                disabled={readOnly || waterState.drinks.length === 0}
                onClick={undoDrink}
              >
                {fr ? "Annuler" : "Undo"}
              </button>
            </div>

            <div className="wt-day" aria-label={fr ? "Verres de la journée" : "Drinks today"}>
              <div className="wt-track">
                <span className="wt-line" />
                <span className="wt-now" style={{ left: waterTimelineX(currentMin) }} />
                <span ref={dotsRef} className="wt-dots">
                  {waterState.drinks.map((d, idx) => <i key={idx} style={{ left: waterTimelineX(d.t) }} className={d.ml > 250 ? "is-big" : undefined} />)}
                </span>
              </div>
              <span className="wt-l0">{fr ? "8 h" : "8 AM"}</span>
              <span className="wt-l1">{fr ? "15 h" : "3 PM"}</span>
              <span className="wt-l2">{fr ? "22 h" : "10 PM"}</span>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
