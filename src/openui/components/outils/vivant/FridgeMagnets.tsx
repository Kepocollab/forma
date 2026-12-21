/* 20 · Frigo : à consommer — porte de frigo et magnets triés par urgence, suggestion du soir et suivi anti-gaspillage. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-vivant.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { pop, prefersReduced, shake } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { formatFridgeSelection, parseFridgePaste } from "./vivantClipboard";
import { hydrateFridgeState, readToolFallback, writeToolSnapshot } from "./vivantHydrate";
import { fridgeDayLabel, fridgeTilt, suggestFridge, type FridgeItem, type FridgeState } from "./vivantLogic";
import { animateFridgeRemoval, animateFridgeSignature, useFridgeFlip, useRollReveal } from "./vivantMotion";

const schema = z.object({
  items: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const DAY_CHOICES = [1, 3, 7] as const;

export const FridgeMagnets = defineComponent({
  name: "FridgeMagnets",
  description:
    "Interactive fridge door with tilted expiry magnets sorted by urgency, cook-first suggestions, eaten/tossed actions, and waste tracker. Pass items (\"Poulet:2\"), reactive $state, and lang.",
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const rawItems = Array.isArray(props.items) ? props.items.filter((s): s is string => typeof s === "string") : [];
    const propsSig = JSON.stringify(rawItems);

    const [fallback, setFallback] = useState<FridgeState | null>(() => {
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      return raw.startsWith("{") ? null : readToolFallback<FridgeState>("frigo", propsSig);
    });

    const fridgeState = hydrateFridgeState(field.value, rawItems, fallback, lang);
    const sorted = [...fridgeState.items].sort((a, b) => a.days - b.days);
    const selection = useOutilSelection(sorted.map((it) => String(it.id)));
    const magnetRoving = useRovingHighlight(".fr-mag");
    const daysRoving = useRovingHighlight(".fr-dd:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el?.closest(".fr-mag, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const [adding, setAdding] = useState(false);
    const [draftName, setDraftName] = useState("");
    const [draftDays, setDraftDays] = useState<number>(3);

    const ulRef = useRef<HTMLUListElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const suggRef = useRef<HTMLParagraphElement | null>(null);
    const wasteRef = useRef<HTMLElement | null>(null);
    const removingRef = useRef(false);
    const mountedRef = useRef(true);
    const fridgeStateRef = useRef(fridgeState);
    fridgeStateRef.current = fridgeState;
    useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

    const suggestion = suggestFridge(sorted, lang);
    useRollReveal(suggRef, suggestion);
    const pendingNewIdsRef = useRef<number[]>([]);
    const layoutKey = sorted.map((it) => `${it.id}:${it.days}`).join(",");
    useFridgeFlip(ulRef, layoutKey, pendingNewIdsRef);
    const formPresent = usePanelPresence(adding, 190);
    const closeAdding = useCallback(() => { daysRoving.clear(); setAdding(false); }, [daysRoving]);
    useEffect(() => { if (!formPresent && !adding) setDraftName(""); }, [formPresent, adding]);
    useEffect(() => { if (adding) inputRef.current?.focus(); }, [adding]);

    const commit = useCallback((next: FridgeState) => {
      if (readOnly || streaming) return;
      setFallback(null); field.setValue(JSON.stringify(next)); writeToolSnapshot("frigo", propsSig, next);
    }, [field, propsSig, readOnly, streaming]);

    const removeSelected = (how: "eat" | "toss") => {
      if (readOnly || streaming || removingRef.current || selection.selectedIds.length === 0) return;
      const targets = new Set(selection.selectedIds);
      removingRef.current = true;
      animateFridgeRemoval(ulRef.current, targets, how, () => {
        if (!mountedRef.current) return;
        removingRef.current = false;
        const latest = fridgeStateRef.current;
        const removedCount = latest.items.filter((it) => targets.has(String(it.id))).length;
        const nextItems = latest.items.filter((it) => !targets.has(String(it.id)));
        selection.clearSelection();
        commit({
          ...latest,
          items: nextItems,
          waste: how === "toss" ? latest.waste + removedCount : latest.waste,
        });
        if (how === "toss") window.requestAnimationFrame(() => { if (mountedRef.current) pop(wasteRef.current, 0.6); });
      });
    };

    const handleSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (readOnly || streaming) return;
      const clean = draftName.trim();
      if (!clean) {
        shake(inputRef.current);
        return;
      }
      const nextSeq = fridgeState.seq + 1;
      const nextItem: FridgeItem = { id: nextSeq, name: clean.replace(/^./, (c) => c.toUpperCase()), days: draftDays };
      closeAdding();
      pendingNewIdsRef.current = [nextSeq];
      commit({ ...fridgeState, items: [...fridgeState.items, nextItem], seq: nextSeq });
    };

    const onDraftKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAdding(); e.currentTarget.blur(); }
      else if (e.key === "Enter") { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
    };

    const onSignature = useCallback(() => animateFridgeSignature(ulRef.current), []);
    const activeItems = sorted.filter((it) => selection.isSelected(String(it.id)));
    const activeSummary = activeItems.length === 1 ? activeItems[0]!.name : activeItems.length > 1 ? `${activeItems.length} ${fr ? "produits" : "items"}` : "";
    const suggestionLower = suggestion.toLowerCase();
    const actMode: "idle" | "sel" | "add" = adding ? "add" : activeItems.length > 0 ? "sel" : "idle";
    const prevActRef = useRef<{ mode: "idle" | "sel" | "add"; summary: string; waste: number }>({ mode: actMode, summary: activeSummary, waste: fridgeState.waste });
    const [ghostAct, setGhostAct] = useState<{ mode: "idle" | "sel" | "add"; summary: string; waste: number } | null>(null);
    const ghostTimerRef = useRef<number | null>(null);
    useEffect(() => {
      const prev = prevActRef.current;
      if (prev.mode !== actMode) {
        if (ghostTimerRef.current !== null) window.clearTimeout(ghostTimerRef.current);
        if (!prefersReduced()) {
          setGhostAct(prev);
          ghostTimerRef.current = window.setTimeout(() => { setGhostAct(null); ghostTimerRef.current = null; }, 190);
        } else setGhostAct(null);
      }
      prevActRef.current = { mode: actMode, summary: activeSummary, waste: fridgeState.waste };
    }, [actMode, activeSummary, fridgeState.waste]);
    useEffect(() => () => { if (ghostTimerRef.current !== null) window.clearTimeout(ghostTimerRef.current); }, []);

    return (
      <OutilFrame
        toolId="frigo"
        title={fr ? "Frigo : à consommer" : "Fridge: eat first"}
        ink="forest"
        collapsedLabel={suggestion}
        selectedText={formatFridgeSelection(selection.selectedIds, sorted, lang)}
        canPaste={(txt) => !readOnly && parseFridgePaste(txt).length > 0}
        onPasteText={(txt) => {
          if (readOnly || streaming) return;
          const parsed = parseFridgePaste(txt);
          if (parsed.length === 0) return;
          let seq = fridgeState.seq;
          const newItems: FridgeItem[] = parsed.map((p) => ({ id: (seq += 1), name: p.name, days: p.days }));
          pendingNewIdsRef.current = newItems.map((it) => it.id);
          commit({ ...fridgeState, items: [...fridgeState.items, ...newItems].slice(0, 14), seq });
        }}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj fr" data-sk-nocontour="" data-testid="outil-frigo">
          <div className="fr-door" data-sk="">
            <div className="fr-top">
              <span className="sec">{fr ? "À cuisiner d’abord" : "Cook first"}</span>
              <p ref={suggRef} className="fr-sugg" data-ink="">{suggestion}</p>
            </div>
            <span className="fr-split" data-sk="" aria-hidden="true" />
            <div
              ref={magnetRoving.containerRef} className="fr-mags-host forma-roving-host"
              onPointerMove={magnetRoving.onPointerMove} onPointerLeave={magnetRoving.onPointerLeave}
              onFocusCapture={magnetRoving.onFocusCapture} onBlurCapture={magnetRoving.onBlurCapture}
            >
            <RovingPill style={magnetRoving.pillStyle} />
            <ul ref={ulRef} className="fr-mags">
              {sorted.map((it) => {
                const idStr = String(it.id);
                const selected = selection.isSelected(idStr);
                const cookFirst = it.days <= 2 && suggestionLower.includes(it.name.trim().toLowerCase());
                const magCls = `fr-mag${it.days <= 1 ? " is-urgent" : cookFirst ? " is-cook" : ""}`;
                return (
                  <li key={it.id} data-fridge-id={it.id} style={{ "--t": `${fridgeTilt(it.id)}deg` } as CSSProperties}>
                    <button
                      type="button"
                      className={magCls}
                      data-id={it.id}
                      data-selected={selected ? "true" : undefined}
                      aria-pressed={selected}
                      onClick={(e) => {
                        closeAdding();
                        if (!e.shiftKey && !e.metaKey && !e.ctrlKey && selection.selectedIds.length === 1 && selected) {
                          selection.clearSelection();
                        } else {
                          selection.toggleSelect(idStr, { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey });
                        }
                      }}
                      onContextMenu={() => { if (!selected) selection.toggleSelect(idStr); }}
                    >
                      <span className="fr-n">{it.name}</span>
                      <span className="fr-d num"><LiquidTime text={fridgeDayLabel(it.days, lang)} running={false} done={false} /></span>
                    </button>
                  </li>
                );
              })}
            </ul>
            </div>
            <div className="fr-act" aria-live="polite">
              {ghostAct && ghostAct.mode !== "add" ? (
                <div className="fr-act-layer fr-act-ghost" data-closing="true" aria-hidden="true">
                  {ghostAct.mode === "sel" ? (
                    <><span className="fr-for">{ghostAct.summary}</span><span className="btn-primary fr-eat">{fr ? "Mangé" : "Eaten"}</span><span className="chip fr-toss">{fr ? "Jeté" : "Tossed"}</span></>
                  ) : (
                    <><span className="chip fr-add">{fr ? "+ Ajouter" : "+ Add"}</span><span className="fr-waste">{fr ? "Jeté ce mois : " : "Tossed this month: "}<b className="num">{ghostAct.waste}</b></span></>
                  )}
                </div>
              ) : null}
              {formPresent ? (
                <form
                  className={`fr-form fr-act-layer ${adding ? "fr-act-live" : "fr-act-ghost"}`}
                  data-closing={!adding ? "true" : undefined} aria-hidden={!adding || undefined} inert={!adding} onSubmit={handleSubmit}
                >
                  <span className="fr-in-wrap">
                    <input
                      ref={inputRef} autoFocus className="fr-in" maxLength={20}
                      placeholder={fr ? "Produit" : "Item"} aria-label={fr ? "Produit" : "Item"}
                      value={draftName} onChange={(e) => setDraftName(e.target.value)} onKeyDown={onDraftKeyDown}
                    />
                  </span>
                  <div
                    ref={daysRoving.containerRef} className="fr-dds forma-roving-host"
                    onPointerMove={daysRoving.onPointerMove} onPointerLeave={daysRoving.onPointerLeave}
                    onFocusCapture={daysRoving.onFocusCapture} onBlurCapture={daysRoving.onBlurCapture}
                  >
                    <RovingPill style={daysRoving.pillStyle} />
                    {DAY_CHOICES.map((d) => (
                      <button key={d} type="button" className="chip fr-dd" aria-pressed={draftDays === d} onClick={() => setDraftDays(d)}>
                        {d} {fr ? "j" : "d"}
                      </button>
                    ))}
                  </div>
                  <button type="submit" className="btn-primary">{fr ? "Poser" : "Add"}</button>
                </form>
              ) : null}
              {!adding ? (
                <div key={actMode} className="fr-act-layer fr-act-live">
                  {activeItems.length > 0 ? (
                    <>
                      <span className="fr-for">{activeSummary}</span>
                      <button type="button" className="btn-primary fr-eat" disabled={readOnly} onClick={() => removeSelected("eat")}>{fr ? "Mangé" : "Eaten"}</button>
                      <button type="button" className="chip fr-toss" disabled={readOnly} onClick={() => removeSelected("toss")}>{fr ? "Jeté" : "Tossed"}</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="chip fr-add" disabled={readOnly} onClick={() => { setDraftName(""); setAdding(true); selection.clearSelection(); }}>{fr ? "+ Ajouter" : "+ Add"}</button>
                      <span className="fr-waste">
                        {fr ? "Jeté ce mois : " : "Tossed this month: "}
                        <b ref={wasteRef} className="num"><LiquidTime text={String(fridgeState.waste)} running={false} done={false} /></b>
                      </span>
                    </>
                  )}
                </div>
              ) : null}
            </div>
            <span className="fr-handle" data-sk="" aria-hidden="true" />
            <span className="fr-handle fr-handle-top" aria-hidden="true" />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
