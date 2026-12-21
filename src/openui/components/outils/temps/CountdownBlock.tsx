/* 05 · CountdownBlock — Éphéméride à reliure, feuille arrachable au doigt, chiffres liquides. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { CalendarDays } from "lucide-react";
import { createPortal, flushSync } from "react-dom";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-temps.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { anim, clamp, daysBetween, EASE, flip, prefersReduced, shake, today } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { OutilDatePicker } from "../cadre/OutilDatePicker";
import { tearMove, tearRelease, tearThrowTransform, type TearGesture } from "./countdownTear";
import {
  defaultCountdownEvents, formatCountdownCopy, formatCountdownDate, parseCountdownItem, parseCountdownPaste,
  parseIsoDateNoon, parseToolJson, type CountdownEvent, type CountdownPersistedState, type TempsLang,
} from "./tempsLogic";
import { LiquidTime } from "./LiquidTime";

export { TEAR_DISTANCE, tearMove, tearPull, tearReady, tearRelease, tearThrowTransform, tearTransform, type TearGesture } from "./countdownTear";

const schema = z.object({ events: z.array(z.string()).default([]), state: reactive(z.string()), lang: z.enum(["fr", "en"]).optional() });

const WireRing = () => (
  <span className="ep-ring"><svg viewBox="0 0 22 30" aria-hidden="true">
    <rect x="7" y="17" width="8" height="6" rx="2" className="ep-hole" /><path d="M6 20 C3 11 19 11 16 20" className="ep-wire" />
    <path d="M8.5 15.5 C10 13.6 12.6 13.6 14 15.2" className="ep-wire-hi" />
  </svg></span>
);

function buildInitialState(rawState: string | undefined, eventsProp: readonly string[], lang: TempsLang, allowDefaultRestore = true): CountdownPersistedState {
  const refToday = today();
  const seedKey = `${eventsProp.join("|")}|${lang}`;
  const fromField = parseToolJson<CountdownPersistedState>(rawState);
  if (fromField && Array.isArray(fromField.events) && fromField.events.length > 0) return fromField;
  const fromDisk = allowDefaultRestore ? loadLastToolState<CountdownPersistedState>("rebours") : null;
  if (fromDisk && Array.isArray(fromDisk.events) && fromDisk.events.length > 0 && (fromDisk.seedKey === seedKey || eventsProp.length === 0)) return fromDisk;
  const parsed = eventsProp.map((raw, i) => parseCountdownItem(raw, i, refToday)).filter((x): x is CountdownEvent => x !== null);
  const events = parsed.length > 0 ? parsed : defaultCountdownEvents(lang, refToday);
  return { seedKey, cur: parsed.length > 0 ? 0 : Math.min(1, events.length - 1), events };
}

export const CountdownBlock = defineComponent({
  name: "CountdownBlock",
  description: 'Tear-off desk countdown calendar with ring binding and animated sheet drop. Pass events (["Name:YYYY-MM-DD"]), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state), host = useFormaHost();
    const lang: TempsLang = props.lang ?? host?.lang ?? "en", fr = lang === "fr";
    const [model, setModel] = useState<CountdownPersistedState>(() => buildInitialState(typeof field.value === "string" ? field.value : undefined, props.events, lang));
    const [adding, setAdding] = useState(false); const [dateOpen, setDateOpen] = useState(false);
    const addPresent = usePanelPresence(adding, 170);
    const [draftName, setDraftName] = useState(""); const [draftDate, setDraftDate] = useState("");
    const seedKey = `${props.events.join("|")}|${lang}`;
    const lastSeedRef = useRef(seedKey); const lastSavedRef = useRef("");
    const sheetRef = useRef<HTMLDivElement | null>(null); const formRef = useRef<HTMLFormElement | null>(null);
    const addNameRef = useRef<HTMLInputElement | null>(null); const addBtnRef = useRef<HTMLButtonElement | null>(null);
    const dateBtnRef = useRef<HTMLButtonElement | null>(null); const tabsRef = useRef<HTMLDivElement | null>(null); const tearRef = useRef<TearGesture | null>(null);
    const focusTimerRef = useRef(0); const origNameRef = useRef("");
    const tabsRoving = useRovingHighlight(".ep-tab");
    useEffect(() => () => { window.clearTimeout(focusTimerRef.current); }, []);

    const commit = useCallback((next: CountdownPersistedState) => {
      setModel(next); const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized; field.setValue(serialized); saveLastToolState("rebours", next);
    }, [field]);

    useEffect(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
        lastSeedRef.current = seedKey;
        if (field.value === lastSavedRef.current) return;
        const parsed = parseToolJson<CountdownPersistedState>(field.value);
        if (parsed && Array.isArray(parsed.events) && parsed.events.length > 0) { lastSavedRef.current = field.value; setModel(parsed); }
        return;
      }
      if (seedKey !== lastSeedRef.current) { lastSeedRef.current = seedKey; setModel(buildInitialState(undefined, props.events, lang, false)); }
    }, [field.value, seedKey, props.events, lang]);

    const refToday = today();
    const curIdx = clamp(model.cur, 0, Math.max(0, model.events.length - 1));
    const active = model.events[curIdx] ?? defaultCountdownEvents(lang, refToday)[0]!;
    const daysOf = useCallback((ev: CountdownEvent) => Math.max(0, daysBetween(refToday, parseIsoDateNoon(ev.iso) ?? refToday)), [refToday]);
    const activeDays = daysOf(active);

    const orderedIds = useMemo(() => model.events.map((e) => e.id), [model.events]);
    const selection = useOutilSelection(orderedIds);
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => { const target = e.target instanceof Element ? e.target : null; if (!target?.closest(".ep-tab:not(.ep-add), .outil-ctx-menu")) clearSelection(); };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    useLayoutEffect(() => {
      if (!adding || typeof window === "undefined" || !formRef.current) return;
      const pop = formRef.current;
      let raf = 0;
      const place = () => {
        raf = 0;
        const a = addBtnRef.current?.getBoundingClientRect();
        const pw = pop.offsetWidth || 252; const ph = pop.offsetHeight || 140;
        const left = clamp((a ? a.right : window.innerWidth - 96) - pw, 8, Math.max(8, window.innerWidth - pw - 8));
        const above = (a ? a.top : 120) - ph - 8; const top = above >= 8 ? above : clamp(a ? a.bottom + 8 : 156, 8, Math.max(8, window.innerHeight - ph - 8));
        pop.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
      };
      const schedule = () => { if (!raf) raf = requestAnimationFrame(place); };
      place(); window.addEventListener("resize", schedule); window.addEventListener("scroll", schedule, true);
      return () => { if (raf) cancelAnimationFrame(raf); window.removeEventListener("resize", schedule); window.removeEventListener("scroll", schedule, true); };
    }, [adding]);

    useEffect(() => {
      if (!adding || typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target as Element | null;
        if (target?.closest(".ep-add-pop, .outil-dp") || (target && addBtnRef.current?.contains(target))) return;
        setAdding(false); setDateOpen(false);
      };
      window.addEventListener("pointerdown", onDown, true);
      return () => window.removeEventListener("pointerdown", onDown, true);
    }, [adding]);

    const settleSheet = useCallback(() => {
      const sheet = sheetRef.current; if (!sheet) return;
      sheet.removeAttribute("data-tear-ready");
      const from = sheet.style.transform; sheet.style.transform = "";
      if (from) anim(sheet, [{ transform: from }, { transform: "none" }], { duration: 260, easing: EASE.spring });
    }, []);

    const spawnGhost = useCallback((how: "flip" | "tear", throwVec?: { dx: number; dy: number }) => {
      const sheet = sheetRef.current;
      if (!sheet || prefersReduced() || typeof sheet.cloneNode !== "function") return;
      const ghost = sheet.cloneNode(true) as HTMLElement;
      ghost.classList.add("ep-ghost"); ghost.removeAttribute("data-sk");
      ghost.querySelectorAll("[data-ink]").forEach((el) => el.removeAttribute("data-ink"));
      const ghostInput = ghost.querySelector<HTMLInputElement>(".ep-name"); if (ghostInput) ghostInput.value = active.name;
      sheet.after(ghost);
      const kf = how === "tear"
        ? [{ transform: sheet.style.transform || "none", opacity: 1 }, { transform: tearThrowTransform(throwVec?.dx ?? 0, throwVec?.dy ?? 0), opacity: 0 }]
        : [{ transform: "rotateX(0deg)", opacity: 1 }, { transform: "rotateX(-95deg)", opacity: 0 }];
      const a = ghost.animate?.(kf, { duration: how === "tear" ? 480 : 420, easing: how === "tear" ? EASE.fall : EASE.morph, fill: "forwards" });
      if (a) a.onfinish = () => ghost.remove(); else ghost.remove();
    }, [active.name]);

    const goTo = useCallback((idx: number, how: "flip" | "tear", nextEvents?: readonly CountdownEvent[], throwVec?: { dx: number; dy: number }) => {
      const list = nextEvents ?? model.events;
      if (idx === curIdx && !nextEvents) return;
      spawnGhost(how, throwVec); if (sheetRef.current) sheetRef.current.style.transform = "";
      commit({ ...model, cur: clamp(idx, 0, list.length - 1), events: list });
    }, [commit, curIdx, model, spawnGhost]);

    const getTabs = useCallback(() => Array.from(tabsRef.current?.querySelectorAll<HTMLElement>(".ep-tab") ?? []), []);

    const onSignature = useCallback(() => {
      anim(sheetRef.current, [{ transform: "perspective(700px) rotateX(-80deg)", opacity: 0.4 }, { transform: "perspective(700px) rotateX(0deg)", opacity: 1 }], { duration: 600, easing: EASE.settle });
    }, []);

    const submitEvent = () => {
      const parsed = parseIsoDateNoon(draftDate); const clean = draftName.trim();
      if (!clean || !parsed || daysBetween(refToday, parsed) < 0) { shake(formRef.current); return; }
      const created: CountdownEvent = { id: `ev-${Date.now().toString(36)}`, name: clean.slice(0, 20), iso: draftDate };
      const sorted = [...model.events, created].sort((a, b) => a.iso.localeCompare(b.iso));
      const targetIdx = Math.max(0, sorted.findIndex((x) => x.id === created.id));
      flip(getTabs, () => flushSync(() => {
        setAdding(false); setDraftName(""); setDraftDate(""); setDateOpen(false);
        goTo(targetIdx, "flip", sorted);
      }));
    };

    const selectedText = selection.selectedIds.map((id) => model.events.find((e) => e.id === id)).filter((e): e is CountdownEvent => Boolean(e))
      .map((ev) => formatCountdownCopy(ev, lang, refToday)).join("\n");
    const unitText = activeDays === 0 ? (fr ? "c’est aujourd’hui" : "today") : activeDays === 1 ? (fr ? "jour" : "day") : (fr ? "jours" : "days");

    return (
      <OutilFrame
        toolId="rebours" title={fr ? "Compte à rebours" : "Countdown"} ink="amber"
        collapsedLabel={`${active.name} · ${fr ? "J" : "D"}${activeDays === 0 ? "" : `−${activeDays}`}`}
        selectedText={selectedText}
        canPaste={(txt) => parseCountdownPaste(txt, refToday).length > 0}
        onPasteText={(txt) => {
          const parsed = parseCountdownPaste(txt, refToday);
          if (parsed.length === 0) return;
          const merged = [...model.events, ...parsed].sort((a, b) => a.iso.localeCompare(b.iso));
          const targetIdx = merged.findIndex((e) => e.id === parsed[0]!.id);
          flip(getTabs, () => flushSync(() => goTo(targetIdx >= 0 ? targetIdx : 0, "flip", merged)));
        }}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj ep" data-sk-nocontour="" data-testid="outil-rebours">
          <div className="ep-block">
            <div className="ep-stack" aria-hidden="true"><i /><i /></div>
            <div className="ep-bind" data-sk=""><WireRing /><WireRing /></div>
            <div
              ref={sheetRef} className="ep-sheet paper" data-sk="" data-no-drag=""
              onPointerDown={(e) => {
                if (e.button !== 0 || (e.target as HTMLElement | null)?.closest("input, .ep-name-wrap")) return;
                tearRef.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, t: performance.now(), id: e.pointerId };
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
              }}
              onPointerMove={(e) => {
                const tear = tearRef.current; const sheet = sheetRef.current;
                if (!tear || tear.id !== e.pointerId || !sheet) return;
                const move = tearMove(tear, e.clientX, e.clientY, e.buttons, performance.now());
                if (!move) return;
                tearRef.current = move.tear; sheet.style.transform = move.transform;
                if (move.ready) sheet.setAttribute("data-tear-ready", "true"); else sheet.removeAttribute("data-tear-ready");
              }}
              onPointerUp={(e) => {
                const tear = tearRef.current;
                if (!tear || tear.id !== e.pointerId) return;
                tearRef.current = null; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
                const { dx, dy, torn, nextIdx } = tearRelease(tear, e.clientX, e.clientY, performance.now(), model.events.length, curIdx);
                sheetRef.current?.removeAttribute("data-tear-ready");
                if (torn) goTo(nextIdx, "tear", undefined, { dx, dy }); else settleSheet();
              }}
              onPointerCancel={(e) => { tearRef.current = null; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ } settleSheet(); }}
              onLostPointerCapture={() => { const activeTear = tearRef.current !== null; tearRef.current = null; sheetRef.current?.removeAttribute("data-tear-ready"); if (activeTear) settleSheet(); }}
            >
              <span className="ep-name-wrap">
                <input
                  className="ttl ep-name" data-ink="" maxLength={20} value={active.name}
                  aria-label={fr ? "Nom de l’événement" : "Event name"}
                  onFocus={() => { origNameRef.current = active.name; }}
                  onChange={(e) => commit({ ...model, events: model.events.map((ev, i) => (i === curIdx ? { ...ev, name: e.target.value } : ev)) })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit({ ...model, events: model.events.map((ev, i) => (i === curIdx ? { ...ev, name: origNameRef.current } : ev)) }); e.currentTarget.blur(); }
                  }}
                  onBlur={() => { if (!active.name.trim()) commit({ ...model, events: model.events.map((ev, i) => (i === curIdx ? { ...ev, name: fr ? "Événement" : "Event" } : ev)) }); }}
                />
              </span>
              <div className="ep-num num" data-ink="">
                <LiquidTime text={activeDays === 0 ? (fr ? "J" : "D") : String(activeDays)} running={false} done={false} />
              </div>
              <div className="ep-unit">{unitText}</div>
              <div key={active.id} className="ep-date" data-ink="">{formatCountdownDate(active.iso, lang)}</div>
            </div>
          </div>
          <div ref={(node) => { tabsRef.current = node; tabsRoving.containerRef.current = node; }} className="ep-tabs forma-roving-host" role="tablist" aria-label={fr ? "Événements" : "Events"}
            onPointerMove={tabsRoving.onPointerMove} onPointerLeave={tabsRoving.onPointerLeave} onFocusCapture={tabsRoving.onFocusCapture} onBlurCapture={tabsRoving.onBlurCapture}>
            <RovingPill style={tabsRoving.pillStyle} />
            {model.events.map((ev, i) => {
              const d = daysOf(ev);
              return (
                <button
                  key={ev.id} type="button" role="tab" className="ep-tab" aria-selected={i === curIdx}
                  data-selected={selection.isSelected(ev.id) ? "true" : undefined}
                  onClick={(e) => { selection.toggleSelect(ev.id, e); if (!e.metaKey && !e.ctrlKey && !e.shiftKey) goTo(i, "flip"); }}
                  onContextMenu={() => { if (!selection.isSelected(ev.id)) selection.toggleSelect(ev.id); }}
                >
                  <span>{ev.name}</span><b className="num"><LiquidValue text={`${fr ? "J" : "D"}${d === 0 ? "" : `−${d}`}`} /></b>
                </button>
              );
            })}
            <button
              ref={addBtnRef} type="button" className="ep-tab ep-add" aria-haspopup="dialog" aria-expanded={adding}
              onClick={() => {
                if (adding) { setAdding(false); setDateOpen(false); return; }
                setDraftName(""); setDraftDate(""); setDateOpen(false); setAdding(true);
                window.clearTimeout(focusTimerRef.current);
                focusTimerRef.current = window.setTimeout(() => { focusTimerRef.current = 0; addNameRef.current?.focus(); }, 16);
              }}
            >
              {fr ? "+ Ajouter" : "+ Add"}
            </button>
          </div>
          {addPresent && typeof document !== "undefined" ? createPortal(<>
            <form
              ref={formRef} className="ep-add-pop" data-closing={!adding || undefined} inert={!adding || undefined} data-no-drag="" role="dialog" aria-label={fr ? "Ajouter un événement" : "Add an event"}
              onKeyDown={(e) => { if (e.key !== "Escape") return; e.stopPropagation(); if (dateOpen) setDateOpen(false); else setAdding(false); }}
              onSubmit={(e) => { e.preventDefault(); submitEvent(); }}
            >
              <input
                ref={addNameRef} className="ep-in forma-field-flat" placeholder={fr ? "Événement" : "Event"} maxLength={20}
                aria-label={fr ? "Nom" : "Name"} value={draftName} onChange={(e) => setDraftName(e.target.value)}
              />
              <button ref={dateBtnRef} type="button" className="ep-date-btn" aria-haspopup="dialog" aria-expanded={dateOpen} onClick={() => setDateOpen((o) => !o)}>
                <CalendarDays size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>{draftDate ? formatCountdownDate(draftDate, lang) : (fr ? "Choisir une date" : "Pick a date")}</span>
              </button>
              <button type="submit" className="chip ep-add-submit">{fr ? "Ajouter" : "Add"}</button>
            </form>
            <OutilDatePicker
              open={dateOpen} anchorEl={dateBtnRef.current} value={draftDate} lang={lang}
              onSelect={setDraftDate} onClose={() => setDateOpen(false)}
            />
          </>, document.body) : null}
        </div>
      </OutilFrame>
    );
  },
});
