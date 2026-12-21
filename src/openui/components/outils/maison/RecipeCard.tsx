/* 13 · Fiche recette — bristol réglé, portions 1..12, arrondis culinaires, minuteur réel. */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import {
  EASE, OutilFrame, addSharedTimer, anim, clamp, emitOutilToast, flip, fly, pop, shake, useOutilSelection,
} from "../cadre";
import {
  DEFAULT_RECIPE_INGREDIENTS, DEFAULT_RECIPE_INGREDIENTS_EN, DEFAULT_RECIPE_STEPS, DEFAULT_RECIPE_STEPS_EN, extractStepTimerMinutes,
  fmtRecipeQty, parseRecipeIngredient, parseRecipePaste, scaleRecipeQty, type RecipeIngredient,
} from "./maisonLogic";
import { LiquidTime } from "../temps/LiquidTime";
import { useMaisonState } from "./maisonState";

interface RecipeState {
  readonly title: string;
  readonly servings: number;
  readonly baseServings: number;
  readonly ingredients: readonly RecipeIngredient[];
  readonly steps: readonly string[];
  readonly doneSteps: readonly number[];
  readonly isDefaultSteps: boolean;
}

const propsSchema = z.object({
  title: z.string().default("Crêpes"),
  servings: z.number().default(4),
  ingredients: z.array(z.string()).default([]),
  steps: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const RecipeCard = defineComponent({
  name: "RecipeCard",
  description:
    'Interactive bristol recipe card with culinary serving scaling (1..12), step checkboxes, and real timer launch to KitchenTimer. Pass title, servings, optional ingredients array, optional steps array, reactive $state initialized to "", and lang ("fr" | "en").',
  props: propsSchema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const fr = (props.lang ?? host?.lang ?? "fr") !== "en";
    const initTitle = props.title?.trim() || (fr ? "Crêpes" : "Crepes");
    const initServings = clamp(Math.round(Number.isFinite(props.servings) ? props.servings : 4), 1, 12);
    const rawIng = Array.isArray(props.ingredients) ? props.ingredients.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const rawSteps = Array.isArray(props.steps) ? props.steps.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const isDefaultProps =
      new Set(["crêpes", "crepes", "recette", "recipe"]).has(initTitle.toLowerCase()) &&
      initServings === 4 &&
      rawIng.length === 0 &&
      rawSteps.length === 0;
    const seedKey = `${initTitle}::${initServings}::${rawIng.join("|")}::${rawSteps.join("|")}`;

    const buildFromProps = useCallback((): RecipeState => {
      const parsedIng = rawIng.map(parseRecipeIngredient).filter((x): x is RecipeIngredient => x !== null);
      return {
        title: initTitle,
        servings: initServings,
        baseServings: parsedIng.length > 0 ? initServings : 4,
        ingredients: parsedIng.length > 0 ? parsedIng : (fr ? DEFAULT_RECIPE_INGREDIENTS : DEFAULT_RECIPE_INGREDIENTS_EN),
        steps: rawSteps.length > 0 ? rawSteps : (fr ? DEFAULT_RECIPE_STEPS : DEFAULT_RECIPE_STEPS_EN),
        doneSteps: [],
        isDefaultSteps: rawSteps.length === 0,
      };
    }, [initTitle, initServings, rawIng.join("|"), rawSteps.join("|"), fr]);

    const [state, commit] = useMaisonState<RecipeState>({
      toolId: "recette",
      field,
      seedKey,
      hasExplicitSeed: !isDefaultProps,
      buildFromProps,
    });

    const cardRef = useRef<HTMLDivElement | null>(null);
    const redRef = useRef<HTMLSpanElement | null>(null);
    const origTitleRef = useRef(state.title);

    const orderedIds = useMemo(() => [
      ...state.ingredients.map((_, i) => `ing:${i}`),
      ...state.steps.map((_, i) => `step:${i}`),
    ], [state.ingredients.length, state.steps.length]);
    const selection = useOutilSelection(orderedIds);
    const ingRoving = useRovingHighlight(".rp-ing li");
    const stepsRoving = useRovingHighlight(".rp-chk");
    const getIngEls = useCallback(
      () => Array.from(ingRoving.containerRef.current?.querySelectorAll<HTMLElement>(".rp-ing li") ?? []),
      [ingRoving.containerRef],
    );
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(".rp-ing li, .rp-steps li, .outil-ctx-menu")) return;
        clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const changeServings = (delta: number, btnEl: HTMLButtonElement) => {
      const next = clamp(state.servings + delta, 1, 12);
      if (next === state.servings) { shake(btnEl); return; }
      commit({ ...state, servings: next });
    };

    const toggleStep = (idx: number, chkEl: HTMLButtonElement) => {
      const exists = state.doneSteps.includes(idx);
      const doneSteps = exists ? state.doneSteps.filter((i) => i !== idx) : [...state.doneSteps, idx];
      commit({ ...state, doneSteps });
      pop(chkEl, 0.85);
    };

    const launchTimer = (mins: number, btnEl: HTMLButtonElement) => {
      pop(btnEl, 0.9);
      const dialEl = typeof document !== "undefined" ? document.querySelector<HTMLElement>('[data-outil-id="minuteur"] .tm-dial') : null;
      const label = state.title.trim() || (fr ? "Recette" : "Recipe");
      fly(btnEl, dialEl, [`${label} · ${mins} min`], () => {
        addSharedTimer({ label, seconds: mins * 60, source: "recette" });
        emitOutilToast(
          fr ? `Minuteur « ${label} » lancé : ${mins} min.` : `Timer "${label}" started: ${mins} min.`,
          "minuteur",
        );
      });
    };

    const selectedText = useMemo(() => {
      const lines: string[] = [];
      state.ingredients.forEach((ing, i) => {
        if (!selection.isSelected(`ing:${i}`)) return;
        const q = fmtRecipeQty(scaleRecipeQty(ing, state.servings, state.baseServings));
        lines.push(`${q}${ing.unit ? ` ${ing.unit}` : ""} ${ing.name}`.trim());
      });
      state.steps.forEach((step, i) => {
        if (selection.isSelected(`step:${i}`)) lines.push(`${i + 1}. ${step}`);
      });
      return lines.join("\n");
    }, [state, selection]);

    const onSignature = useCallback(() => {
      anim(redRef.current, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 420, easing: EASE.settle });
    }, []);

    return (
      <OutilFrame
        toolId="recette" title={state.title} ink="terra"
        collapsedLabel={`${state.title} · ${state.servings} ${fr ? "pers." : "serv."}`}
        selectedText={selectedText}
        canPaste={(txt) => parseRecipePaste(txt).length > 0}
        onPasteText={(txt) => {
          const added = parseRecipePaste(txt);
          if (added.length === 0) return;
          flip(getIngEls, () => flushSync(() => commit({ ...state, ingredients: [...state.ingredients, ...added] })));
          emitOutilToast(fr ? `${added.length} ingrédient(s) ajouté(s).` : `Added ${added.length} ingredient(s).`);
        }}
        onSignature={onSignature}
      >
        <div className="obj rp" data-sk-nocontour>
          <div ref={cardRef} className="rp-card" data-sk>
            <div className="rp-head">
              <div className="rp-title-wrap">
                <input
                  className="ttl rp-title" data-ink maxLength={28}
                  value={state.title} aria-label={fr ? "Recette" : "Recipe"}
                  onFocus={() => { origTitleRef.current = state.title; }}
                  onChange={(e) => commit({ ...state, title: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit({ ...state, title: origTitleRef.current }); e.currentTarget.blur(); }
                  }}
                  onBlur={() => {
                    const clean = state.title.trim();
                    const nextTitle = clean || (fr ? "Crêpes" : "Crepes");
                    if (nextTitle !== state.title) commit({ ...state, title: nextTitle });
                  }}
                />
              </div>
              <div className="rp-serv">
                <span className="sec">{fr ? "Pour" : "For"}</span>
                <div className="step">
                  <button type="button" className="step-b" aria-label={fr ? "Une personne de moins" : "One fewer serving"} onClick={(e) => changeServings(-1, e.currentTarget)}>−</button>
                  <span className="num rp-n" data-ink><LiquidTime text={String(state.servings)} running={false} done={false} /></span>
                  <button type="button" className="step-b" aria-label={fr ? "Une personne de plus" : "One more serving"} onClick={(e) => changeServings(1, e.currentTarget)}>+</button>
                </div>
                <span className="rp-pers">{fr ? "pers." : "serv."}</span>
              </div>
            </div>
            <span ref={redRef} className="rp-red" aria-hidden="true" />
            <div className="rp-cols">
              <div
                ref={ingRoving.containerRef} className="rp-ing-host forma-roving-host"
                onPointerMove={ingRoving.onPointerMove} onPointerLeave={ingRoving.onPointerLeave}
                onFocusCapture={ingRoving.onFocusCapture} onBlurCapture={ingRoving.onBlurCapture}
              >
              <RovingPill style={ingRoving.pillStyle} />
              <ul className="rp-ing" aria-label={fr ? "Ingrédients" : "Ingredients"} data-ink>
                {state.ingredients.map((ing, i) => {
                  const id = `ing:${i}`;
                  const qty = fmtRecipeQty(scaleRecipeQty(ing, state.servings, state.baseServings));
                  return (
                    <li
                      key={id} data-selected={selection.isSelected(id) ? "true" : undefined}
                      onMouseDown={(e) => { if (e.button === 2 && !selection.isSelected(id)) selection.toggleSelect(id); }}
                      onClick={(e) => selection.toggleSelect(id, e)}
                    >
                      <b className="num rp-q"><LiquidTime text={qty} running={false} done={false} /></b>{" "}
                      <span>{ing.unit ? `${ing.unit} ` : ""}{ing.name}</span>
                    </li>
                  );
                })}
              </ul>
              </div>
              <div
                ref={stepsRoving.containerRef}
                className="rp-steps-host forma-roving-host"
                onPointerMove={stepsRoving.onPointerMove} onPointerLeave={stepsRoving.onPointerLeave}
                onFocusCapture={stepsRoving.onFocusCapture} onBlurCapture={stepsRoving.onBlurCapture}
              >
              <RovingPill style={stepsRoving.pillStyle} />
              <ol className="rp-steps">
                {state.steps.map((step, k) => {
                  const id = `step:${k}`;
                  const done = state.doneSteps.includes(k);
                  const mins = extractStepTimerMinutes(step, k, state.isDefaultSteps);
                  return (
                    <li
                      key={id} className={done ? "is-done" : ""}
                      data-selected={selection.isSelected(id) ? "true" : undefined}
                      onMouseDown={(e) => { if (e.button === 2 && !selection.isSelected(id)) selection.toggleSelect(id); }}
                    >
                      <button
                        type="button" className="rp-chk" role="checkbox" aria-checked={done}
                        aria-label={fr ? `Étape ${k + 1}` : `Step ${k + 1}`}
                        onClick={(e) => { e.stopPropagation(); toggleStep(k, e.currentTarget); }}
                      >
                        {k + 1}
                      </button>
                      <span className="rp-s" onClick={(e) => selection.toggleSelect(id, e)}>
                        <span className="rp-s-txt">{step}</span>
                        {mins !== null ? (
                          <button
                            type="button" className="chip rp-timer"
                            onClick={(e) => { e.stopPropagation(); launchTimer(mins, e.currentTarget); }}
                          >
                            <svg viewBox="0 0 16 16" aria-hidden="true">
                              <circle cx="8" cy="9" r="5.2" />
                              <path d="M8 6.4V9l1.6 1M6.6 2.2h2.8" />
                            </svg>
                            {mins} min
                          </button>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
              </div>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
