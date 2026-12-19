/* 14 · Roue des corvées — disque intérieur tournant au pointeur, aimantation quart de tour, hachures SVG. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import "@/styles/outils-bill-edit.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame, emitOutilToast, pop, prefersReduced, useOutilSelection } from "../cadre";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import {
  DEFAULT_CHORES, DEFAULT_CHORES_EN, DEFAULT_PEOPLE, DEFAULT_PEOPLE_EN, assignChores, clampWheelLabel, isCleanOutilPaste, wheelArcPath, wheelSectorPath, wheelSpokesPath,
} from "./maisonHomeLogic";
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

    const [dragRot, setDragRot] = useState<number | null>(null);
    const [edit, setEdit] = useState<{ k: string; v: string } | null>(null);
    const [animMode, setAnimMode] = useState<"none" | "smooth" | "spin">("none");
    const dragRef = useRef<{ cx: number; cy: number; angle: number; rot: number } | null>(null);
    const spinTimerRef = useRef<number>(0);

    useEffect(() => () => window.clearTimeout(spinTimerRef.current), []);

    const count = Math.max(1, state.people.length);
    const stepDeg = 360 / count;
    const arcHalfSpan = Math.min(38, stepDeg / 2 - 6);
    const maxChoreChars = Math.max(5, Math.min(11, Math.floor(((2 * arcHalfSpan * Math.PI) / 180) * 84 / 8.2)));
    const maxPersonChars = count >= 5 ? 6 : 8;
    const activeRot = dragRot ?? state.rot;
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
      setAnimMode("none");
      dragRef.current = { cx, cy, angle: Math.atan2(e.clientX - cx, cy - e.clientY), rot: state.rot };
      setDragRot(state.rot);
    };

    const onSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      if (!d) return;
      let delta = Math.atan2(e.clientX - d.cx, d.cy - e.clientY) - d.angle;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      d.angle += delta;
      d.rot += (delta * 180) / Math.PI;
      setDragRot(d.rot);
    };

    const onSvgPointerEnd = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      const prevSnap = Math.round(state.rot / stepDeg);
      const s = Math.round(d.rot / stepDeg);
      const nextSteps = ((s % count) + count) % count;
      const weekChanged = nextSteps !== state.steps || s !== prevSnap;
      setAnimMode("smooth");
      setDragRot(null);
      commit({ ...state, rot: s * stepDeg, steps: nextSteps, doneKeys: weekChanged ? [] : state.doneKeys });
    };

    const advanceWeek = (deltaSteps = 1) => {
      const prevSnap = Math.round(state.rot / stepDeg);
      const nextRot = prevSnap * stepDeg + deltaSteps * stepDeg;
      const s = Math.round(nextRot / stepDeg);
      const nextSteps = ((s % count) + count) % count;
      const weekChanged = nextSteps !== state.steps || s !== prevSnap;
      setAnimMode("smooth");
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
      setAnimMode("none");
      setDragRot(state.rot - 360);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setAnimMode("spin");
          setDragRot(null);
          window.clearTimeout(spinTimerRef.current);
          spinTimerRef.current = window.setTimeout(() => setAnimMode("none"), 1150);
        });
      });
    }, [state.rot]);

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
      const clean = txt.trim();
      const colon = clean.match(/^([^:]+):\s*(.+)$/);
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
        toolId="corvees" title={title} ink="terra"
        collapsedLabel={fr ? `${doneCount}/${count} faites` : `${doneCount}/${count} done`}
        selectedText={selectedText}
        canPaste={isValidChorePaste}
        onPasteText={onPasteText}
        onSignature={onSignature}
      >
        <div className={`obj paper wh ${dragRot !== null && animMode === "none" ? "is-grab" : ""} ${animMode === "smooth" ? "is-smooth" : ""} ${animMode === "spin" ? "is-spin" : ""}`}>
          <div className="wh-wheel">
            <svg className="wh-svg" viewBox="0 0 220 220" onPointerDown={onSvgPointerDown} onPointerMove={onSvgPointerMove} onPointerUp={onSvgPointerEnd} onPointerCancel={onSvgPointerEnd}>
              <defs>
                <pattern id={`wh-h-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="6" className="wh-hatch-l" />
                </pattern>
                {state.chores.map((_, i) => {
                  const c = i * stepDeg;
                  const rev = c > 90 && c < 270;
                  return <path key={i} id={`wh-a-${uid}-${i}`} d={wheelArcPath(c, rev ? 92 : 84, rev, arcHalfSpan)} />;
                })}
              </defs>
              <circle className="wh-outer" cx="110" cy="110" r="104" data-sk />
              {state.chores.map((chore, i) => (
                <path key={`s-${i}`} className={`wh-done ${doneSet.has(`${state.steps}:${chore}`) ? "is-on" : ""}`} d={wheelSectorPath(i * stepDeg, stepDeg / 2)} fill={`url(#wh-h-${uid})`} />
              ))}
              <path className="wh-spokes" data-sk d={wheelSpokesPath(count, stepDeg, 70, 104, 0.5)} />
              {state.chores.map((chore, i) => (
                <text key={`c-${i}`} className="wh-chore"><textPath href={`#wh-a-${uid}-${i}`} startOffset="50%">{clampWheelLabel(chore, maxChoreChars)}</textPath></text>
              ))}
              <g className="wh-inner" tabIndex={0} role="slider" aria-label={fr ? "Rotation des corvées" : "Rotate chores"} aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={state.steps} aria-valuetext={whenLabel} style={{ transform: `rotate(${activeRot}deg)` }} onKeyDown={onInnerKeyDown}>
                <circle cx="110" cy="110" r="68" className="wh-disc" data-sk />
                <path className="wh-ispokes" d={wheelSpokesPath(count, stepDeg, 58, 66, 0.5)} />
                {state.people.map((person, i) => {
                  const rad = (i * stepDeg * Math.PI) / 180;
                  return <text key={`p-${i}`} className="wh-name" x={(110 + Math.sin(rad) * 39).toFixed(1)} y={(110 - Math.cos(rad) * 39).toFixed(1)} style={{ transform: `rotate(${-activeRot}deg)` }}>{clampWheelLabel(person, maxPersonChars)}</text>;
                })}
              </g>
              <circle className="wh-hub" cx="110" cy="110" r="9" />
            </svg>
          </div>
          <div className="wh-side">
            <div className="sec wh-when">{whenLabel}</div>
            <div
              ref={listRoving.containerRef} className="wh-list-host forma-roving-host"
              onPointerMove={listRoving.onPointerMove} onPointerLeave={onListPointerLeave}
              onFocusCapture={onListFocus} onBlurCapture={listRoving.onBlurCapture}
            >
            <RovingPill style={listRoving.pillStyle} />
            <ul className="wh-list" data-ink data-no-drag="">
              {assignments.map(([person, chore], i) => {
                const rowId = `p:${person}`, done = doneSet.has(`${state.steps}:${chore}`);
                const choreIdx = (((i + state.steps) % count) + count) % count;
                const pKey = `p-${i}`, cKey = `c-${i}`;
                return (
                  <li
                    key={`row-${i}`} className={done ? "is-done" : ""} data-selected={selection.isSelected(rowId) ? "true" : undefined}
                    onMouseDown={(e) => { if (e.button === 2 && !selection.isSelected(rowId)) selection.toggleSelect(rowId); }}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); selection.toggleSelect(rowId, e); return; }
                      if (!(e.target as HTMLElement).closest(".wh-chk, input")) selection.toggleSelect(rowId, e);
                    }}
                  >
                    <button type="button" className="wh-chk" role="checkbox" aria-checked={done} aria-label={fr ? `${chore} faite` : `${chore} done`} onClick={(e) => { e.stopPropagation(); toggleChoreDone(chore, e.currentTarget); }} />
                    <span className="wh-edit-wrap wh-person-wrap" onClick={(e) => e.stopPropagation()}>
                      <input type="text" className="wh-edit-in wh-edit-p" maxLength={20} aria-label={fr ? `Personne ${i + 1}` : `Person ${i + 1}`} value={edit?.k === pKey ? edit.v : person} onFocus={() => setEdit({ k: pKey, v: person })} onChange={(e) => { const v = e.target.value; setEdit({ k: pKey, v }); if (v.trim()) renamePerson(i, v.trim().slice(0, 20)); }} onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
                    </span>
                    <span className="wh-edit-wrap wh-chore-wrap" onClick={(e) => e.stopPropagation()}>
                      <input type="text" className="wh-edit-in wh-edit-c" maxLength={24} aria-label={fr ? `Corvée de ${person}` : `${person}'s chore`} value={edit?.k === cKey ? edit.v : chore} onFocus={() => setEdit({ k: cKey, v: chore })} onChange={(e) => { const v = e.target.value; setEdit({ k: cKey, v }); if (v.trim()) renameChore(choreIdx, chore, v.trim().slice(0, 24)); }} onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
                    </span>
                  </li>
                );
              })}
            </ul>
            </div>
            <div className="wh-actions" data-no-drag="">
              <button type="button" className="btn-primary wh-next" onClick={() => advanceWeek(1)}>{fr ? "Semaine suivante" : "Next week"}</button>
              <div className="outil-util-foot">
                <button type="button" className="outil-util-btn" data-testid="chore-copy-summary" onClick={() => { void writeClipboardSafe(assignments.map(([p, c]) => `${p} : ${c}`).join("\n")); emitOutilToast(fr ? "Résumé copié" : "Summary copied"); }}>{fr ? "Copier" : "Copy"}</button>
                <button type="button" className="outil-util-btn" data-testid="chore-reset" onClick={() => { setEdit(null); commit(buildFromProps()); }}>{fr ? "Réinitialiser" : "Reset"}</button>
              </div>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
