/* 16 · Pilulier — boîte à 21 compartiments avec couvercles à charnière 3D, prises oubliées et vague diagonale. */
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-vivant.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { EASE, anim, dayIdx, daysFor, hm, nowMin, prefersReduced, shake } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { formatPillSelection, parsePillSlotsPaste } from "./vivantClipboard";
import { hydratePillState, readToolFallback, writeToolSnapshot } from "./vivantHydrate";
import { PILL_SLOTS, nextDose, slotLabel, type PillState } from "./vivantLogic";
import { useRollReveal } from "./vivantMotion";

const schema = z.object({
  slots: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const CELL_IDS: readonly string[] = Array.from({ length: 3 }, (_, r) =>
  Array.from({ length: 7 }, (_, d) => `${d}:${r}`),
).flat();
const SHORT_SLOTS_FR = ["Mat.", "Midi", "Soir"] as const;
const SHORT_SLOTS_EN = ["AM", "Noon", "PM"] as const;
const shortSlotLabel = (r: number, lang: "fr" | "en"): string => (lang === "en" ? SHORT_SLOTS_EN[r] : SHORT_SLOTS_FR[r]) ?? slotLabel(r, lang);

export const PillBox = defineComponent({
  name: "PillBox",
  description:
    "Interactive 21-compartment weekly pill organizer (Morning/Noon/Evening × 7 days) drawn by Trait. Pass slots (optional active slot names), reactive $state string, and lang (\"fr\" | \"en\").",
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const days = daysFor(lang);
    const slots = Array.isArray(props.slots) ? props.slots.filter((s): s is string => typeof s === "string") : [];
    const propsSig = JSON.stringify(slots);

    const t = dayIdx();
    const currentMin = nowMin();

    const [fallback, setFallback] = useState<PillState | null>(() => {
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      return raw.startsWith("{") ? null : readToolFallback<PillState>("pilulier", propsSig);
    });

    const pillState = hydratePillState(field.value, slots, t, currentMin, fallback);
    const selection = useOutilSelection(CELL_IDS);
    const cfgRoving = useRovingHighlight(".pl-cfg .chip:not(:disabled)");
    const gridRoving = useRovingHighlight(".pl-cell:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el?.closest(".pl-cell, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const gridRef = useRef<HTMLDivElement | null>(null);
    const nextRef = useRef<HTMLDivElement | null>(null);

    const nx = nextDose(pillState.taken, pillState.rowsOn, t, currentMin, lang);
    const nextText = nx ? nx.when : fr ? "rien de prévu" : "nothing due";
    const total = pillState.rowsOn.filter(Boolean).length * 7;
    const got = Object.keys(pillState.taken).filter((k) => {
      const r = Number(k.split(":")[1]);
      return pillState.rowsOn[r];
    }).length;
    const scoreText = `${got}/${total}`;

    useRollReveal(nextRef, nextText);

    const commit = useCallback(
      (next: PillState) => {
        if (readOnly || streaming) return;
        setFallback(null);
        field.setValue(JSON.stringify(next));
        writeToolSnapshot("pilulier", propsSig, next);
      },
      [field, propsSig, readOnly, streaming],
    );

    const onCellClick = (e: ReactMouseEvent<HTMLButtonElement>, d: number, key: string) => {
      if (readOnly || streaming) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        selection.toggleSelect(key, { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey });
        return;
      }
      if (d > t) {
        shake(e.currentTarget);
        return;
      }
      const nextTaken = { ...pillState.taken };
      if (Object.hasOwn(nextTaken, key)) delete nextTaken[key];
      else nextTaken[key] = hm(nowMin());
      selection.toggleSelect(key);
      commit({ ...pillState, taken: nextTaken });
    };

    const onSlotToggle = (e: ReactMouseEvent<HTMLButtonElement>, r: number) => {
      if (readOnly || streaming) return;
      if (pillState.rowsOn[r] && pillState.rowsOn.filter(Boolean).length <= 1) {
        shake(e.currentTarget);
        return;
      }
      const nextRows: [boolean, boolean, boolean] = [pillState.rowsOn[0], pillState.rowsOn[1], pillState.rowsOn[2]];
      nextRows[r] = !nextRows[r];
      commit({ ...pillState, rowsOn: nextRows });
    };

    const onSignature = useCallback(() => {
      if (prefersReduced() || !gridRef.current) return;
      gridRef.current.querySelectorAll<HTMLElement>(".pl-cell").forEach((cell) => {
        const lid = cell.querySelector<HTMLElement>(".pl-lid");
        if (!lid) return;
        const d = Number(cell.dataset.d ?? 0);
        const r = Number(cell.dataset.r ?? 0);
        const isOpen = cell.classList.contains("is-open");
        anim(
          lid,
          isOpen
            ? [{ transform: "rotateX(0deg)" }, { transform: "rotateX(-105deg)" }]
            : [{ transform: "rotateX(-105deg)" }, { transform: "rotateX(0deg)" }],
          { duration: 300, delay: (d + r) * 22, easing: EASE.morph, fill: "backwards" },
        );
      });
    }, []);

    return (
      <OutilFrame
        toolId="pilulier"
        title={fr ? "Pilulier" : "Pill box"}
        ink="forest"
        collapsedLabel={scoreText}
        selectedText={formatPillSelection(selection.selectedIds, pillState, t, currentMin, lang)}
        canPaste={(txt) => !readOnly && parsePillSlotsPaste(txt) !== null}
        onPasteText={(txt) => {
          const parsed = parsePillSlotsPaste(txt);
          if (parsed) commit({ ...pillState, rowsOn: parsed });
        }}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper pl" data-testid="outil-pilulier">
          <div className="pl-head">
            <div>
              <span className="sec">{fr ? "Prochaine prise" : "Next dose"}</span>
              <div ref={nextRef} className="pl-next" data-ink="">{nextText}</div>
            </div>
            <div className="pl-score">
              <b className="num" data-ink=""><LiquidTime text={scoreText} running={false} done={false} /></b>
              <span className="pl-score-sub">{fr ? "cette semaine" : "this week"}</span>
            </div>
          </div>

          <div className="pl-box" data-sk="">
            <div className="pl-days" aria-hidden="true">
              <span />
              {days.map((day, idx) => <span key={idx}>{day}</span>)}
            </div>
            <div
              ref={(el) => { gridRef.current = el; gridRoving.containerRef.current = el; }}
              className="pl-grid forma-roving-host"
              onPointerMove={gridRoving.onPointerMove} onPointerLeave={gridRoving.onPointerLeave}
              onFocusCapture={gridRoving.onFocusCapture} onBlurCapture={gridRoving.onBlurCapture}
            >
              <RovingPill style={gridRoving.pillStyle} />
              {PILL_SLOTS.map((_, r) => {
                const label = slotLabel(r, lang);
                const on = pillState.rowsOn[r];
                return (
                  <div key={r} className={`pl-row${on ? "" : " is-off"}`} data-r={r}>
                    <span className="pl-rl">
                      <span className="pl-rl-full">{label}</span>
                      <span className="pl-rl-short" aria-hidden="true">{shortSlotLabel(r, lang)}</span>
                    </span>
                    {days.map((dayChar, d) => {
                      const key = `${d}:${r}`;
                      const time = pillState.taken[key];
                      const has = Boolean(time);
                      const slotMin = PILL_SLOTS[r]?.[1] ?? 480;
                      const missed = Boolean(on) && !has && (d < t || (d === t && slotMin + 120 < currentMin));
                      const cls = ["pl-cell", has ? "is-open" : "", missed ? "is-missed" : "", d > t ? "is-future" : "", d === t ? "is-today" : ""].filter(Boolean).join(" ");
                      const aria = `${dayChar} ${label} : ${has ? (fr ? `pris à ${time}` : `taken at ${time}`) : missed ? (fr ? "oublié" : "missed") : (fr ? "à prendre" : "to take")}`;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={cls}
                          data-d={d}
                          data-r={r}
                          data-selected={selection.isSelected(key) ? "true" : undefined}
                          disabled={!on || readOnly}
                          aria-pressed={has}
                          aria-label={aria}
                          onClick={(e) => onCellClick(e, d, key)}
                          onContextMenu={() => { if (on && !selection.isSelected(key)) selection.toggleSelect(key); }}
                        >
                          <span className="pl-in">
                            <svg viewBox="0 0 12 12" aria-hidden="true">
                              <path d="M2.5 6.4l2.3 2.2L9.6 3.4" pathLength={1} className={has ? "forma-tick-draw" : "forma-tick"} />
                            </svg>
                            <span className="num pl-at">{time ?? ""}</span>
                          </span>
                          <span className="pl-lid" aria-hidden="true">
                            <svg className="pl-miss" data-visible={missed && !has ? "true" : undefined} viewBox="0 0 12 12" aria-hidden="true">
                              <path d="M3.5 3.5l5 5M8.5 3.5l-5 5" />
                            </svg>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            ref={cfgRoving.containerRef} className="pl-cfg forma-roving-host"
            aria-label={fr ? "Prises actives" : "Active doses"}
            onPointerMove={cfgRoving.onPointerMove} onPointerLeave={cfgRoving.onPointerLeave}
            onFocusCapture={cfgRoving.onFocusCapture} onBlurCapture={cfgRoving.onBlurCapture}
          >
            <RovingPill style={cfgRoving.pillStyle} />
            {PILL_SLOTS.map((_, r) => (
              <button key={r} type="button" className="chip" aria-pressed={pillState.rowsOn[r]} disabled={readOnly} onClick={(e) => onSlotToggle(e, r)}>
                {slotLabel(r, lang)}
              </button>
            ))}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
