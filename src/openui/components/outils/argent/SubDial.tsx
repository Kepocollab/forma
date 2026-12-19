/* Outil 08 · Abonnements (disque du mois 31 graduations orienté sur le jour courant). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type FormEvent } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import "@/styles/outils-bill-edit.css";
import { dialAngle, dialPolar, formatNextDebitDate, monthlyTotal, nextDebit, parseSubPaste, parseSubs } from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateSubState } from "./argentState";
import { OutilFrame } from "../cadre/OutilFrame";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { CURRENCY_SYMBOL, EASE, anim, clamp, detectCurrency, emitOutilToast, formatMoney, parseNum, prefersReduced, shake, today } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";

const TOOL_ID = "abonnements";
const DIAL_TICKS = Array.from({ length: 31 }, (_, i) => {
  const deg = dialAngle(i + 1);
  const [x1, y1] = dialPolar(deg, 77);
  const [x2, y2] = dialPolar(deg, (i + 1) % 7 === 1 ? 69 : 73);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
}).join("");
const DIAL_MARKERS = [1, 8, 15, 22] as const;

export const SubDial = defineComponent({
  name: "SubDial",
  description:
    'Monthly subscription dial ("Salle de sport:1:29.90"). Toggle switches to cut subscriptions and see monthly/annual savings update live.',
  props: z.object({
    subs: z.array(z.string()).default([]),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawList = Array.isArray(props.subs) ? props.subs : [];
    const currency = host?.currency ?? detectCurrency(rawList.join(" "), lang);
    const sym = CURRENCY_SYMBOL[currency];
    const leadingSym = currency === "USD" || currency === "GBP" || lang === "en";
    const fmt = useCallback((n: number) => formatMoney(n, currency, lang), [currency, lang]);
    const propsSig = JSON.stringify({ subs: rawList, lang });
    const [addName, setAddName] = useState("");
    const [addPrice, setAddPrice] = useState("");
    const [listHover, setListHover] = useState(false);
    const [listFocus, setListFocus] = useState(false);
    const [isCoarse, setIsCoarse] = useState(false);
    const nameRef = useRef<HTMLInputElement | null>(null);
    const priceRef = useRef<HTMLInputElement | null>(null);
    useEffect(() => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
      const mq = window.matchMedia("(hover: none), (pointer: coarse)");
      const sync = () => setIsCoarse(mq.matches);
      sync();
      mq.addEventListener?.("change", sync);
      return () => mq.removeEventListener?.("change", sync);
    }, []);

    const fallback = useCallback(() => ({ subs: parseSubs(rawList, lang) }), [propsSig, lang]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validateSubState, fallback);

    const currentDay = today().getDate();
    const targetRot = -dialAngle(currentDay);
    const rotRef = useRef<SVGGElement | null>(null);
    const dotsRef = useRef<SVGGElement | null>(null);
    const rafRef = useRef(0);
    useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

    const mTotal = monthlyTotal(model.subs);
    const monthDisplay = fmt(mTotal);
    const yearDisplay = `${formatMoney(Math.round(mTotal * 12), currency, lang)}${fr ? "/an" : "/yr"}`;

    const nx = nextDebit(model.subs, currentDay);
    const annualSaved = model.subs.filter((s) => !s.on).reduce((acc, s) => acc + s.price, 0) * 12;

    const orderedIds = useMemo(() => model.subs.map((s) => s.id), [model.subs]);
    const selection = useOutilSelection(orderedIds);
    const listRoving = useRovingHighlight(".sb-list li");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".sb-list li, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onDown, true);
      return () => window.removeEventListener("pointerdown", onDown, true);
    }, [clearSelection]);

    const onSignature = useCallback(() => {
      if (prefersReduced()) return;
      cancelAnimationFrame(rafRef.current);
      const t1 = performance.now();
      const applyRot = (deg: number) => {
        if (!rotRef.current) return;
        rotRef.current.style.transform = `rotate(${deg.toFixed(2)}deg)`;
        rotRef.current.querySelectorAll<SVGTextElement>(".sb-day").forEach((t) => {
          t.style.transform = `rotate(${(-deg).toFixed(2)}deg)`;
        });
      };
      const step = (nowMs: number) => {
        const p = clamp((nowMs - t1) / 900, 0, 1);
        applyRot(targetRot * (1 - Math.pow(1 - p, 4)));
        if (p < 1) rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
      Array.from(dotsRef.current?.children ?? []).forEach((c, k) => {
        anim(c, [{ transform: "scale(0)" }, { transform: "scale(1)" }], {
          duration: 260, delay: 300 + k * 50, easing: EASE.spring, fill: "backwards",
        });
      });
    }, [targetRot]);

    const selectedText = useMemo(() => {
      if (!selection.hasSelection) return "";
      return model.subs.filter((s) => selection.isSelected(s.id)).map((s) => fr
        ? `${s.name} · le ${s.day} · ${fmt(s.price)}/mois${s.on ? "" : " (coupé)"}`
        : `${s.name} · day ${s.day} · ${fmt(s.price)}/mo${s.on ? "" : " (paused)"}`).join("\n");
    }, [selection, model.subs, fr, fmt]);

    const canPaste = useCallback((text: string) => !readOnly && parseSubPaste(text, currentDay).length > 0, [readOnly, currentDay]);
    const onPasteText = useCallback((text: string) => {
      const added = parseSubPaste(text, currentDay);
      if (readOnly || added.length === 0) return;
      commit({ subs: [...model.subs, ...added] });
    }, [readOnly, currentDay, model.subs, commit]);

    const submitAdd = (e: FormEvent) => {
      e.preventDefault();
      if (readOnly) return;
      const cleanName = addName.trim().slice(0, 32);
      const parsedPrice = parseNum(addPrice);
      if (!cleanName) { shake(nameRef.current); return; }
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) { shake(priceRef.current); return; }
      commit({ subs: [...model.subs, { id: `sub-${Date.now().toString(36)}-${model.subs.length}`, name: cleanName, day: currentDay, price: Math.round(parsedPrice * 100) / 100, on: true }] });
      setAddName(""); setAddPrice("");
      nameRef.current?.focus();
    };
    const showRemove = model.subs.length > 1 && !readOnly;
    const revealRemove = showRemove && (isCoarse || listHover || listFocus || selection.hasSelection);

    return (
      <OutilFrame toolId={TOOL_ID} title={fr ? "Abonnements" : "Subscriptions"} ink="prussian"
        collapsedLabel={`${monthDisplay}${fr ? "/mois" : "/mo"}`} selectedText={selectedText}
        canPaste={canPaste} onPasteText={onPasteText} onSignature={onSignature}>
        <div className="obj paper sb">
          <div className="sb-ring-wrap">
            <svg className="sb-ring" viewBox="0 0 190 190" aria-hidden="true">
              <circle className="sb-circle" cx="95" cy="95" r="82" data-sk="" />
              <g ref={rotRef} className="sb-rot" style={{ transform: `rotate(${targetRot.toFixed(2)}deg)` }}>
                <path className="sb-ticks" d={DIAL_TICKS} data-sk="" />
                {DIAL_MARKERS.map((d) => {
                  const [x, y] = dialPolar(dialAngle(d), 60);
                  return (
                    <text key={d} className="sb-day" x={x.toFixed(1)} y={y.toFixed(1)} style={{ transform: `rotate(${(-targetRot).toFixed(2)}deg)` }}>{d}</text>
                  );
                })}
                <g ref={dotsRef} className="sb-dots">
                  {model.subs.map((s) => {
                    const [x, y] = dialPolar(dialAngle(s.day), 82);
                    return <circle key={s.id} className={`sb-dot${s.on ? "" : " is-off"}`} cx={x.toFixed(1)} cy={y.toFixed(1)} r={(3.5 + Math.min(5, s.price / 6)).toFixed(1)} />;
                  })}
                </g>
              </g>
              <path className="sb-caret" d="M95 9 l-4.5 -7 h9z" />
            </svg>
            <div className="sb-center">
              <span className="num sb-month" data-ink=""><LiquidTime text={monthDisplay} running={false} done={false} /></span>
              <span className="sb-per">{fr ? "par mois" : "per month"}</span>
              <span className="num sb-year"><LiquidTime text={yearDisplay} running={false} done={false} /></span>
            </div>
          </div>

          <div className="sb-side">
            <div className="sb-next" data-ink="">
              {nx ? (
                <>
                  <span className="sec">{fr ? "Prochain" : "Next"}</span>
                  <span>{nx.name} · {formatNextDebitDate(nx.day, currentDay, lang)} · <b className="num"><LiquidTime text={fmt(nx.price)} running={false} done={false} /></b></span>
                </>
              ) : <span className="sec">{fr ? "Aucun prélèvement" : "No active debit"}</span>}
            </div>

            <div
              ref={listRoving.containerRef}
              className="forma-roving-host sb-list-wrap"
              data-no-drag=""
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setListHover(true); }}
              onPointerMove={listRoving.onPointerMove}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setListHover(false); listRoving.onPointerLeave(); }}
              onFocusCapture={(e: ReactFocusEvent<HTMLDivElement>) => {
                setListFocus(true);
                const target = e.target as Element | null;
                const li = target?.closest?.(".sb-list li") ?? null;
                if (!li) return;
                try { if (!target?.matches?.(":focus-visible")) return; } catch { /* jsdom fallback */ }
                listRoving.showAt(li);
              }}
              onBlurCapture={(e: ReactFocusEvent<HTMLDivElement>) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setListFocus(false);
                listRoving.onBlurCapture(e);
              }}
            >
              <RovingPill style={listRoving.pillStyle} className="sb-list-pill" />
              <ul className="sb-list">
                {model.subs.map((s, idx) => (
                  <li
                    key={s.id}
                    className={s.on ? undefined : "is-off"}
                    data-selected={selection.isSelected(s.id) ? "true" : undefined}
                    style={!showRemove
                      ? { gridTemplateColumns: "44px minmax(0, 1fr) auto auto" }
                      : isCoarse ? undefined : {
                        gridTemplateColumns: "44px minmax(0, 1fr) auto auto",
                        paddingRight: revealRemove ? 32 : 5,
                        transition: "padding-right 180ms var(--ease-settle), background-color 220ms var(--ease-settle), color 220ms var(--ease-settle)",
                      }}
                    onClick={(e) => selection.toggleSelect(s.id, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}
                  >
                    <button type="button" className="switch" role="switch" disabled={readOnly} aria-checked={s.on} aria-label={s.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (readOnly) return;
                        anim(dotsRef.current?.children[idx] ?? null, [{ transform: "scale(0.6)" }, { transform: "scale(1)" }], { duration: 220, easing: EASE.spring });
                        commit({ subs: model.subs.map((row) => (row.id === s.id ? { ...row, on: !row.on } : row)) });
                      }}><i /></button>
                    <span className="sb-n">{s.name}</span>
                    <span className="sb-d">{fr ? `le ${s.day}` : `d.${s.day}`}</span>
                    <span className="num sb-p">{fmt(s.price)}</span>
                    {showRemove ? (
                      <button type="button" className="outil-row-x" aria-label={fr ? `Retirer ${s.name}` : `Remove ${s.name}`}
                        style={isCoarse ? undefined : { position: "absolute", right: 4, top: "50%", marginTop: -12 }}
                        onClick={(e) => { e.stopPropagation(); commit({ subs: model.subs.filter((row) => row.id !== s.id) }); }}>×</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>

            <div style={{ display: "grid", gridTemplateRows: annualSaved > 0.004 ? "1fr" : "0fr", transition: "grid-template-rows 220ms var(--ease-settle)" }}>
              <div style={{ overflow: "hidden", minHeight: 0 }}>
                <div className="sb-save num" aria-live="polite" aria-hidden={annualSaved > 0.004 ? undefined : true}
                  data-visible={annualSaved > 0.004 ? "true" : "false"}
                  style={{ marginTop: annualSaved > 0.004 ? 9 : 0, minHeight: annualSaved > 0.004 ? 20 : 0, transition: "opacity 180ms var(--ease-settle), transform 180ms var(--ease-settle), margin-top 220ms var(--ease-settle)" }}>
                  {fr ? "Économie : " : "Savings: "}
                  <LiquidTime text={`${fmt(Math.round(annualSaved * 100) / 100)} ${fr ? "par an" : "per year"}`} running={false} done={false} />
                </div>
              </div>
            </div>
            {!readOnly ? (
              <form className="outil-inline-add" data-no-drag="" data-testid="sub-add-form" onSubmit={submitAdd}>
                <input ref={nameRef} type="text" className="outil-inline-in" value={addName} maxLength={32}
                  placeholder={fr ? "Ajouter un abonnement…" : "Add subscription…"}
                  aria-label={fr ? "Nom de l'abonnement" : "Subscription name"}
                  onChange={(e) => setAddName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") { setAddName(""); setAddPrice(""); e.currentTarget.blur(); } }} />
                <span aria-hidden="true" style={{ width: 1, height: 16, flex: "none", background: "var(--line-strong)" }} />
                <label style={{ display: "inline-flex", alignItems: "center", gap: 2, flex: "none" }}>
                  {leadingSym ? <span aria-hidden="true" style={{ fontSize: 12.5, color: "var(--fg-muted)" }}>{sym}</span> : null}
                  <input ref={priceRef} type="text" inputMode="decimal" className="num outil-inline-in outil-inline-num"
                    style={{ width: 46, textAlign: leadingSym ? "left" : "right" }}
                    value={addPrice} placeholder={fr ? "0,00" : "0.00"} aria-label={fr ? "Prix mensuel" : "Monthly price"}
                    onChange={(e) => setAddPrice(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") { setAddName(""); setAddPrice(""); e.currentTarget.blur(); } }} />
                  {!leadingSym ? <span aria-hidden="true" style={{ fontSize: 12.5, color: "var(--fg-muted)" }}>{sym}</span> : null}
                </label>
                <button type="submit" className="outil-inline-btn" aria-label={fr ? "Ajouter" : "Add"}>+</button>
              </form>
            ) : null}
            <div className="outil-util-foot" data-no-drag="">
              <button type="button" className="outil-util-btn" data-testid="sub-copy-summary" onClick={() => {
                const lines = model.subs.map((s) => `${s.name}: ${fmt(s.price)}/${fr ? "mois" : "mo"} (${fr ? `le ${s.day}` : `d.${s.day}`}${s.on ? "" : fr ? ", coupé" : ", paused"})`);
                lines.push(`Total: ${monthDisplay}/${fr ? "mois" : "mo"} (${yearDisplay})`);
                void writeClipboardSafe(lines.join("\n"));
                emitOutilToast(fr ? "Résumé copié" : "Summary copied");
              }}>{fr ? "Copier" : "Copy"}</button>
              {!readOnly ? (
                <button type="button" className="outil-util-btn" data-testid="sub-reset" onClick={() => commit(fallback())}>
                  {fr ? "Réinitialiser" : "Reset"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
