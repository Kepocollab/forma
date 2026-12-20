/* Outil 08 · Abonnements (disque du mois 31 graduations orienté sur le jour courant). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type FormEvent } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-bill-edit.css";
import "@/styles/outils-argent.css";
import { dialAngle, dialPolar, formatNextDebitDate, monthlyTotal, nextDebit, parseSubPaste, parseSubs } from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateSubState } from "./argentState";
import { SubDialSvg, playSubDialSignature, type DialMarkerPos } from "./SubDialSvg";
import { OutilFrame } from "../cadre/OutilFrame";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { CURRENCY_SYMBOL, EASE, anim, detectCurrency, emitOutilToast, formatMoney, parseNum, shake, today } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";

const TOOL_ID = "abonnements";
const DIAL_MARKERS = [1, 8, 15, 22] as const;
const DIAL_MARKER_POS: readonly DialMarkerPos[] = DIAL_MARKERS.map((d) => ({ day: d, pos: dialPolar(dialAngle(d), 60) }));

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
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const [isCompact, setIsCompact] = useState(false);
    const nameRef = useRef<HTMLInputElement | null>(null);
    const priceRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
      const mq = window.matchMedia("(max-width: 639px), (hover: none), (pointer: coarse)");
      const sync = () => setIsCompact(mq.matches);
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
    const activeHoverId = hoveredId && model.subs.some((s) => s.id === hoveredId) ? hoveredId : null;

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

    const onSignature = useCallback(() => playSubDialSignature(rotRef.current, dotsRef.current, targetRot, rafRef), [targetRot]);

    const toggleSub = useCallback((id: string, idx: number) => {
      if (readOnly) return;
      anim(dotsRef.current?.children[idx] ?? null, [{ transform: "scale(0.6)" }, { transform: "scale(1)" }], { duration: 220, easing: EASE.spring });
      commit({ subs: model.subs.map((row) => (row.id === id ? { ...row, on: !row.on } : row)) });
    }, [readOnly, model.subs, commit]);

    const handleDotHover = useCallback((id: string | null) => {
      setHoveredId(id);
      if (!id) { listRoving.clear(); return; }
      const hostEl = listRoving.containerRef.current;
      const li = hostEl ? Array.from(hostEl.querySelectorAll<HTMLElement>(".sb-list li")).find((el) => el.dataset.subId === id) ?? null : null;
      if (li) listRoving.showAt(li);
    }, [listRoving]);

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

    return (
      <OutilFrame toolId={TOOL_ID} title={fr ? "Abonnements" : "Subscriptions"} ink="prussian"
        collapsedLabel={`${monthDisplay}${fr ? "/mois" : "/mo"}`} selectedText={selectedText}
        canPaste={canPaste} onPasteText={onPasteText} onSignature={onSignature}>
        <div className="obj paper sb">
          <div className="sb-ring-wrap">
            <svg className="sb-ring" viewBox="0 0 190 190" role="group" aria-label={fr ? "Cadran des abonnements du mois" : "Monthly subscription dial"}>
              <circle className="sb-circle" cx="95" cy="95" r="82" data-sk="" />
              <SubDialSvg rotRef={rotRef} dotsRef={dotsRef} targetRot={targetRot} markers={DIAL_MARKER_POS}
                subs={model.subs} hoveredId={activeHoverId} readOnly={readOnly} fr={fr} fmt={fmt}
                onHover={handleDotHover} onToggle={toggleSub} />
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

            <div ref={listRoving.containerRef} className="forma-roving-host sb-list-wrap" data-no-drag=""
              onPointerMove={listRoving.onPointerMove}
              onPointerLeave={() => { setHoveredId(null); listRoving.onPointerLeave(); }}
              onFocusCapture={(e: ReactFocusEvent<HTMLDivElement>) => {
                const target = e.target as Element | null;
                const li = target?.closest?.(".sb-list li") as HTMLElement | null;
                if (!li) return;
                if (li.dataset.subId) setHoveredId(li.dataset.subId);
                try { if (!target?.matches?.(":focus-visible")) return; } catch { /* jsdom fallback */ }
                listRoving.showAt(li);
              }}
              onBlurCapture={(e: ReactFocusEvent<HTMLDivElement>) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHoveredId(null);
                listRoving.onBlurCapture(e);
              }}>
              <RovingPill style={listRoving.pillStyle} className="sb-list-pill" />
              <ul className="sb-list" data-has-remove={showRemove && !isCompact ? "true" : undefined} data-coarse-remove={showRemove && isCompact ? "true" : undefined}>
                {model.subs.map((s, idx) => (
                  <li key={s.id} className={s.on ? undefined : "is-off"} data-sub-id={s.id}
                    data-hovered={activeHoverId === s.id ? "true" : undefined}
                    data-selected={selection.isSelected(s.id) ? "true" : undefined}
                    onPointerEnter={(e) => { if (e.pointerType !== "touch") setHoveredId(s.id); }}
                    onClick={(e) => selection.toggleSelect(s.id, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}>
                    <button type="button" className="switch" role="switch" disabled={readOnly} aria-checked={s.on} aria-label={s.name}
                      onClick={(e) => { e.stopPropagation(); toggleSub(s.id, idx); }}><i /></button>
                    <span className="sb-n">{s.name}</span>
                    <span className="sb-d">{fr ? `le ${s.day}` : `d.${s.day}`}</span>
                    <span className="num sb-p">{fmt(s.price)}</span>
                    {showRemove ? (
                      <button type="button" className="outil-row-x" aria-label={fr ? `Retirer ${s.name}` : `Remove ${s.name}`}
                        onClick={(e) => { e.stopPropagation(); commit({ subs: model.subs.filter((row) => row.id !== s.id) }); }}>×</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>

            <div className="sb-save-wrap" data-open={annualSaved > 0.004 ? "true" : "false"}>
              <div className="sb-save-clip">
                <div className="sb-save num" aria-live="polite" aria-hidden={annualSaved > 0.004 ? undefined : true}
                  data-visible={annualSaved > 0.004 ? "true" : "false"}>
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
                    style={{ width: 46, textAlign: leadingSym ? "left" : "right" }} value={addPrice}
                    placeholder={fr ? "0,00" : "0.00"} aria-label={fr ? "Prix mensuel" : "Monthly price"}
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
