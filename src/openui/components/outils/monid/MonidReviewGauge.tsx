/* Forma × Monid · MonidReviewGauge (Full Signal) — photo studio, verdict, dot-plot prix, +N marchands & chaînage Matrice. */
import { useEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-monid.css";
import "@/styles/outils-monid-full.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { clamp } from "../cadre/outilKit";
import { commonsSearchUrl, parseCommonsImageSearch } from "@/engine/webImageSearch";
import { MonidSiteLogo } from "./MonidBrandIcons";
import { MonidPriceSpread } from "./MonidPriceSpread";
import { buildMonidReviewMatrixProgram, dispatchMonidChain } from "./monidChain";
import { buildProductOffers, buildReviewPoints, parseJsonObject, safeHttpUrl, type MonidLang } from "./monidShared";

const schema = z.object({
  subject: z.string().default("Sony WH-1000XM5"),
  score: z.number().default(84),
  reviewCount: z.number().default(142),
  pros: z.array(z.string()).default([]),
  cons: z.array(z.string()).default([]),
  sourceNote: z.string().default(""),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
  imageUrl: z.string().default(""),
  offers: z.array(z.string()).default([]),
});

export const MonidReviewGauge = defineComponent({
  name: "MonidReviewGauge",
  description:
    'Editorial product review card: studio product photo, score, price spread dot-plot, all deduplicated store offers with authentic brand logos, expandable +N merchant drawer, and 1-click WeightedMatrix chaining.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: MonidLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const savedInit = useRef(parseJsonObject(field.value)).current;
    const subject = props.subject.trim() || "Sony WH-1000XM5";
    const scoreValue = clamp(Math.round(Number.isFinite(props.score) ? props.score : 84), 0, 100);
    const rawCount = Number.isFinite(props.reviewCount) ? props.reviewCount : 142;
    const countLabel = `${Math.max(0, Math.round(rawCount)).toLocaleString(fr ? "fr-FR" : "en-US")} ${fr ? "avis" : "reviews"}`;
    const prosList = useMemo(() => buildReviewPoints(props.pros, "pro", lang), [props.pros, lang]);
    const consList = useMemo(() => buildReviewPoints(props.cons, "con", lang), [props.cons, lang]);
    const offers = useMemo(() => buildProductOffers(props.offers, subject, lang), [props.offers, subject, lang]);
    const [showAll, setShowAll] = useState(() => Boolean(savedInit?.showAll));
    const toggleShowAll = () => setShowAll((v) => {
      const next = !v;
      field.setValue(JSON.stringify({ showAll: next }));
      return next;
    });

    const rawImg = props.imageUrl.trim();
    const explicitImage = safeHttpUrl(rawImg) ?? (/^\/(?!\/)(?!.*\.\.)[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|avif)$/i.test(rawImg) ? rawImg : null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [imageSrc, setImageSrc] = useState<string | null>(explicitImage);
    const [imgLoaded, setImgLoaded] = useState(false);
    const [imgError, setImgError] = useState(false);
    useEffect(() => {
      setImgError(false); setImgLoaded(false);
      if (explicitImage) { setImageSrc(explicitImage); return; }
      setImageSrc(null);
      const ac = new AbortController();
      let alive = true;
      fetch(commonsSearchUrl(subject, 1, true), { signal: ac.signal, headers: { Accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (!alive) return;
          const next = safeHttpUrl(parseCommonsImageSearch(payload, 1)[0]?.thumbUrl);
          setImageSrc(next); setImgError(!next);
        }).catch((error: unknown) => {
          if (!alive || (error instanceof Error && error.name === "AbortError")) return;
          setImgError(true);
        });
      return () => { alive = false; ac.abort(); };
    }, [explicitImage, subject]);
    useEffect(() => {
      const el = imgRef.current;
      if (imageSrc && !imgError && el?.complete && el.naturalWidth > 0) setImgLoaded(true);
    }, [imageSrc, imgError]);

    const showFrame = Boolean(imageSrc && !imgError);
    const framePresent = usePanelPresence(showFrame, 190);
    const lastImgRef = useRef<string | null>(null);
    if (showFrame && imageSrc) lastImgRef.current = imageSrc;
    const shownImgSrc = showFrame ? imageSrc : lastImgRef.current;
    const activePro = prosList[0] ?? null, activeCon = consList[0] ?? null;
    const extras = offers.slice(3);
    const hasExtras = extras.length > 0;
    const extrasPresent = usePanelPresence(hasExtras, 190);
    const lastExtrasRef = useRef(extras);
    if (hasExtras) lastExtrasRef.current = extras;
    const shownExtras = hasExtras ? extras : lastExtrasRef.current;
    const roving = useRovingHighlight(".mnd-offer");
    const moreRoving = useRovingHighlight(".mnd-offer");
    const selectedText = `${subject} · ${scoreValue}/100${offers[0] ? ` · ${offers[0].store} ${offers[0].price}` : ""}`;

    const chainMatrix = () => {
      const code = buildMonidReviewMatrixProgram(subject, offers, lang);
      dispatchMonidChain({ code, prompt: `${subject} · ${fr ? "Matrice offres" : "Offers matrix"}` });
    };

    const renderOffer = (offer: (typeof offers)[number], idx: number, hiddenTab = false) => (
      <a key={`${offer.store}-${idx}`} className="mnd-offer" href={offer.url} target="_blank" rel="noopener noreferrer"
        data-no-drag="" data-best={idx === 0 ? "true" : undefined} tabIndex={hiddenTab ? -1 : undefined}>
        <MonidSiteLogo url={offer.url} source={offer.store} />
        <span className="mnd-offer-store">{offer.store}</span>
        {offer.rating ? <span className="mnd-offer-rate">{fr ? offer.rating.toFixed(1).replace(".", ",") : offer.rating.toFixed(1)}</span> : null}
        <span className="mnd-offer-price">{offer.price}</span>
        <span className="mnd-offer-arrow" aria-hidden="true">↗</span>
      </a>
    );

    return (
      <OutilFrame toolId="monid-review" title={fr ? "Monid · Avis" : "Monid · Review"} ink="forest" collapsedLabel={`${scoreValue}/100`} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj mnd-review" data-testid="outil-monid-review">
          <div className="mnd-prod-top">
            {framePresent && shownImgSrc ? (
              <div className={`mnd-prod-frame mnd-presence-fade${!imgLoaded ? " forma-shimmer" : ""}`} data-loaded={imgLoaded ? "true" : "false"} data-closing={!showFrame ? "true" : undefined}>
                <img ref={imgRef} className="mnd-prod-img" src={shownImgSrc} alt={subject} loading="lazy" decoding="async"
                  referrerPolicy="no-referrer" onLoad={() => setImgLoaded(true)} onError={() => { setImgError(true); setImgLoaded(false); }} />
              </div>
            ) : null}
            <div className="mnd-prod-stats">
              <h3 className="mnd-prod-title">{subject}</h3>
              <div className="mnd-prod-score-row">
                <span className="mnd-prod-score"><LiquidValue text={String(scoreValue)} /></span>
                <span className="mnd-prod-meta">/100 · <LiquidValue text={countLabel} /></span>
              </div>
              <div className="mnd-prod-pills">
                {activePro ? <div className="mnd-prod-line" title={activePro.text}><span className="mnd-sign mnd-sign-pro" aria-hidden="true">+</span><span className="mnd-prod-line-text">{activePro.text}</span></div> : null}
                {activeCon ? <div className="mnd-prod-line" title={activeCon.text}><span className="mnd-sign mnd-sign-con" aria-hidden="true">−</span><span className="mnd-prod-line-text">{activeCon.text}</span></div> : null}
              </div>
            </div>
          </div>

          <MonidPriceSpread offers={offers} fr={fr} />

          <div className="mnd-rule" aria-hidden="true" />

          <div className="mnd-offers forma-roving-host" ref={roving.containerRef}
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} />
            {offers.slice(0, 3).map((offer, idx) => renderOffer(offer, idx))}
          </div>

          {extrasPresent ? (
            <div className="mnd-vids-reveal" data-open={hasExtras && showAll ? "true" : "false"} data-closing={!hasExtras ? "true" : undefined} aria-hidden={!(hasExtras && showAll)}>
              <div className="mnd-vids-clip">
                <div className="mnd-offers mnd-offers-more forma-roving-host" ref={moreRoving.containerRef}
                  onPointerMove={moreRoving.onPointerMove} onPointerLeave={moreRoving.onPointerLeave}
                  onFocusCapture={moreRoving.onFocusCapture} onBlurCapture={moreRoving.onBlurCapture}>
                  <RovingPill style={moreRoving.pillStyle} />
                  {shownExtras.map((offer, idx) => renderOffer(offer, idx + 3, !(hasExtras && showAll)))}
                </div>
              </div>
            </div>
          ) : null}

          <footer className="mnd-chain-foot">
            {hasExtras ? (
              <button type="button" className="mnd-more-btn" data-no-drag="" aria-expanded={showAll} onClick={toggleShowAll}>
                {showAll ? (fr ? "Réduire" : "Less") : <>+ <LiquidValue text={String(extras.length)} /> {fr ? "marchands" : "stores"}</>}
              </button>
            ) : <span className="mnd-count-note"><LiquidValue text={String(offers.length)} /> {fr ? "marchands" : "stores"}</span>}
            <button type="button" className="mnd-chain-btn" data-no-drag="" onClick={chainMatrix}>
              {fr ? "Comparer en Matrice →" : "Compare in Matrix →"}
            </button>
          </footer>
        </div>
      </OutilFrame>
    );
  },
});
