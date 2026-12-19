/* 15 · Prêts & emprunts — étiquettes kraft sur ficelle chaînette, alerte > 21 j, rappel, chute animée. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { EASE, OutilFrame, anim, emitOutilToast, flip, prefersReduced, shake, useOutilSelection } from "../cadre";
import {
  DEFAULT_LOANS, DEFAULT_LOANS_EN, OVERDUE_DAYS, computeLoanTagTransform, computeLoanTagWidth, formatLoanReminder,
  parseLoanEntry, type LoanEntry,
} from "./maisonHomeLogic";
import { LiquidTime } from "../temps/LiquidTime";
import { useMaisonState } from "./maisonState";

interface LoanState {
  readonly items: readonly LoanEntry[];
  readonly seq: number;
}

const propsSchema = z.object({
  loans: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

function buildInitialLoans(rawLoans: readonly string[], fr: boolean): LoanState {
  const parsed = rawLoans.map(parseLoanEntry).filter((x): x is Omit<LoanEntry, "id"> => x !== null);
  const src = parsed.length > 0 ? parsed : (fr ? DEFAULT_LOANS : DEFAULT_LOANS_EN);
  return { items: src.map((entry, idx) => ({ ...entry, id: `ln-${idx + 1}` })), seq: src.length };
}

export const LoanTags = defineComponent({
  name: "LoanTags",
  description:
    'Interactive kraft loan tags hanging on a catenary cord with 21-day overdue alerts, polite reminder copy, and animated return. Pass optional loans array (e.g. ["Perceuse:Sam:23:out"]), reactive $state initialized to "", and lang ("fr" | "en").',
  props: propsSchema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const fr = (props.lang ?? host?.lang ?? "fr") !== "en";
    const rawLoans = Array.isArray(props.loans) ? props.loans.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const seedKey = rawLoans.join("|");
    const buildFromProps = useCallback(() => buildInitialLoans(rawLoans, fr), [seedKey, fr]);

    const [state, commit] = useMaisonState<LoanState>({
      toolId: "prets",
      field,
      seedKey,
      hasExplicitSeed: rawLoans.length > 0,
      buildFromProps,
    });

    const [activeId, setActiveId] = useState<string | null>(null);
    const [formMode, setFormMode] = useState<"closed" | "open" | "closing">("closed");
    const adding = formMode === "open";
    const [objName, setObjName] = useState("");
    const [personName, setPersonName] = useState("");
    const [newDir, setNewDir] = useState<"out" | "in">("out");
    const [tagsWidth, setTagsWidth] = useState(468);
    const [droppingId, setDroppingId] = useState<string | null>(null);
    const closeTimerRef = useRef(0);
    const openForm = useCallback(() => { window.clearTimeout(closeTimerRef.current); setFormMode("open"); }, []);
    const closeForm = useCallback(() => {
      if (prefersReduced()) { setFormMode("closed"); return; }
      setFormMode((prev) => (prev === "open" ? "closing" : prev));
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => setFormMode("closed"), 190);
    }, []);
    useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);
    const [narrowViewport, setNarrowViewport] = useState(() => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
      return window.matchMedia("(max-width: 480px)").matches;
    });

    const stateRef = useRef(state);
    stateRef.current = state;
    const tagsRef = useRef<HTMLDivElement | null>(null);
    const formRef = useRef<HTMLFormElement | null>(null);
    const objInputRef = useRef<HTMLInputElement | null>(null);
    const tagBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    const selection = useOutilSelection(useMemo(() => state.items.map((x) => x.id), [state.items]));
    const barRoving = useRovingHighlight(".ln-bar button:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(".ln-tag, .outil-ctx-menu")) return;
        clearSelection();
        if (!target?.closest(".ln-bar")) setActiveId(null);
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    useLayoutEffect(() => {
      const el = tagsRef.current;
      if (!el) return;
      const update = () => { if (el.clientWidth > 0) setTagsWidth(el.clientWidth); };
      update();
      if (typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useEffect(() => { if (adding) objInputRef.current?.focus(); }, [adding]);

    useEffect(() => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
      const mq = window.matchMedia("(max-width: 480px)");
      const sync = () => setNarrowViewport(mq.matches);
      sync();
      mq.addEventListener?.("change", sync);
      return () => mq.removeEventListener?.("change", sync);
    }, []);

    useEffect(() => {
      if (!activeId || adding || typeof window === "undefined") return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape" && !e.defaultPrevented) setActiveId(null);
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [activeId, adding]);

    const swingTag = useCallback((el: HTMLElement | null, delay = 0) => {
      const card = el?.querySelector<HTMLElement>(".ln-card") ?? null;
      anim(card, [14, -8, 4, -2, 0].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: 900, delay, easing: "ease-out", fill: "backwards" });
    }, []);

    const getCardEls = useCallback(
      () => Array.from(tagsRef.current?.querySelectorAll<HTMLElement>(".ln-card") ?? []),
      [],
    );

    const appendLoan = (entry: Omit<LoanEntry, "id">) => {
      const seq = state.seq + 1;
      const id = `ln-${seq}`;
      flip(getCardEls, () => flushSync(() => commit({ items: [...state.items, { ...entry, id }], seq })));
    };

    const onSubmitAdd = (e: FormEvent) => {
      e.preventDefault();
      if (!objName.trim() || !personName.trim()) { shake(formRef.current); return; }
      const entry = { item: objName.trim(), person: personName.trim(), days: 0, dir: newDir };
      setObjName(""); setPersonName(""); closeForm();
      appendLoan(entry);
    };

    const onLoanInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeForm(); e.currentTarget.blur(); }
      else if (e.key === "Enter") { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
    };

    const compact = narrowViewport || tagsWidth < 430;
    const tagW = computeLoanTagWidth(state.items.length, tagsWidth);
    const markReturned = (id: string) => {
      if (droppingId) return;
      const el = tagBtnRefs.current[id];
      const idx = state.items.findIndex((x) => x.id === id);
      if (idx < 0) return;
      const baseTransform = compact ? "translateY(0)" : computeLoanTagTransform(idx, state.items.length, tagsWidth);
      const dropTransform = compact ? "translateY(120px) rotate(12deg)" : `${baseTransform} translateY(150px) rotate(18deg)`;
      const finish = () => {
        flip(getCardEls, () => flushSync(() => {
          setDroppingId(null); setActiveId(null); selection.clearSelection();
          const latest = stateRef.current;
          commit({ ...latest, items: latest.items.filter((x) => x.id !== id) });
        }));
      };
      if (!el || prefersReduced() || typeof el.animate !== "function") { finish(); return; }
      setDroppingId(id);
      el.animate(
        [{ transform: baseTransform, opacity: 1 }, { transform: dropTransform, opacity: 0 }],
        { duration: 480, easing: EASE.fall, fill: "forwards" },
      ).onfinish = finish;
    };

    const copyReminder = (loan: LoanEntry) => {
      const msg = formatLoanReminder(loan, fr ? "fr" : "en");
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(msg)
          .then(() => emitOutilToast(fr ? "Rappel copié, prêt à coller." : "Reminder copied, ready to paste."))
          .catch(() => emitOutilToast(`${fr ? "Rappel prêt : " : "Reminder: "}${msg}`));
      } else {
        emitOutilToast(`${fr ? "Rappel prêt : " : "Reminder: "}${msg}`);
      }
    };

    const activeLoan = state.items.find((x) => x.id === activeId) ?? null;
    const outCount = state.items.filter((x) => x.dir === "out").length;
    const lateCount = state.items.filter((x) => x.dir === "out" && x.days > OVERDUE_DAYS).length;
    const selectedText = useMemo(
      () => state.items.filter((it) => selection.isSelected(it.id)).map((it) => formatLoanReminder(it, fr ? "fr" : "en")).join("\n"),
      [state.items, selection, fr],
    );
    const onSignature = useCallback(() => {
      state.items.forEach((it, k) => swingTag(tagBtnRefs.current[it.id] ?? null, k * 90));
    }, [state.items, swingTag]);

    const title = fr ? "Prêts & emprunts" : "Loans & borrows";

    return (
      <OutilFrame
        toolId="prets" title={title} ink="terra"
        collapsedLabel={lateCount > 0 ? (fr ? `${lateCount} à relancer` : `${lateCount} overdue`) : (fr ? `${state.items.length} objets` : `${state.items.length} items`)}
        selectedText={selectedText}
        canPaste={(txt) => parseLoanEntry(txt) !== null}
        onPasteText={(txt) => {
          const parsed = parseLoanEntry(txt);
          if (!parsed) return;
          appendLoan(parsed);
          emitOutilToast(fr ? `Étiquette ajoutée : ${parsed.item}` : `Tag added: ${parsed.item}`);
        }}
        onSignature={onSignature}
      >
        <div className={`obj paper ln${compact ? " is-compact" : ""}`}>
          <div className="ln-stage">
            <svg className="ln-cord" viewBox="0 0 400 64" preserveAspectRatio="none" aria-hidden="true">
              <path d="M8 18Q200 58 392 18" data-sk />
              <circle cx="8" cy="18" r="3.5" /><circle cx="392" cy="18" r="3.5" />
            </svg>
            <div ref={tagsRef} className="ln-tags">
              {state.items.map((it, idx) => {
                const late = it.days > OVERDUE_DAYS && it.dir === "out";
                const pressed = activeId === it.id || selection.isSelected(it.id);
                return (
                  <button
                    key={it.id} ref={(el) => { tagBtnRefs.current[it.id] = el; }} type="button"
                    className={`ln-tag ${late ? "is-late" : ""}${droppingId === it.id ? " is-dropping" : ""}`} aria-pressed={pressed}
                    data-selected={selection.isSelected(it.id) ? "true" : undefined}
                    style={compact ? undefined : { width: `${tagW}px`, transform: computeLoanTagTransform(idx, state.items.length, tagsWidth) }}
                    onMouseDown={(e) => { if (e.button === 2 && !selection.isSelected(it.id)) { setActiveId(it.id); selection.toggleSelect(it.id); } }}
                    onClick={(e) => {
                      closeForm();
                      if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); setActiveId(it.id); selection.toggleSelect(it.id, e); return; }
                      if (activeId === it.id && selection.isSelected(it.id)) { setActiveId(null); selection.clearSelection(); }
                      else { setActiveId(it.id); selection.toggleSelect(it.id); }
                    }}
                  >
                    <span className="ln-card">
                      <span className="ln-hole" aria-hidden="true" />
                      <b>{it.item}</b>
                      <span className="ln-who">{it.dir === "out" ? `→ ${it.person}` : `← ${fr ? "de" : "from"} ${it.person}`}</span>
                      <span className="ln-days num"><LiquidTime text={String(it.days)} running={false} done={false} /> {fr ? "j" : "d"}{late ? (fr ? " · à relancer" : " · overdue") : ""}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div
            ref={barRoving.containerRef} className="ln-bar forma-roving-host" aria-live="polite"
            onPointerMove={barRoving.onPointerMove} onPointerLeave={barRoving.onPointerLeave}
            onFocusCapture={barRoving.onFocusCapture} onBlurCapture={barRoving.onBlurCapture}
          >
            <RovingPill style={barRoving.pillStyle} />
            {formMode !== "closed" ? (
              <form ref={formRef} className={`ln-form${formMode === "closing" ? " is-closing" : ""}`} noValidate onSubmit={onSubmitAdd} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); closeForm(); } }}>
                <span className="ln-in-wrap">
                  <input ref={objInputRef} className="ln-in" value={objName} onChange={(e) => setObjName(e.target.value)} onKeyDown={onLoanInputKeyDown} placeholder={fr ? "Objet" : "Item"} maxLength={24} aria-label={fr ? "Objet" : "Item"} required />
                </span>
                <span className="ln-in-wrap">
                  <input className="ln-in" value={personName} onChange={(e) => setPersonName(e.target.value)} onKeyDown={onLoanInputKeyDown} placeholder={fr ? "Personne" : "Person"} maxLength={14} aria-label={fr ? "Personne" : "Person"} required />
                </span>
                <button type="button" className="chip ln-dir" aria-label={fr ? `Sens : ${newDir === "out" ? "prêté" : "emprunté"}` : `Direction: ${newDir === "out" ? "lent" : "borrowed"}`} onClick={() => setNewDir((d) => (d === "out" ? "in" : "out"))}>
                  {newDir === "out" ? (fr ? "→ Prêté" : "→ Lent") : (fr ? "← Emprunté" : "← Borrowed")}
                </button>
                <button type="submit" className="btn-primary">{fr ? "Accrocher" : "Hang"}</button>
              </form>
            ) : activeLoan ? (
              <>
                <span className="ln-sum">
                  <b>{activeLoan.item}</b> · {activeLoan.dir === "out" ? (fr ? `chez ${activeLoan.person}` : `with ${activeLoan.person}`) : (fr ? `à rendre à ${activeLoan.person}` : `return to ${activeLoan.person}`)} {fr ? "depuis " : "for "}<LiquidTime text={String(activeLoan.days)} running={false} done={false} />{fr ? " j" : " d"}
                </span>
                {activeLoan.dir === "out" ? <button type="button" className="chip ln-remind" onClick={() => copyReminder(activeLoan)}>{fr ? "Copier un rappel" : "Copy reminder"}</button> : null}
                <button type="button" className="btn-primary ln-back" onClick={() => markReturned(activeLoan.id)}>{fr ? "Rendu" : "Returned"}</button>
              </>
            ) : (
              <>
                <span className="ln-sum">
                  {fr ? `${outCount} prêté${outCount > 1 ? "s" : ""} · ${state.items.length - outCount} emprunté${state.items.length - outCount > 1 ? "s" : ""}` : `${outCount} lent · ${state.items.length - outCount} borrowed`}
                </span>
                <button type="button" className="chip ln-add" onClick={() => { openForm(); setActiveId(null); selection.clearSelection(); }}>{fr ? "+ Prêter quelque chose" : "+ Lend something"}</button>
              </>
            )}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
