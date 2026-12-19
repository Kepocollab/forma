/* 04 · SleepCycles — Vagues de cycles 90 min (+ 15 min endormissement) et lune glissante. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-temps.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { anim, clamp, dur, EASE, hm, nowMin, prefersReduced } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import {
  bedtimes, formatSleepCopy, parseHmToMin, parseToolJson, wakes, wavePath,
  type SleepMode, type SleepPersistedState, type TempsLang,
} from "./tempsLogic";
import { LiquidTime } from "./LiquidTime";

const schema = z.object({
  wake: z.string().default("07:00"),
  mode: z.enum(["wake", "now"]).default("wake"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const OPT_IDS = ["opt-0", "opt-1", "opt-2"] as const;

function buildInitialState(
  rawState: string | undefined,
  wakeStr: string,
  mode: SleepMode,
  lang: TempsLang,
  allowDefaultRestore = true,
): SleepPersistedState {
  const cleanWake = parseHmToMin(wakeStr) ?? 420;
  const seedKey = `${cleanWake}|${mode}|${lang}`;
  const fromField = parseToolJson<SleepPersistedState>(rawState);
  if (fromField && typeof fromField.wake === "number") return fromField;
  if (allowDefaultRestore) {
    const fromDisk = loadLastToolState<SleepPersistedState>("sommeil");
    const isDefault = wakeStr.trim() === "07:00" && mode === "wake";
    if (fromDisk && typeof fromDisk.wake === "number" && (fromDisk.seedKey === seedKey || isDefault)) return fromDisk;
  }
  return { seedKey, wake: cleanWake, mode, pick: 1 };
}

export const SleepCycles = defineComponent({
  name: "SleepCycles",
  description:
    'Sleep cycle wave band (90 min cycles + 15 min fall-asleep buffer) with wake-up or sleep-now mode. Pass wake ("HH:MM"), mode ("wake" | "now"), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const lang: TempsLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const [sleep, setSleep] = useState<SleepPersistedState>(() =>
      buildInitialState(typeof field.value === "string" ? field.value : undefined, props.wake, props.mode, lang),
    );
    const [glideSeq, setGlideSeq] = useState(0);
    const [, setTick] = useState(0);
    const seedKey = `${parseHmToMin(props.wake) ?? 420}|${props.mode}|${lang}`;
    const lastSeedRef = useRef(seedKey);
    const lastSavedRef = useRef("");
    const wavesRef = useRef<SVGPathElement | null>(null);
    const moonRef = useRef<SVGGElement | null>(null);
    const selection = useOutilSelection(OPT_IDS);
    const clearSelection = selection.clearSelection;
    const optsRoving = useRovingHighlight(".sl-opt");
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".sl-opt, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const commit = useCallback((next: SleepPersistedState) => {
      setSleep(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized;
      field.setValue(serialized);
      saveLastToolState("sommeil", next);
    }, [field]);

    useEffect(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
        lastSeedRef.current = seedKey;
        if (field.value === lastSavedRef.current) return;
        const parsed = parseToolJson<SleepPersistedState>(field.value);
        if (parsed && typeof parsed.wake === "number") {
          lastSavedRef.current = field.value;
          setSleep(parsed);
        }
        return;
      }
      if (seedKey !== lastSeedRef.current) {
        lastSeedRef.current = seedKey;
        setSleep(buildInitialState(undefined, props.wake, props.mode, lang, false));
      }
    }, [field.value, seedKey, props.wake, props.mode, lang]);

    const nowMode = sleep.mode === "now";
    useEffect(() => {
      if (!nowMode || typeof window === "undefined") return;
      const id = window.setInterval(() => {
        if (typeof document === "undefined" || !document.hidden) setTick((t) => t + 1);
      }, 20000);
      return () => window.clearInterval(id);
    }, [nowMode]);

    const nowRounded = Math.round(nowMin());
    const options = nowMode ? wakes(nowRounded) : bedtimes(sleep.wake);
    const pickIdx = clamp(sleep.pick, 0, options.length - 1);
    const activeOpt = options[pickIdx] ?? options[1] ?? { n: 5, at: sleep.wake - 465 };

    const placeMoonSteady = useCallback(() => {
      const waves = wavesRef.current;
      const moon = moonRef.current;
      if (!waves || !moon || typeof waves.getTotalLength !== "function" || typeof waves.getPointAtLength !== "function") return;
      const L = waves.getTotalLength();
      if (L <= 0) return;
      const p = waves.getPointAtLength(L * 0.9);
      moon.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y - 12).toFixed(1)}px)`;
    }, []);

    const runGlide = useCallback(() => {
      const waves = wavesRef.current;
      const moon = moonRef.current;
      if (!waves || !moon || typeof waves.getTotalLength !== "function" || typeof waves.getPointAtLength !== "function") return;
      const L = waves.getTotalLength();
      if (L <= 0) return;
      waves.style.strokeDasharray = `${L}`;
      const pEnd = waves.getPointAtLength(L * 0.9);
      const endT = `translate(${pEnd.x.toFixed(1)}px,${(pEnd.y - 12).toFixed(1)}px)`;
      moon.style.transform = endT;
      if (prefersReduced()) return;
      anim(waves, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 700, easing: EASE.morph });
      const kf: Keyframe[] = [];
      for (let i = 0; i <= 24; i += 1) {
        const p = waves.getPointAtLength((L * 0.9 * i) / 24);
        kf.push({ transform: `translate(${p.x.toFixed(1)}px,${(p.y - 12).toFixed(1)}px)` });
      }
      anim(moon, kf, { duration: 1200, easing: EASE.morph });
    }, []);

    useLayoutEffect(() => {
      if (glideSeq > 0) runGlide();
      else placeMoonSteady();
    }, [glideSeq, activeOpt.n, runGlide, placeMoonSteady]);

    const onSignature = useCallback(() => {
      setGlideSeq((s) => s + 1);
    }, []);

    const bedTime = nowMode ? nowRounded : activeOpt.at;
    const wakeTime = nowMode ? activeOpt.at : sleep.wake;
    const selectedText = selection.hasSelection
      ? selection.selectedIds.map((id) => {
        const idx = OPT_IDS.indexOf(id as (typeof OPT_IDS)[number]);
        const opt = options[idx >= 0 ? idx : pickIdx] ?? activeOpt;
        const b = nowMode ? nowRounded : opt.at;
        const w = nowMode ? opt.at : sleep.wake;
        return formatSleepCopy(b, w, opt.n, lang);
      }).join("\n")
      : "";

    return (
      <OutilFrame
        toolId="sommeil" title={fr ? "Cycles de sommeil" : "Sleep cycles"} ink="amber"
        collapsedLabel={`${hm(bedTime)} → ${hm(wakeTime)}`}
        selectedText={selectedText}
        canPaste={(txt) => parseHmToMin(txt) !== null}
        onPasteText={(txt) => {
          const parsed = parseHmToMin(txt);
          if (parsed === null) return;
          commit({ ...sleep, wake: parsed, mode: "wake" });
          setGlideSeq((s) => s + 1);
        }}
        onSignature={onSignature}
      >
        <div
          {...(bindSource ? bindSource() : {})}
          className={`obj paper sl${nowMode ? " is-now" : ""}`}
          data-testid="outil-sommeil"
          onContextMenu={(e) => {
            if (!(e.target as HTMLElement).closest(".sl-opt") && !selection.hasSelection) {
              selection.toggleSelect(OPT_IDS[pickIdx] ?? "opt-1");
            }
          }}
        >
          <div className="sl-head">
            <div className="sl-wakebox">
              <div className="sec sl-mode-l">{nowMode ? (fr ? "Coucher" : "Bedtime") : (fr ? "Réveil" : "Wake")}</div>
              <div className="step">
                <button
                  type="button" className="step-b" disabled={nowMode}
                  aria-label={fr ? "Réveil 1 min plus tôt" : "Wake 1 min earlier"}
                  onClick={() => {
                    if (nowMode) return;
                    commit({ ...sleep, wake: sleep.wake - 1 });
                  }}
                >
                  −
                </button>
                <span className="num sl-wake" data-ink="" aria-label={fr ? "Heure de réveil" : "Wake time"}>
                  <LiquidTime text={hm(nowMode ? nowRounded : sleep.wake)} running={false} done={false} />
                </span>
                <button
                  type="button" className="step-b" disabled={nowMode}
                  aria-label={fr ? "Réveil 1 min plus tard" : "Wake 1 min later"}
                  onClick={() => {
                    if (nowMode) return;
                    commit({ ...sleep, wake: sleep.wake + 1 });
                  }}
                >
                  +
                </button>
              </div>
            </div>
            <button
              type="button" className="chip sl-now" aria-pressed={nowMode}
              onClick={() => {
                commit({ ...sleep, mode: nowMode ? "wake" : "now", pick: 1 });
                setGlideSeq((s) => s + 1);
              }}
            >
              {fr ? "Je me couche maintenant" : "Going to bed now"}
            </button>
          </div>
          <svg className="sl-band" viewBox="0 0 340 96" aria-hidden="true">
            <line className="sl-base" x1="16" y1="24" x2="324" y2="24" data-sk="" />
            <path ref={wavesRef} className="sl-waves" d={wavePath(activeOpt.n)} />
            <g ref={moonRef} className="sl-moon" style={{ transform: "translate(296px, 14px)" }}>
              <path d="M-4 -6a7 7 0 1 0 8 10a5.6 5.6 0 1 1 -8 -10z" />
            </g>
            <g className="sl-sun"><circle cx="324" cy="24" r="5" /></g>
            <text className="sl-t sl-t0" x="16" y="92">{hm(bedTime)}</text>
            <text className="sl-t sl-t1" x="324" y="92" textAnchor="end">{hm(wakeTime)}</text>
          </svg>
          <div
            ref={optsRoving.containerRef} className="sl-opts forma-roving-host" role="radiogroup"
            aria-label={fr ? "Nombre de cycles" : "Number of cycles"} data-ink=""
            onPointerMove={optsRoving.onPointerMove} onPointerLeave={optsRoving.onPointerLeave}
            onFocusCapture={optsRoving.onFocusCapture} onBlurCapture={optsRoving.onBlurCapture}
          >
            <RovingPill style={optsRoving.pillStyle} />
            {options.map((opt, idx) => {
              const id = OPT_IDS[idx] ?? `opt-${idx}`;
              return (
                <button
                  key={opt.n} type="button" className="sl-opt" role="radio"
                  aria-checked={idx === pickIdx}
                  data-selected={selection.isSelected(id) ? "true" : undefined}
                  onClick={(e) => {
                    selection.toggleSelect(id, e);
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                      commit({ ...sleep, pick: idx });
                      setGlideSeq((s) => s + 1);
                    }
                  }}
                  onContextMenu={() => { if (!selection.isSelected(id)) selection.toggleSelect(id); }}
                >
                  <b className="num"><LiquidTime text={hm(opt.at)} running={false} done={false} /></b>
                  <span>{opt.n} cycles · {dur(opt.n * 90)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
