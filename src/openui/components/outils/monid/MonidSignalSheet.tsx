/* Forma × Monid · MonidSignalSheet (Full Signal) — filtres catégories, résumés dépliables, +N articles & chaînage actions. */
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-monid.css";
import "@/styles/outils-monid-full.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { flip } from "../cadre/outilKit";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { MonidSiteLogo } from "./MonidBrandIcons";
import { buildMonidSignalPlanProgram, dispatchMonidChain } from "./monidChain";
import { buildSignalFindings, buildSignalMetrics, parseJsonObject, safeHttpUrl, type MonidLang, type SignalCategory } from "./monidShared";

const schema = z.object({
  title: z.string().default("Veille marché"),
  domain: z.string().default("web"),
  metrics: z.array(z.string()).default([]),
  findings: z.array(z.string()).default([]),
  sourceNote: z.string().default(""),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const MonidSignalSheet = defineComponent({
  name: "MonidSignalSheet",
  description:
    'Editorial Monid press index card (Full Signal): amber hero stat, category filter chips, expandable article summaries with authentic media logos, +N articles drawer, and 1-click ChecklistBoard action chaining.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: MonidLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const savedInit = useRef(parseJsonObject(field.value)).current;

    const title = props.title.trim() || (fr ? "Veille marché" : "Market watch");
    const metrics = useMemo(() => buildSignalMetrics(props.metrics, lang), [props.metrics, lang]);
    const findings = useMemo(() => buildSignalFindings(props.findings, lang), [props.findings, lang]);
    const [cat, setCat] = useState<SignalCategory>(() => {
      const c = savedInit?.cat;
      return c === "produit" || c === "marche" || c === "retours" ? c : "all";
    });
    const [openId, setOpenId] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(() => Boolean(savedInit?.showAll));
    const persistState = (nextCat: SignalCategory, nextAll: boolean) => {
      field.setValue(JSON.stringify({ cat: nextCat, showAll: nextAll }));
    };

    const activeCat: SignalCategory = cat === "all" || findings.some((f) => f.category === cat) ? cat : "all";
    const filtered = useMemo(() => (activeCat === "all" ? findings : findings.filter((f) => f.category === activeCat)), [findings, activeCat]);
    const primary = filtered.slice(0, 4);
    const extras = filtered.slice(4);
    const hasExtras = extras.length > 0;
    const extrasPresent = usePanelPresence(hasExtras, 190);
    const lastExtrasRef = useRef(extras);
    if (hasExtras) lastExtrasRef.current = extras;
    const shownExtras = hasExtras ? extras : lastExtrasRef.current;
    const heroValue = metrics[0]?.value ?? String(findings.length);
    const selectedText = findings.slice(0, 3).map((f) => `${f.title} (${f.source})`).join(" · ");

    const catRoving = useRovingHighlight(".mnd-cat-btn");
    const factRoving = useRovingHighlight(".mnd-fact-btn");
    const extraFactRoving = useRovingHighlight(".mnd-fact-btn");

    const selectCategory = (nextCat: SignalCategory) => {
      if (nextCat === activeCat) return;
      flip(
        () => Array.from(factRoving.containerRef.current?.querySelectorAll<HTMLElement>(".mnd-fact-item") ?? []),
        () => { flushSync(() => { setCat(nextCat); setOpenId(null); persistState(nextCat, showAll); }); },
        240,
      );
    };

    const cats: ReadonlyArray<{ id: SignalCategory; label: string }> = [
      { id: "all", label: fr ? "Tous" : "All" },
      { id: "produit", label: fr ? "Produit" : "Product" },
      { id: "marche", label: fr ? "Marché" : "Market" },
      { id: "retours", label: fr ? "Retours" : "Feedback" },
    ];

    const chainPlan = () => {
      const code = buildMonidSignalPlanProgram(title, filtered.length > 0 ? filtered : findings, lang);
      dispatchMonidChain({ code, prompt: `${fr ? "Actions veille" : "Watch actions"} · ${title}` });
    };

    const renderRow = (finding: (typeof findings)[number], hiddenTab = false) => {
      const href = safeHttpUrl(finding.url);
      const isOpen = openId === finding.id;
      const hasDetail = Boolean(finding.detail.trim());
      return (
        <div key={finding.id} className="mnd-fact-item">
          <button type="button" className="mnd-fact mnd-fact-btn" aria-expanded={isOpen} data-no-drag=""
            tabIndex={hiddenTab ? -1 : undefined}
            onClick={() => setOpenId((cur) => (cur === finding.id ? null : finding.id))}>
            <MonidSiteLogo url={href ?? ""} source={finding.source} />
            <span className="mnd-fact-text">{finding.title}</span>
            <span className="mnd-fact-src">{finding.source}</span>
          </button>
          <div className="mnd-vids-reveal" data-open={isOpen ? "true" : "false"} aria-hidden={!isOpen}>
            <div className="mnd-vids-clip">
              <div className="mnd-fact-detail">
                {hasDetail ? <p className="mnd-fact-summary">{finding.detail}</p> : null}
                {href ? (
                  <a className="mnd-fact-link" href={href} target="_blank" rel="noopener noreferrer" data-no-drag="" tabIndex={isOpen ? 0 : -1}>
                    {fr ? `Lire sur ${finding.source} ↗` : `Read on ${finding.source} ↗`}
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      );
    };

    return (
      <OutilFrame toolId="monid-signal" title={fr ? "Monid · Veille" : "Monid · Signal"} ink="amber" collapsedLabel={title} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj mnd-sheet" data-testid="outil-monid-signal">
          <div className="mnd-sheet-head">
            <h3 className="mnd-sheet-title">{title}</h3>
            <span className="mnd-hero-stat"><LiquidValue text={heroValue} /></span>
          </div>

          <div className="mnd-cats forma-roving-host" role="group" aria-label={fr ? "Catégories" : "Categories"}
            ref={catRoving.containerRef} onPointerMove={catRoving.onPointerMove} onPointerLeave={catRoving.onPointerLeave}
            onFocusCapture={catRoving.onFocusCapture} onBlurCapture={catRoving.onBlurCapture}>
            <RovingPill style={catRoving.pillStyle} />
            {cats.map((c) => {
              const count = c.id === "all" ? findings.length : findings.filter((f) => f.category === c.id).length;
              if (c.id !== "all" && count === 0) return null;
              return (
                <button key={c.id} type="button" className="mnd-cat-btn" aria-pressed={activeCat === c.id} data-no-drag=""
                  onClick={() => selectCategory(c.id)}>
                  {c.label} <span className="mnd-cat-cnt"><LiquidValue text={String(count)} /></span>
                </button>
              );
            })}
          </div>

          <div className="mnd-rule" aria-hidden="true" />

          <div className="mnd-facts forma-roving-host" ref={factRoving.containerRef}
            onPointerMove={factRoving.onPointerMove} onPointerLeave={factRoving.onPointerLeave}
            onFocusCapture={factRoving.onFocusCapture} onBlurCapture={factRoving.onBlurCapture}>
            <RovingPill style={factRoving.pillStyle} />
            {primary.map((f) => renderRow(f))}
          </div>

          {extrasPresent ? (
            <div className="mnd-vids-reveal" data-open={hasExtras && showAll ? "true" : "false"} data-closing={!hasExtras ? "true" : undefined} aria-hidden={!(hasExtras && showAll)}>
              <div className="mnd-vids-clip">
                <div className="mnd-facts mnd-facts-more forma-roving-host" ref={extraFactRoving.containerRef}
                  onPointerMove={extraFactRoving.onPointerMove} onPointerLeave={extraFactRoving.onPointerLeave}
                  onFocusCapture={extraFactRoving.onFocusCapture} onBlurCapture={extraFactRoving.onBlurCapture}>
                  <RovingPill style={extraFactRoving.pillStyle} />
                  {shownExtras.map((f) => renderRow(f, !(hasExtras && showAll)))}
                </div>
              </div>
            </div>
          ) : null}

          <footer className="mnd-chain-foot">
            {hasExtras ? (
              <button type="button" className="mnd-more-btn" data-no-drag="" aria-expanded={showAll}
                onClick={() => setShowAll((v) => { const n = !v; persistState(activeCat, n); return n; })}>
                {showAll ? (fr ? "Réduire" : "Less") : <>+ <LiquidValue text={String(extras.length)} /> {fr ? "articles" : "articles"}</>}
              </button>
            ) : <span className="mnd-count-note"><LiquidValue text={String(filtered.length)} /> {fr ? "articles" : "articles"}</span>}
            <button type="button" className="mnd-chain-btn" data-no-drag="" onClick={chainPlan}>
              {fr ? "Synthèse & actions →" : "Action plan →"}
            </button>
          </footer>
        </div>
      </OutilFrame>
    );
  },
});
