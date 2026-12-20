/* Calibrated interactive merchant price-spread dot-plot for MonidReviewGauge. */
import { useMemo, useState } from "react";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { ProductOffer } from "./monidShared";

export type PricedOffer = ProductOffer & { readonly priceNum: number };

interface Props {
  readonly offers: readonly ProductOffer[];
  readonly fr: boolean;
}

const fmtRate = (n: number, fr: boolean): string => (fr ? n.toFixed(1).replace(".", ",") : n.toFixed(1));

const isPricedOffer = (offer: ProductOffer): offer is PricedOffer =>
  typeof offer.priceNum === "number" && Number.isFinite(offer.priceNum) && offer.priceNum > 0;

/** Non-mutating numeric ascending sort of priced offers so index 0 is always the lowest price. */
export function sortPricedOffers(offers: readonly ProductOffer[]): readonly PricedOffer[] {
  return [...offers.filter(isPricedOffer)].sort((a, b) => a.priceNum - b.priceNum);
}

export function MonidPriceSpread({ offers, fr }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const priced = useMemo(() => sortPricedOffers(offers), [offers]);
  const first = priced[0];
  const last = priced[priced.length - 1];
  if (priced.length < 2 || !first || !last) return null;

  const min = first.priceNum;
  const max = last.priceNum;
  const span = Math.max(1, max - min);
  const toLeft = (val: number): number => 4 + ((val - min) / span) * 92;
  const mid = Math.floor(priced.length / 2);
  const medUpper = priced[mid]?.priceNum ?? min;
  const medLower = priced[mid - 1]?.priceNum ?? medUpper;
  const med = priced.length % 2 === 1 ? medUpper : (medLower + medUpper) / 2;
  const medPct = toLeft(med);
  const active = hoverIdx !== null ? (priced[hoverIdx] ?? first) : first;

  return (
    <div className="mnd-spread" data-no-drag="">
      <div className="mnd-spread-head">
        <span className="mnd-spread-label" style={{ fontVariantNumeric: "tabular-nums" }}>
          {active.store} · <LiquidValue text={active.price} />
          {active.rating ? <> · <LiquidValue text={fmtRate(active.rating, fr)} />/5</> : null}
        </span>
        <span className="mnd-spread-range"><LiquidValue text={first.price} /> – <LiquidValue text={last.price} /></span>
      </div>
      <div className="mnd-spread-track">
        <span className="mnd-spread-med" style={{ left: `${medPct.toFixed(1)}%` }} aria-hidden="true" />
        {priced.map((offer, i) => {
          const pct = toLeft(offer.priceNum);
          const isBest = i === 0;
          const isActive = hoverIdx === i;
          return (
            <button key={`${offer.store}-${offer.priceNum}-${i}`} type="button" className="mnd-spread-dot"
              data-best={isBest ? "true" : undefined} data-active={isActive ? "true" : undefined}
              style={{ left: `${pct.toFixed(1)}%` }}
              aria-label={`${offer.store} ${offer.price}`}
              onPointerEnter={() => setHoverIdx(i)} onPointerLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)} onBlur={() => setHoverIdx(null)} />
          );
        })}
      </div>
    </div>
  );
}
