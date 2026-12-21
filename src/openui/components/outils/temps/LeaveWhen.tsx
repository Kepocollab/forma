/* 03 · LeaveWhen — Billet composté, trajet, marge et talon compte à rebours vivant. */
import { useCallback, useEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-temps.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { anim, dur, EASE, hm, nowMin, pop } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import {
  LEAVE_MARGINS, LEAVE_MODES, TK_PATH, formatLeaveCopy, leaveAt, parseHmToMin,
  parseLeavePaste, parseToolJson, type LeaveModeKey, type LeavePersistedState, type TempsLang,
} from "./tempsLogic";
import { LiquidTime } from "./LiquidTime";
import { useRollReveal } from "../vivant/vivantMotion";

const schema = z.object({
  event: z.string().default("Dentiste"),
  at: z.string().default(""),
  mode: z.enum(["walk", "bike", "bus", "car"]).default("bus"),
  margin: z.number().default(10),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

function buildInitialState(
  rawState: string | undefined,
  event: string,
  atStr: string,
  mode: LeaveModeKey,
  margin: number,
  lang: TempsLang,
  allowDefaultRestore = true,
): LeavePersistedState {
  const cleanEvent = event.trim() || (lang === "fr" ? "Dentiste" : "Dentist");
  const cleanMargin = LEAVE_MARGINS.includes(margin as 0 | 5 | 10 | 15) ? margin : 10;
  const seedKey = `${cleanEvent}|${atStr}|${mode}|${cleanMargin}|${lang}`;
  const fromField = parseToolJson<LeavePersistedState>(rawState);
  if (fromField && typeof fromField.at === "number") return fromField;
  if (allowDefaultRestore) {
    const fromDisk = loadLastToolState<LeavePersistedState>("partir");
    const isDefault = (cleanEvent === "Rendez-vous" || cleanEvent === "Appointment") && atStr.trim() === "" && mode === "bus" && cleanMargin === 10;
    if (fromDisk && typeof fromDisk.at === "number" && (fromDisk.seedKey === seedKey || isDefault)) return fromDisk;
  }
  const parsedAt = atStr.trim() ? parseHmToMin(atStr) : null;
  const fallbackAt = Math.ceil((nowMin() + 110) / 5) * 5;
  return { seedKey, event: cleanEvent, at: parsedAt ?? fallbackAt, mode, margin: cleanMargin };
}

export const LeaveWhen = defineComponent({
  name: "LeaveWhen",
  description:
    'Punched departure ticket with live countdown stub, transport modes, and buffer margin. Pass event, at ("HH:MM" or ""), mode ("walk" | "bike" | "bus" | "car"), margin (0|5|10|15), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const lang: TempsLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const [ticket, setTicket] = useState<LeavePersistedState>(() =>
      buildInitialState(typeof field.value === "string" ? field.value : undefined, props.event, props.at, props.mode, props.margin, lang),
    );
    const [, setClockTick] = useState(0);
    const seedKey = `${props.event.trim() || (fr ? "Dentiste" : "Dentist")}|${props.at}|${props.mode}|${LEAVE_MARGINS.includes(props.margin as 0 | 5 | 10 | 15) ? props.margin : 10}|${lang}`;
    const lastSeedRef = useRef(seedKey);
    const lastSavedRef = useRef("");
    const rootRef = useRef<HTMLDivElement | null>(null);
    const holeRef = useRef<HTMLSpanElement | null>(null);
    const inRef = useRef<HTMLDivElement | null>(null);
    const origEventRef = useRef(ticket.event);

    const selection = useOutilSelection(["stub"]);
    const clearSelection = selection.clearSelection;
    const modesRoving = useRovingHighlight(".tk-mode");
    const marginsRoving = useRovingHighlight(".tk-margins .chip");
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".tk-stub, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const commit = useCallback((next: LeavePersistedState) => {
      setTicket(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized;
      field.setValue(serialized);
      saveLastToolState("partir", next);
    }, [field]);

    useEffect(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
        lastSeedRef.current = seedKey;
        if (field.value === lastSavedRef.current) return;
        const parsed = parseToolJson<LeavePersistedState>(field.value);
        if (parsed && typeof parsed.at === "number") {
          lastSavedRef.current = field.value;
          setTicket(parsed);
        }
        return;
      }
      if (seedKey !== lastSeedRef.current) {
        lastSeedRef.current = seedKey;
        setTicket(buildInitialState(undefined, props.event, props.at, props.mode, props.margin, lang, false));
      }
    }, [field.value, seedKey, props.event, props.at, props.mode, props.margin, lang]);

    useEffect(() => {
      if (typeof window === "undefined") return;
      const id = window.setInterval(() => {
        if (typeof document === "undefined" || !document.hidden) setClockTick((t) => t + 1);
      }, 20000);
      return () => window.clearInterval(id);
    }, []);

    const modeDef = LEAVE_MODES.find((m) => m.key === ticket.mode) ?? LEAVE_MODES[2]!;
    const lv = leaveAt(ticket.at, modeDef.min, ticket.margin);
    const nowM = nowMin();
    let left = (((lv % 1440) + 1440) % 1440) - nowM;
    if (left > 720) left -= 1440;
    else if (left < -720) left += 1440;
    const isNow = left <= 10;
    const statusText = left < -0.5
      ? (fr ? `En retard de ${dur(-left, lang)}` : `${dur(-left, lang)} late`)
      : isNow
        ? (fr ? "Pars maintenant" : "Leave now")
        : (fr ? `dans ${dur(left, lang)}` : `in ${dur(left, lang)}`);
    useRollReveal(inRef, statusText);

    const onSignature = useCallback(() => {
      anim(holeRef.current, [{ transform: "scale(1.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 320, easing: EASE.snap });
      anim(rootRef.current, [{ transform: "translateX(0)" }, { transform: "translateX(2px)", offset: 0.3 }, { transform: "translateX(0)" }], { duration: 260, easing: EASE.tactile });
    }, []);

    const updateAt = (delta: number) => {
      commit({ ...ticket, at: ticket.at + delta });
    };

    const selectedText = selection.hasSelection
      ? formatLeaveCopy(ticket.event || (fr ? "Rendez-vous" : "Appointment"), lv, modeDef, ticket.margin, lang)
      : "";

    return (
      <OutilFrame
        toolId="partir" title={fr ? "Quand partir ?" : "Leave when?"} ink="amber"
        collapsedLabel={`${ticket.event} · ${hm(lv)}`}
        selectedText={selectedText}
        canPaste={(txt) => parseLeavePaste(txt) !== null}
        onPasteText={(txt) => {
          const parsed = parseLeavePaste(txt);
          if (!parsed) return;
          const nextEvent = parsed.event ?? ticket.event;
          commit({ ...ticket, event: nextEvent, at: parsed.atMin });
        }}
        onSignature={onSignature}
      >
        <div ref={rootRef} {...(bindSource ? bindSource() : {})} className="obj tk" data-sk-nocontour="" data-testid="outil-partir">
          <svg className="tk-shape" viewBox="0 0 360 190" preserveAspectRatio="none" aria-hidden="true">
            <path className="tk-out" d={TK_PATH} data-sk="" />
            <line className="tk-perf" x1="250" y1="16" x2="250" y2="174" data-sk="" />
          </svg>
          <div className="tk-main">
            <span className="tk-name-wrap">
              <input
                className="ttl tk-name" data-ink="" maxLength={22} value={ticket.event}
                aria-label={fr ? "Rendez-vous" : "Appointment"}
                onFocus={() => { origEventRef.current = ticket.event; }}
                onChange={(e) => commit({ ...ticket, event: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit({ ...ticket, event: origEventRef.current }); e.currentTarget.blur(); }
                }}
                onBlur={() => { if (!ticket.event.trim()) commit({ ...ticket, event: fr ? "Dentiste" : "Dentist" }); }}
              />
            </span>
            <div className="tk-row">
              <span className="tk-lbl">{fr ? "à" : "at"}</span>
              <div className="step">
                <button type="button" className="step-b" aria-label={fr ? "1 min plus tôt" : "1 min earlier"} onClick={() => updateAt(-1)}>−</button>
                <span className="num tk-at" data-ink="" aria-label={fr ? "Heure du rendez-vous" : "Appointment time"}>
                  <LiquidTime text={hm(ticket.at)} running={false} done={false} />
                </span>
                <button type="button" className="step-b" aria-label={fr ? "1 min plus tard" : "1 min later"} onClick={() => updateAt(1)}>+</button>
              </div>
            </div>
            <div
              ref={modesRoving.containerRef} className="tk-modes forma-roving-host" role="radiogroup"
              aria-label={fr ? "Moyen de transport" : "Transport mode"}
              onPointerMove={modesRoving.onPointerMove} onPointerLeave={modesRoving.onPointerLeave}
              onFocusCapture={modesRoving.onFocusCapture} onBlurCapture={modesRoving.onBlurCapture}
            >
              <RovingPill style={modesRoving.pillStyle} />
              {LEAVE_MODES.map((m) => (
                <button
                  key={m.key} type="button" className="tk-mode" role="radio" aria-checked={ticket.mode === m.key}
                  onClick={(e) => {
                    pop(e.currentTarget, 0.94);
                    commit({ ...ticket, mode: m.key });
                  }}
                >
                  <span>{fr ? m.fr : m.en}</span>
                  <span className="num">{m.min} min</span>
                </button>
              ))}
            </div>
            <div className="tk-row">
              <span className="tk-lbl">{fr ? "Marge" : "Buffer"}</span>
              <div
                ref={marginsRoving.containerRef} className="tk-margins forma-roving-host" role="radiogroup"
                aria-label={fr ? "Marge" : "Buffer"}
                onPointerMove={marginsRoving.onPointerMove} onPointerLeave={marginsRoving.onPointerLeave}
                onFocusCapture={marginsRoving.onFocusCapture} onBlurCapture={marginsRoving.onBlurCapture}
              >
                <RovingPill style={marginsRoving.pillStyle} />
                {LEAVE_MARGINS.map((m) => (
                  <button
                    key={m} type="button" className="chip" role="radio" aria-checked={ticket.margin === m}
                    onClick={(e) => {
                      pop(e.currentTarget, 0.92);
                      commit({ ...ticket, margin: m });
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div
            className={`tk-stub${isNow ? " is-now" : ""}`} role="button" tabIndex={0} aria-live="polite"
            aria-pressed={selection.isSelected("stub")}
            data-selected={selection.isSelected("stub") ? "true" : undefined}
            onClick={(e) => selection.toggleSelect("stub", e)}
            onContextMenu={() => { if (!selection.isSelected("stub")) selection.toggleSelect("stub"); }}
            onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); selection.toggleSelect("stub", e); } }}
          >
            <div className="sec">{fr ? "Pars à" : "Leave"}</div>
            <div className="tk-leave num" data-ink="">
              <LiquidTime text={hm(lv)} running={false} done={false} />
            </div>
            <div ref={inRef} className="tk-in" data-ink="">{statusText}</div>
            <span ref={holeRef} className="tk-hole" aria-hidden="true" />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
