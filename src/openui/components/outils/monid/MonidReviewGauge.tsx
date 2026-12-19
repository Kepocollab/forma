/* Forma × Monid · MonidReviewGauge — Fiche produit : photo studio, verdict chiffré et 3 meilleurs liens marchands. */
import { useEffect, useMemo, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-monid.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { clamp } from "../cadre/outilKit";
import { commonsSearchUrl, parseCommonsImageSearch } from "@/engine/webImageSearch";
import { buildProductOffers, buildReviewPoints, safeHttpUrl, type MonidLang } from "./monidShared";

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

const FRAME_ICON = (
  <svg className="mnd-prod-fallback" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="6" width="24" height="20" rx="3" />
    <circle cx="11.5" cy="12.5" r="2" />
    <path d="M4.5 22.5 12 15.5l5 4.5 4-3.5 6.5 5.5" />
  </svg>
);

export const MonidReviewGauge = defineComponent({
  name: "MonidReviewGauge",
  description:
    'Editorial product review card: studio product photo on the left, score and key pro/con stats on the right, and the 3 cheapest direct store links underneath. Pass subject, score (0-100), reviewCount, pros/cons ("Text|Source|https://…"), sourceNote, $state bound to "", lang ("fr" | "en"), optional imageUrl and offers ("Store|Price|https://…").',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: MonidLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    useStateField("state", props.state);
    const subject = props.subject.trim() || "Sony WH-1000XM5";
    const scoreValue = clamp(Math.round(Number.isFinite(props.score) ? props.score : 84), 0, 100);
    const rawCount = Number.isFinite(props.reviewCount) ? props.reviewCount : 142;
    const countLabel = `${Math.max(0, Math.round(rawCount)).toLocaleString(fr ? "fr-FR" : "en-US")} ${fr ? "avis" : "reviews"}`;
    const prosList = useMemo(() => buildReviewPoints(props.pros, "pro", lang), [props.pros, lang]);
    const consList = useMemo(() => buildReviewPoints(props.cons, "con", lang), [props.cons, lang]);
    const offers = useMemo(() => buildProductOffers(props.offers, subject, lang), [props.offers, subject, lang]);
    const activePro = prosList[0] ?? null;
    const activeCon = consList[0] ?? null;

    const rawImg = props.imageUrl.trim();
    const explicitImage = safeHttpUrl(rawImg) ?? (/^\/(?!\/)(?!.*\.\.)[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|avif)$/i.test(rawImg) ? rawImg : null);
    const [imageSrc, setImageSrc] = useState<string | null>(explicitImage);
    const [imgError, setImgError] = useState(false);
    useEffect(() => {
      setImgError(false);
      if (explicitImage) { setImageSrc(explicitImage); return; }
      setImageSrc(null);
      const ac = new AbortController();
      let alive = true;
      fetch(commonsSearchUrl(subject, 1, true), { signal: ac.signal, headers: { Accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (!alive) return;
          const next = safeHttpUrl(parseCommonsImageSearch(payload, 1)[0]?.thumbUrl);
          setImageSrc(next);
          setImgError(!next);
        }).catch((error: unknown) => {
          if (!alive || (error instanceof Error && error.name === "AbortError")) return;
          setImgError(true);
        });
      return () => { alive = false; ac.abort(); };
    }, [explicitImage, subject]);

    const selectedText = `${subject} · ${scoreValue}/100${activePro ? ` — ${activePro.text}` : ""}${activeCon ? ` · ${activeCon.text}` : ""}${offers[0] ? ` · ${offers[0].store} ${offers[0].price}` : ""}`;
    const roving = useRovingHighlight(".mnd-offer");

    return (
      <OutilFrame toolId="monid-review" title={fr ? "Monid · Avis" : "Monid · Review"} ink="forest" collapsedLabel={`${scoreValue}/100`} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj mnd-review" data-testid="outil-monid-review">
          <div className="mnd-prod-top">
            <div className="mnd-prod-frame">
              {imageSrc && !imgError ? (
                <img className="mnd-prod-img" src={imageSrc} alt={subject} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setImgError(true)} />
              ) : FRAME_ICON}
            </div>
            <div className="mnd-prod-stats">
              <h3 className="mnd-prod-title">{subject}</h3>
              <div className="mnd-prod-score-row">
                <span className="mnd-prod-score">{scoreValue}</span>
                <span className="mnd-prod-meta">/100 · {countLabel}</span>
              </div>
              <div className="mnd-prod-pills">
                {activePro ? (
                  <div className="mnd-prod-line" title={activePro.text}>
                    <span className="mnd-sign mnd-sign-pro" aria-hidden="true">+</span>
                    <span className="mnd-prod-line-text">{activePro.text}</span>
                  </div>
                ) : null}
                {activeCon ? (
                  <div className="mnd-prod-line" title={activeCon.text}>
                    <span className="mnd-sign mnd-sign-con" aria-hidden="true">−</span>
                    <span className="mnd-prod-line-text">{activeCon.text}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mnd-rule" aria-hidden="true" />

          <div className="mnd-offers forma-roving-host" ref={roving.containerRef}
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} />
            {offers.slice(0, 3).map((offer, idx) => (
              <a key={`${offer.store}-${idx}`} className="mnd-offer" href={offer.url} target="_blank" rel="noopener noreferrer"
                data-no-drag="" data-best={idx === 0 ? "true" : undefined}>
                <span className="mnd-offer-rank" aria-hidden="true">{String(idx + 1).padStart(2, "0")}</span>
                <span className="mnd-offer-store">{offer.store}</span>
                <span className="mnd-offer-price">{offer.price}</span>
                <span className="mnd-offer-arrow" aria-hidden="true">↗</span>
              </a>
            ))}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
