/* 18 · Habitudes — grille à tampons inclinés avec auréole d'encre, série en cours et signature colonne par colonne. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-vivant.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { daysFor, EASE, anim, dayIdx, flip, prefersReduced } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { formatHabitSelection, parseHabitPaste } from "./vivantClipboard";
import { hydrateHabitState, readToolFallback, writeToolSnapshot } from "./vivantHydrate";
import { habitStampTilt, habitStreak, type HabitState } from "./vivantLogic";

const schema = z.object({
  habits: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const HabitGrid = defineComponent({
  name: "HabitGrid",
  description:
    "Interactive 7-day habit stamp grid with ink ring feedback and current streaks. Pass habits (e.g. \"Marcher 20 min:9\"), reactive $state, and lang.",
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const rawHabits = Array.isArray(props.habits) ? props.habits.filter((h): h is string => typeof h === "string") : [];
    const propsSig = JSON.stringify(rawHabits);
    const t = dayIdx();

    const [fallback, setFallback] = useState<HabitState | null>(() => {
      if (streaming) return null;
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      return raw.startsWith("{") ? null : readToolFallback<HabitState>("habitudes", propsSig);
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
        setFallback(readToolFallback<HabitState>("habitudes", propsSig));
      }
    }, [streaming, field.value, propsSig]);

    const habitState = hydrateHabitState(field.value, rawHabits, t, fallback, lang);
    const days = daysFor(lang);
    const selection = useOutilSelection(habitState.habits.map((h) => h.id));
    const cellRoving = useRovingHighlight(".hb-c:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el?.closest(".hb-h, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const gridRef = useRef<HTMLDivElement | null>(null);
    const sigTimersRef = useRef<number[]>([]);

    const got = habitState.habits.reduce((acc, h) => acc + h.marks.slice(0, t + 1).filter(Boolean).length, 0);
    const weekText = `${got}/${habitState.habits.length * (t + 1)}`;

    useEffect(() => {
      return () => {
        sigTimersRef.current.forEach((id) => window.clearTimeout(id));
        sigTimersRef.current = [];
        gridRef.current?.querySelectorAll(".hb-ring").forEach((el) => el.remove());
      };
    }, []);

    const stampCell = useCallback((cellEl: HTMLElement | null) => {
      if (!cellEl || prefersReduced()) return;
      const stampEl = cellEl.querySelector<HTMLElement>(".hb-stamp");
      if (stampEl) {
        const r = stampEl.style.getPropertyValue("--r") || "0deg";
        anim(
          stampEl,
          [
            { transform: `scale(1.6) rotate(${r})`, opacity: 0 },
            { transform: `scale(.92) rotate(${r})`, opacity: 1, offset: 0.6 },
            { transform: `scale(1) rotate(${r})`, opacity: 1 },
          ],
          { duration: 260, easing: EASE.snap },
        );
      }
      const ring = document.createElement("i");
      ring.className = "hb-ring";
      cellEl.append(ring);
      if (typeof ring.animate === "function") {
        const a = ring.animate([{ transform: "scale(1)", opacity: 0.45 }, { transform: "scale(1.8)", opacity: 0 }], {
          duration: 360,
          easing: EASE.settle,
        });
        a.onfinish = () => ring.remove();
        a.oncancel = () => ring.remove();
      } else {
        ring.remove();
      }
    }, []);

    const commit = useCallback(
      (next: HabitState) => {
        if (readOnly || streaming) return;
        setFallback(null);
        field.setValue(JSON.stringify(next));
        writeToolSnapshot("habitudes", propsSig, next);
      },
      [field, propsSig, readOnly, streaming],
    );

    const onCellClick = (e: ReactMouseEvent<HTMLButtonElement>, hIdx: number, dIdx: number) => {
      if (readOnly || streaming || dIdx > t) return;
      const current = habitState.habits[hIdx];
      if (!current) return;
      const nextOn = !current.marks[dIdx];
      const nextHabits = habitState.habits.map((item, idx) =>
        idx === hIdx ? { ...item, marks: item.marks.map((m, k) => (k === dIdx ? nextOn : m)) } : item,
      );
      const cellEl = e.currentTarget;
      commit({ habits: nextHabits });
      if (nextOn) stampCell(cellEl);
    };

    const onSignature = useCallback(() => {
      if (prefersReduced() || !gridRef.current) return;
      sigTimersRef.current.forEach((id) => window.clearTimeout(id));
      sigTimersRef.current = [];
      gridRef.current.querySelectorAll(".hb-ring").forEach((el) => el.remove());
      const activeCells = Array.from(gridRef.current.querySelectorAll<HTMLElement>(".hb-c.is-on"))
        .sort((a, b) => Number(a.dataset.d ?? 0) - Number(b.dataset.d ?? 0));
      activeCells.forEach((cell, idx) => {
        sigTimersRef.current.push(window.setTimeout(() => stampCell(cell), idx * 70));
      });
    }, [stampCell]);

    return (
      <OutilFrame
        toolId="habitudes"
        title={fr ? "Habitudes" : "Habits"}
        ink="forest"
        collapsedLabel={weekText}
        selectedText={formatHabitSelection(selection.selectedIds, habitState.habits, t, lang)}
        canPaste={(txt) => !readOnly && parseHabitPaste(txt).length > 0}
        onPasteText={(txt) => {
          const additions = parseHabitPaste(txt);
          if (additions.length === 0) return;
          const base = habitState.habits.length;
          const extra = additions.map((a, i) => ({
            id: `h-${Date.now().toString(36)}-${base + i}`,
            label: a.label,
            prior: a.prior,
            marks: Array(7).fill(false) as boolean[],
          }));
          flip(
            () => Array.from(gridRef.current?.querySelectorAll<HTMLElement>(".hb-h, .hb-c, .hb-s") ?? []),
            () => flushSync(() => commit({ habits: [...habitState.habits, ...extra].slice(0, 8) })),
          );
        }}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper hb" data-testid="outil-habitudes">
          <div className="hb-head">
            <span className="hb-week">
              <b className="num" data-ink=""><LiquidTime text={weekText} running={false} done={false} /></b> {fr ? "cette semaine" : "this week"}
            </span>
          </div>

          <div
            ref={(el) => { gridRef.current = el; cellRoving.containerRef.current = el; }}
            className="hb-grid forma-roving-host" data-sk=""
            onPointerMove={cellRoving.onPointerMove} onPointerLeave={cellRoving.onPointerLeave}
            onFocusCapture={cellRoving.onFocusCapture} onBlurCapture={cellRoving.onBlurCapture}
          >
            <RovingPill style={cellRoving.pillStyle} />
            <span />
            {days.map((day, idx) => (
              <span key={idx} className={`hb-dh${idx === t ? " is-today" : ""}`} data-d={idx}>{day}</span>
            ))}
            <span className="hb-sh">{fr ? "Série" : "Streak"}</span>

            {habitState.habits.map((h, i) => {
              const streak = habitStreak(h.marks, t, h.prior);
              return (
                <div key={h.id} className="hb-row-group">
                  <button
                    type="button"
                    className="hb-h"
                    data-selected={selection.isSelected(h.id) ? "true" : undefined}
                    onClick={(e) => selection.toggleSelect(h.id, { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey })}
                    onContextMenu={() => { if (!selection.isSelected(h.id)) selection.toggleSelect(h.id); }}
                  >
                    <span className="hb-hl">{h.label}</span>
                  </button>
                  {days.map((dLabel, k) => {
                    const on = Boolean(h.marks[k]);
                    const future = k > t;
                    const cls = ["hb-c", on ? "is-on" : "", future ? "is-future" : "", k === t ? "is-today" : ""].filter(Boolean).join(" ");
                    return (
                      <button
                        key={k}
                        type="button"
                        className={cls}
                        data-h={i}
                        data-d={k}
                        disabled={future || readOnly}
                        aria-pressed={on}
                        aria-label={`${h.label}, ${dLabel}`}
                        onClick={(e) => onCellClick(e, i, k)}
                        onContextMenu={() => { if (!selection.isSelected(h.id)) selection.toggleSelect(h.id); }}
                      >
                        <i className="hb-stamp" style={{ "--r": `${habitStampTilt(i, k)}deg` } as CSSProperties}>
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 8.4l2.9 2.8L12.4 5" pathLength={1} className={on ? "forma-tick-draw" : "forma-tick"} /></svg>
                        </i>
                      </button>
                    );
                  })}
                  <b className={`num hb-s${streak ? "" : " is-zero"}`} data-h={i}>
                    <LiquidTime text={streak ? `${streak} ${fr ? "j" : "d"}` : "0"} running={false} done={false} />
                  </b>
                </div>
              );
            })}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
