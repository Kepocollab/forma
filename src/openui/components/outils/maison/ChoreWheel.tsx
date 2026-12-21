/* 14 · Roue des corvées — disque intérieur tournant au pointeur, aimantation quart de tour, hachures SVG. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import "@/styles/outils-bill-edit.css";
import { useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame, emitOutilToast, pop, prefersReduced, useOutilSelection } from "../cadre";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import {
  DEFAULT_CHORES, DEFAULT_CHORES_EN, DEFAULT_PEOPLE, DEFAULT_PEOPLE_EN, assignChores, isCleanOutilPaste,
} from "./maisonHomeLogic";
import { ChoreWheelSvg } from "./ChoreWheelSvg";
import { ChoreWheelList } from "./ChoreWheelList";
import { LiquidTime } from "../temps/LiquidTime";
import { CopyMorphIcon, useCopyFeedback } from "./maisonCopyMorph";
import { useMaisonState } from "./maisonState";

interface ChoreState { readonly people: readonly string[]; readonly chores: readonly string[]; readonly rot: number; readonly steps: number; readonly doneKeys: readonly string[]; }

const propsSchema = z.object({
  people: z.array(z.string()).default([]),
  chores: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

function isFocusVisible(el: Element | null): boolean {
  if (!el) return false;
  try { return el.matches(":focus-visible"); } catch { return false; }
}

export const ChoreWheel = defineComponent({
  name: "ChoreWheel",
  description:
    'Interactive rotating household chore wheel with pointer drag, quarter-turn snap, and weekly hatch checks. Pass optional people array, optional chores array, reactive $state initialized to "", and lang ("fr" | "en").',
  props: propsSchema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const fr = (props.lang ?? host?.lang ?? "fr") !== "en";
    const uid = useId().replace(/:/g, "");

    const rawPeople = Array.isArray(props.people) ? props.people.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const rawChores = Array.isArray(props.chores) ? props.chores.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const seedKey = `${rawPeople.join("|")}::${rawChores.join("|")}`;

    const buildFromProps = useCallback((): ChoreState => {
      const pList = rawPeople.length > 0 ? rawPeople : (fr ? DEFAULT_PEOPLE : DEFAULT_PEOPLE_EN);
      const cList = rawChores.length > 0 ? rawChores : (fr ? DEFAULT_CHORES : DEFAULT_CHORES_EN);
      const count = Math.max(2, Math.min(6, Math.min(pList.length, cList.length)));
      return { people: pList.slice(0, count), chores: cList.slice(0, count), rot: 0, steps: 0, doneKeys: [] };
    }, [seedKey, fr]);

    const [state, commit] = useMaisonState<ChoreState>({ toolId: "corvees", field, seedKey, hasExplicitSeed: rawPeople.length > 0 || rawChores.length > 0, buildFromProps });

    const [edit, setEdit] = useState<{ k: string; v: string; orig: string } | null>(null);
    const { copied, triggerCopy } = useCopyFeedback(1200);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const innerRef = useRef<SVGGElement | null>(null);
    const nameRefs = useRef<(SVGTextElement | null)[]>([]);
    const dragRef = useRef<{ pointerId: number; cx: number; cy: number; angle: number; rot: number } | null>(null);
    const spinTimerRef = useRef<number>(0);
    const sigRafRef = useRef<number[]>([]);
    const stateRef = useRef(state);
    stateRef.current = state;
    const commitRef = useRef(commit);
    commitRef.current = commit;

    const applyWheelRot = useCallback((deg: number) => {
      if (innerRef.current) innerRef.current.style.transform = `rotate(${deg}deg)`;
      nameRefs.current.forEach((n) => { if (n) n.style.transform = `rotate(${-deg}deg)`; });
    }, []);
    const setWheelMode = useCallback((mode: "none" | "grab" | "smooth" | "spin") => {
      const el = rootRef.current;
      if (!el) return;
      el.classList.remove("is-grab", "is-smooth", "is-spin");
      if (mode !== "none") el.classList.add(`is-${mode}`);
    }, []);

    useEffect(() => () => {
      window.clearTimeout(spinTimerRef.current);
      sigRafRef.current.forEach((id) => window.cancelAnimationFrame(id));
      sigRafRef.current = [];
    }, []);

    const count = Math.max(1, state.people.length);
    const stepDeg = 360 / count;
    const arcHalfSpan = Math.min(38, stepDeg / 2 - 6);
    const maxChoreChars = Math.max(5, Math.min(11, Math.floor(((2 * arcHalfSpan * Math.PI) / 180) * 84 / 8.2)));
    const maxPersonChars = count >= 5 ? 6 : 8;
    const assignments = useMemo(() => assignChores(state.steps, state.people, state.chores), [state.steps, state.people, state.chores]);
    const selection = useOutilSelection(useMemo(() => assignments.map(([person]) => `p:${person}`), [assignments]));
    const listRoving = useRovingHighlight(".wh-list li");
    const onListFocus = (e: ReactFocusEvent<HTMLDivElement>) => {
      const target = e.target instanceof Element ? e.target : null;
      const row = target?.closest(".wh-list li") ?? null;
      if (row && isFocusVisible(target)) { listRoving.showAt(row); return; }
      listRoving.onFocusCapture(e);
    };
    const onListPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (active && listRoving.containerRef.current?.contains(active) && isFocusVisible(active)) return;
      listRoving.onPointerLeave(e);
    };
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest(".wh-list li, .outil-ctx-menu")) clearSelection(); };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);
    const doneSet = useMemo(() => new Set(state.doneKeys), [state.doneKeys]);
    const renamePerson = (idx: number, next: string) => commit({ ...state, people: state.people.map((p, i) => (i === idx ? next : p)) });
    const renameChore = (choreIdx: number, prev: string, next: string) => {
      const suffix = `:${prev}`;
      const doneKeys = state.doneKeys.map((k) => (k.endsWith(suffix) ? `${k.slice(0, -suffix.length)}:${next}` : k));
      commit({ ...state, chores: state.chores.map((c, i) => (i === choreIdx ? next : c)), doneKeys });
    };

    const onSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (Math.hypot(e.clientX - cx, e.clientY - cy) > (r.width / 220) * 74) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setWheelMode("grab");
      dragRef.current = { pointerId: e.pointerId, cx, cy, angle: Math.atan2(e.clientX - cx, cy - e.clientY), rot: stateRef.current.rot };
      applyWheelRot(stateRef.current.rot);
    };

    const onSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      if (!d) return;
      let delta = Math.atan2(e.clientX - d.cx, d.cy - e.clientY) - d.angle;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      d.angle += delta;
      d.rot += (delta * 180) / Math.PI;
      applyWheelRot(d.rot);
    };

    const finishDrag = useCallback((cancel: boolean) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      const svg = svgRef.current;
      if (svg?.hasPointerCapture?.(d.pointerId)) {
        try { svg.releasePointerCapture(d.pointerId); } catch { /* capture already lost */ }
      }
      const cur = stateRef.current;
      const n = Math.max(1, cur.people.length);
      const deg = 360 / n;
      setWheelMode("smooth");
      if (cancel) { applyWheelRot(cur.rot); return; }
      const prevSnap = Math.round(cur.rot / deg);
      const s = Math.round(d.rot / deg);
      const nextSteps = ((s % n) + n) % n;
      const weekChanged = nextSteps !== cur.steps || s !== prevSnap;
      applyWheelRot(s * deg);
      commitRef.current({ ...cur, rot: s * deg, steps: nextSteps, doneKeys: weekChanged ? [] : cur.doneKeys });
    }, [applyWheelRot, setWheelMode]);

    useEffect(() => {
      if (typeof window === "undefined") return;
      const onBlur = () => finishDrag(true);
      window.addEventListener("blur", onBlur);
      return () => window.removeEventListener("blur", onBlur);
    }, [finishDrag]);

    const advanceWeek = (deltaSteps = 1) => {
      const prevSnap = Math.round(state.rot / stepDeg);
      const nextRot = prevSnap * stepDeg + deltaSteps * stepDeg;
      const s = Math.round(nextRot / stepDeg);
      const nextSteps = ((s % count) + count) % count;
      const weekChanged = nextSteps !== state.steps || s !== prevSnap;
      setWheelMode("smooth");
      applyWheelRot(nextRot);
      commit({ ...state, rot: nextRot, steps: nextSteps, doneKeys: weekChanged ? [] : state.doneKeys });
    };

    const onInnerKeyDown = (e: ReactKeyboardEvent<SVGGElement>) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); advanceWeek(1); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); advanceWeek(-1); }
    };

    const toggleChoreDone = (chore: string, btnEl: HTMLButtonElement) => {
      const k = `${state.steps}:${chore}`;
      const doneKeys = doneSet.has(k) ? state.doneKeys.filter((x) => x !== k) : [...state.doneKeys, k];
      commit({ ...state, doneKeys });
      pop(btnEl, 0.8);
    };

    const onSignature = useCallback(() => {
      if (prefersReduced()) return;
      sigRafRef.current.forEach((id) => window.cancelAnimationFrame(id));
      setWheelMode("none");
      applyWheelRot(stateRef.current.rot - 360);
      const r1 = window.requestAnimationFrame(() => {
        const r2 = window.requestAnimationFrame(() => {
          setWheelMode("spin");
          applyWheelRot(stateRef.current.rot);
          window.clearTimeout(spinTimerRef.current);
          spinTimerRef.current = window.setTimeout(() => setWheelMode("none"), 1150);
        });
        sigRafRef.current = [r2];
      });
      sigRafRef.current = [r1];
    }, [applyWheelRot, setWheelMode]);

    const whenLabel = state.steps === 0 ? (fr ? "Cette semaine" : "This week")
      : state.steps === 1 ? (fr ? "Semaine prochaine" : "Next week")
        : (fr ? `Dans ${state.steps} semaines` : `In ${state.steps} weeks`);

    const doneCount = assignments.filter(([, c]) => doneSet.has(`${state.steps}:${c}`)).length;
    const selectedText = useMemo(
      () => assignments.filter(([p]) => selection.isSelected(`p:${p}`)).map(([p, c]) => `${p} : ${c}`).join("\n"),
      [assignments, selection],
    );

    const isValidChorePaste = (txt: string): boolean => {
      const trimmed = txt.trim();
      if (!trimmed || trimmed.length > 40 || /[\r\n]/.test(trimmed)) return false;
      if (!isCleanOutilPaste(trimmed)) return false;
      const colon = trimmed.match(/^([^:]+):\s*(.+)$/);
      return colon ? isCleanOutilPaste(colon[2] ?? "") : true;
    };

    const onPasteText = (txt: string) => {
      if (!isValidChorePaste(txt)) return;
      const clean = txt.trim(), colon = clean.match(/^([^:]+):\s*(.+)$/);
      const targetChoreName = colon?.[2]?.trim() || clean;
      const selPerson = selection.selectedIds[0]?.replace(/^p:/, "");
      const pair = selPerson ? assignments.find(([p]) => p === selPerson) : undefined;
      const idx = pair ? Math.max(0, state.chores.indexOf(pair[1])) : 0;
      commit({ ...state, chores: state.chores.map((c, i) => (i === idx ? targetChoreName : c)) });
      emitOutilToast(fr ? `Corvée mise à jour : ${targetChoreName}` : `Updated chore: ${targetChoreName}`);
    };
    const title = fr ? "Roue des corvées" : "Chore wheel";
    return (
      <OutilFrame
        toolId="corvees" title={title} ink="terra" collapsedLabel={fr ? `${doneCount}/${count} faites` : `${doneCount}/${count} done`}
        selectedText={selectedText} canPaste={isValidChorePaste} onPasteText={onPasteText} onSignature={onSignature}
      >
        <div ref={rootRef} className="obj paper wh">
          <ChoreWheelSvg
            uid={uid} svgRef={svgRef} innerRef={innerRef} nameRefs={nameRefs}
            people={state.people} chores={state.chores} steps={state.steps} rot={state.rot}
            count={count} stepDeg={stepDeg} arcHalfSpan={arcHalfSpan}
            maxChoreChars={maxChoreChars} maxPersonChars={maxPersonChars}
            doneSet={doneSet} whenLabel={whenLabel} fr={fr}
            onPointerDown={onSvgPointerDown} onPointerMove={onSvgPointerMove}
            onPointerUp={() => finishDrag(false)} onPointerCancel={() => finishDrag(true)}
            onLostPointerCapture={() => finishDrag(true)} onInnerKeyDown={onInnerKeyDown}
          />
          <div className="wh-side">
            <div className="sec wh-when">{state.steps >= 2 ? (fr ? <>Dans <LiquidTime text={String(state.steps)} running={false} done={false} /> semaines</> : <>In <LiquidTime text={String(state.steps)} running={false} done={false} /> weeks</>) : whenLabel}</div>
            <ChoreWheelList
              roving={listRoving} onPointerLeave={onListPointerLeave} onFocusCapture={onListFocus}
              assignments={assignments} steps={state.steps} count={count} doneSet={doneSet}
              edit={edit} setEdit={setEdit} fr={fr}
              isSelected={selection.isSelected} toggleSelect={selection.toggleSelect}
              onToggleDone={toggleChoreDone} onRenamePerson={renamePerson} onRenameChore={renameChore}
            />
            <div className="wh-actions" data-no-drag="">
              <button type="button" className="btn-primary wh-next" onClick={() => advanceWeek(1)}>{fr ? "Semaine suivante" : "Next week"}</button>
              <div className="outil-util-foot">
                <button type="button" className="outil-util-btn" data-testid="chore-copy-summary" data-copied={copied ? "true" : undefined} onClick={() => { void writeClipboardSafe(assignments.map(([p, c]) => `${p} : ${c}`).join("\n")); triggerCopy(); emitOutilToast(fr ? "Résumé copié" : "Summary copied"); }}><CopyMorphIcon /><span>{fr ? "Copier" : "Copy"}</span></button>
                <button type="button" className="outil-util-btn" data-testid="chore-reset" onClick={() => { setEdit(null); commit(buildFromProps()); }}>{fr ? "Réinitialiser" : "Reset"}</button>
              </div>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
