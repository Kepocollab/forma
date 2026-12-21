/* Outil 06 · Enveloppes de la semaine (encre Bleu de Prusse, rabats animés sans masquer les billets). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { hasHigherPriorityEscapeTarget } from "@/desktop/desktopOverlayProgramChecks";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import { daysLeft, detectEnvelopePeriod, monthDaysLeft, parseEnvelopePaste, parseEnvelopes, perDay } from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateEnvelopesState } from "./argentState";
import { flyEnvelopeBills, runEnvelopeSignature } from "./weeklyEnvelopesMotion";
import { OutilFrame } from "../cadre/OutilFrame";
import { SkyNumberInput } from "../cadre/SkyNumberInput";
import { CURRENCY_SYMBOL, dayIdx, detectCurrency, flip, formatMoney, parseNum, pop, shake } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";

const ENV_PATH = "M3 1H109Q111 1 111 3V71Q111 73 109 73H3Q1 73 1 71V3Q1 1 3 1Z";
const TOOL_ID = "enveloppes";
const BILL_SLOTS = [0, 1, 2, 3, 4] as const;

export const WeeklyEnvelopes = defineComponent({
  name: "WeeklyEnvelopes",
  description:
    'Weekly or monthly kraft cash envelopes ("Courses:80:46"). Tap an envelope, edit its name, add or remove any amount with falling-sky digits, watch the bill stack and daily allowance roll live. Pass period "month" for monthly budgets or "week" for weekly.',
  props: z.object({
    envelopes: z.array(z.string()).default([]),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
    period: z.enum(["week", "month"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawList = Array.isArray(props.envelopes) ? props.envelopes : [];
    const defaultPeriod = detectEnvelopePeriod(props.period, host?.prompt, rawList);
    const currency = host?.currency ?? detectCurrency(rawList.join(" "), lang);
    const sym = CURRENCY_SYMBOL[currency];
    const fmt = useCallback((n: number) => formatMoney(n, currency, lang), [currency, lang]);
    const propsSig = JSON.stringify({ envelopes: rawList, lang, period: defaultPeriod });

    const fallback = useCallback(() => ({ envelopes: parseEnvelopes(rawList, lang), last: null, period: defaultPeriod }), [propsSig, lang, defaultPeriod]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validateEnvelopesState, fallback);

    const [openId, setOpenId] = useState<string | null>(null);
    const [draft, setDraft] = useState("");
    const [mode, setMode] = useState<"out" | "in">("out");
    const rowRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const lastOpenIdxRef = useRef(-1);
    const lastUndoTextRef = useRef("");
    const origEnvNameRef = useRef("");
    const period = model.period ?? defaultPeriod;
    const prefixSym = currency !== "EUR" || !fr;
    const D = period === "month" ? monthDaysLeft() : daysLeft(dayIdx());
    const frameTitle = period === "month"
      ? (fr ? "Enveloppes du mois" : "Monthly envelopes")
      : (fr ? "Enveloppes de la semaine" : "Weekly envelopes");

    const orderedIds = useMemo(() => model.envelopes.map((e) => e.id), [model.envelopes]);
    const selection = useOutilSelection(orderedIds);
    const periodRoving = useRovingHighlight(".en-period-b");
    const modeRoving = useRovingHighlight(".en-mode-b");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".en-env, .en-spend, .outil-ctx-menu")) clearSelection();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape" || !openId || e.defaultPrevented || e.isComposing || hasHigherPriorityEscapeTarget()) return;
        if (document.querySelector('.fs-popup:not([data-closing="true"]), .forma-glass-modal:not([data-closing="true"]), .av-size:not([data-closing="true"]), .forma-lq[data-open="true"], [role="dialog"]:not([data-closing="true"])')) return;
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest(".outil-ctx-menu, input.en-name")) return;
        e.preventDefault(); e.stopPropagation();
        setOpenId(null); setDraft("");
      };
      window.addEventListener("pointerdown", onDown, true);
      window.addEventListener("keydown", onKey);
      return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey); };
    }, [clearSelection, openId]);

    const todayDisplay = fmt(Math.floor(model.envelopes.reduce((acc, e) => acc + perDay(e.left, D), 0)));
    const openIndex = openId ? model.envelopes.findIndex((e) => e.id === openId) : -1;
    if (openIndex >= 0) lastOpenIdxRef.current = openIndex;
    const drawerOpen = openIndex >= 0;
    const drawerIdx = openIndex >= 0 ? openIndex : (lastOpenIdxRef.current < model.envelopes.length ? lastOpenIdxRef.current : -1);
    const dayUnit = fr ? `jour${D > 1 ? "s" : ""} restant${D > 1 ? "s" : ""}` : `day${D > 1 ? "s" : ""} left`;
    const dayLabel = `${D} ${dayUnit}`;
    const hasUndo = Boolean(model.last && model.last.idx === drawerIdx);
    const undoPresent = usePanelPresence(hasUndo, 160);
    if (hasUndo && model.last) {
      lastUndoTextRef.current = model.last.amount >= 0
        ? `${fr ? "Annuler" : "Undo"} −${fmt(model.last.amount)}`
        : `${fr ? "Annuler" : "Undo"} +${fmt(Math.abs(model.last.amount))}`;
    }

    const applyAmount = useCallback((idx: number, amount: number, dir: "out" | "in") => {
      if (readOnly || !(amount > 0) || !model.envelopes[idx]) return;
      flyEnvelopeBills(rowRef.current, idx, dir);
      const delta = dir === "in" ? amount : -amount;
      const nextEnvs = model.envelopes.map((env, i) => (i === idx ? { ...env, left: Math.round((env.left + delta) * 100) / 100 } : env));
      commit({ envelopes: nextEnvs, last: { idx, amount: dir === "out" ? amount : -amount }, period });
    }, [readOnly, model.envelopes, commit, period]);

    const submitAmount = useCallback(() => {
      const v = parseNum(draft);
      if (openIndex >= 0 && v > 0) {
        applyAmount(openIndex, v, mode);
        setDraft("");
        inputRef.current?.blur();
        return;
      }
      shake(inputRef.current?.closest<HTMLElement>(".sky-in-wrap") ?? null);
    }, [draft, openIndex, applyAmount, mode]);

    const undoLast = useCallback(() => {
      const prev = model.last;
      if (!prev || readOnly) return;
      const nextEnvs = model.envelopes.map((env, i) => (i === prev.idx ? { ...env, left: Math.round((env.left + prev.amount) * 100) / 100 } : env));
      commit({ envelopes: nextEnvs, last: null, period });
    }, [model.last, model.envelopes, readOnly, commit, period]);

    const onSignature = useCallback(() => runEnvelopeSignature(rowRef.current), []);

    const selectedText = useMemo(() => {
      if (!selection.hasSelection) return "";
      return model.envelopes
        .filter((e) => selection.isSelected(e.id))
        .map((e) =>
          e.left < 0
            ? (fr ? `${e.name} : dépassement ${fmt(Math.abs(e.left))}` : `${e.name}: over by ${fmt(Math.abs(e.left))}`)
            : (fr ? `${e.name} : reste ${fmt(e.left)} (${fmt(perDay(e.left, D))}/${fr ? "j" : "d"})` : `${e.name}: ${fmt(e.left)} left (${fmt(perDay(e.left, D))}/d)`),
        )
        .join("\n");
    }, [selection, model.envelopes, fr, D, fmt]);

    const canPaste = useCallback((text: string) => !readOnly && parseEnvelopePaste(text) !== null, [readOnly]);
    const onPasteText = useCallback((text: string) => {
      const parsed = parseEnvelopePaste(text);
      if (!parsed || readOnly) return;
      const getEnvs = () => Array.from(rowRef.current?.querySelectorAll<HTMLElement>(".en-env") ?? []);
      if (parsed.kind === "spend") {
        const idx = openIndex >= 0 ? openIndex : 0;
        if (model.envelopes[idx]) {
          flip(getEnvs, () => flushSync(() => {
            setOpenId(model.envelopes[idx]!.id);
            applyAmount(idx, parsed.amount, "out");
          }));
        }
        return;
      }
      const existingIdx = model.envelopes.findIndex((e) => e.name.toLowerCase() === parsed.name.toLowerCase());
      const nextEnvs = existingIdx >= 0
        ? model.envelopes.map((e, i) => (i === existingIdx ? { ...e, budget: parsed.budget, left: parsed.left } : e))
        : [...model.envelopes, { id: `env-${Date.now().toString(36)}`, name: parsed.name, budget: parsed.budget, left: parsed.left }];
      flip(getEnvs, () => flushSync(() => commit({ envelopes: nextEnvs, last: model.last, period })));
    }, [readOnly, openIndex, model.envelopes, model.last, applyAmount, commit, period]);

    return (
      <OutilFrame
        toolId={TOOL_ID}
        title={frameTitle}
        ink="prussian"
        collapsedLabel={`${todayDisplay}${fr ? " / j" : " / d"}`}
        selectedText={selectedText}
        canPaste={canPaste}
        onPasteText={onPasteText}
        onSignature={onSignature}
      >
        <div className="obj paper en">
          <div className="en-head">
            <div className="en-head-l">
              <div ref={periodRoving.containerRef} className="en-period forma-roving-host" role="group" aria-label={fr ? "Période" : "Period"} data-no-drag=""
                onPointerMove={periodRoving.onPointerMove} onPointerLeave={periodRoving.onPointerLeave}
                onFocusCapture={periodRoving.onFocusCapture} onBlurCapture={periodRoving.onBlurCapture}>
                <RovingPill style={periodRoving.pillStyle} />
                {(["week", "month"] as const).map((p) => (
                  <button key={p} type="button" className="en-period-b" aria-pressed={period === p} disabled={readOnly}
                    onClick={() => { if (period !== p) commit({ envelopes: model.envelopes, last: model.last, period: p }); }}>
                    {p === "week" ? (fr ? "Semaine" : "Week") : (fr ? "Mois" : "Month")}
                  </button>
                ))}
              </div>
              <span className="sec en-days" aria-label={dayLabel}>
                <LiquidTime text={String(D)} running={false} done={false} /> {dayUnit}
              </span>
            </div>
            <div className="en-today">
              <span className="en-today-v num" data-ink=""><LiquidTime text={todayDisplay} running={false} done={false} /></span>
              <span className="en-today-l">{fr ? "à dépenser aujourd’hui" : "to spend today"}</span>
            </div>
          </div>

          <div ref={rowRef} className="en-row" data-no-drag="" data-count={model.envelopes.length}>
            {model.envelopes.map((env) => {
              const over = env.left < 0;
              const isOpen = env.id === openId;
              const ratio = env.budget > 0 ? Math.max(0, env.left) / env.budget : 0;
              const billCount = Math.max(0, Math.min(BILL_SLOTS.length, Math.ceil(ratio * BILL_SLOTS.length)));
              return (
                <div
                  key={env.id}
                  className={`en-env${over ? " is-over" : ""}${isOpen ? " is-open" : ""}`}
                  data-selected={selection.isSelected(env.id) ? "true" : undefined}
                  onClick={(e) => {
                    const target = e.target instanceof Element ? e.target : null;
                    if (target?.closest("input")) return;
                    selection.toggleSelect(env.id, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
                    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                      setOpenId((prev) => (prev === env.id ? null : env.id));
                      setDraft("");
                    }
                  }}
                >
                  <button type="button" className="en-pocket" aria-expanded={isOpen}
                    aria-label={`${env.name}, ${fr ? "reste" : "left"} ${fmt(env.left)}`}>
                    <span className="en-bills" aria-hidden="true">
                      {BILL_SLOTS.map((k) => <i key={k} className={k >= billCount ? "is-gone" : undefined} />)}
                    </span>
                    <svg className="en-svg" viewBox="0 0 112 74" aria-hidden="true">
                      <path className="en-body" d={ENV_PATH} data-sk="" />
                      <path className="en-v" d="M2 2L56 40L110 2" data-sk="" />
                    </svg>
                    <span className="en-flap" aria-hidden="true" />
                  </button>
                  <span className="en-name-wrap">
                    <input
                      className="en-name" value={env.name} disabled={readOnly} maxLength={24}
                      aria-label={fr ? `Nom de l’enveloppe ${env.name}` : `Envelope name ${env.name}`}
                      onClick={(e) => e.stopPropagation()}
                      onFocus={() => { origEnvNameRef.current = env.name; }}
                      onChange={(e) => commit({ envelopes: model.envelopes.map((row) => (row.id === env.id ? { ...row, name: e.target.value } : row)), last: model.last, period })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit({ envelopes: model.envelopes.map((row) => (row.id === env.id ? { ...row, name: origEnvNameRef.current } : row)), last: model.last, period }); e.currentTarget.blur(); }
                      }}
                    />
                  </span>
                  <span className="en-left num" data-ink=""><LiquidTime text={fmt(env.left)} running={false} done={false} /></span>
                </div>
              );
            })}
          </div>

          <div className="forma-liquid-expand en-drawer" data-open={drawerOpen ? "true" : "false"} aria-hidden={!drawerOpen || undefined} inert={!drawerOpen || undefined}>
            <div className="forma-liquid-inner">
              <div className="en-spend" data-no-drag="">
                {drawerIdx >= 0 ? (
                  <>
                    <div ref={modeRoving.containerRef} className="en-mode forma-roving-host" role="group" aria-label={fr ? "Mouvement" : "Movement"}
                      onPointerMove={modeRoving.onPointerMove} onPointerLeave={modeRoving.onPointerLeave}
                      onFocusCapture={modeRoving.onFocusCapture} onBlurCapture={modeRoving.onBlurCapture}>
                      <RovingPill style={modeRoving.pillStyle} />
                      {(["out", "in"] as const).map((m) => (
                        <button key={m} type="button" className="en-mode-b" aria-pressed={mode === m} disabled={readOnly}
                          onClick={(e) => { pop(e.currentTarget, 0.92); setMode(m); }}>
                          {m === "out" ? `− ${fr ? "Retirer" : "Take out"}` : `+ ${fr ? "Ajouter" : "Add"}`}
                        </button>
                      ))}
                    </div>
                    <form className="en-tools" data-sym={prefixSym ? "pre" : "suf"} inert={readOnly ? true : undefined} onSubmit={(e) => { e.preventDefault(); submitAmount(); }}>
                      <SkyNumberInput value={draft} onChange={setDraft} onSubmit={submitAmount} suffix={sym}
                        ariaLabel={mode === "out" ? (fr ? "Montant à retirer" : "Amount to take out") : (fr ? "Montant à ajouter" : "Amount to add")}
                        inputRef={inputRef} />
                      <button type="submit" className="en-ok" disabled={readOnly} aria-label={fr ? "Valider" : "Confirm"}>OK</button>
                    </form>
                    {undoPresent ? (
                      <button type="button" className="link en-undo" data-closing={!hasUndo || undefined} inert={!hasUndo || undefined} disabled={readOnly || !hasUndo} onClick={undoLast}>
                        {lastUndoTextRef.current}
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
