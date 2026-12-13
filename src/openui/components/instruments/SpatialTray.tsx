import { Fragment, type ButtonHTMLAttributes, type CSSProperties } from "react";
import { isFitting, type Item, type Pieces } from "./spatialModel";

type Props = {
  items: Item[];
  width: number;
  height: number;
  pieces: Pieces;
  base: Pieces;
  members: string[];
  clashes: [string, string][];
  current: string;
  fr: boolean;
  actions: (id: string, rack: boolean) => ButtonHTMLAttributes<HTMLButtonElement>;
};

const fmtDim = (n: number, fr: boolean) => n.toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 });

function SymbolMark({ kind, index }: { kind: string; index: number }) {
  return (
    <span aria-hidden="true" className="fm-piece-mark">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
        {kind === "wall" ? (
          <path d="M3 9H29V23H3ZM8 9V11.5M24 9V11.5M8 20.5V23M24 20.5V23" />
        ) : kind === "fixture" ? (
          <rect x="4" y="6" width="24" height="20" rx="4" />
        ) : kind === "zone" ? (
          <>
            <circle cx="16" cy="16" r="12" strokeDasharray="4 3" />
            <circle cx="16" cy="16" r="4" />
          </>
        ) : (
          <rect x="5" y="4" width="22" height="24" rx="4" />
        )}
      </svg>
      <span>{index + 1}</span>
    </span>
  );
}

/**
 * Each item owns one button across both coordinate systems. A second handle
 * stays in its rack slot when on the floor, for overlapping items and groups.
 * The same DOM node keeps focus and pointer capture through a placement.
 */
export function SpatialTray({ items, width, height, pieces, base, members, clashes, current, fr, actions }: Props) {
  return (
    <>
      {items.map((item, index) => {
        const id = item.id;
        const p = pieces[id]!;
        const kind = isFitting(item.kind) ? item.kind : "object";
        const tint = kind === "wall" ? "wall" : String(index % 5);
        const selected = id === current;
        const conflict = clashes.some((pair) => pair.includes(id));
        const measured = p.w !== null && p.h !== null;
        const label = p.name || item.label;
        const confirmed = base[id]!.placed;
        const inHand = pieces !== base && members.includes(id);
        const position = inHand ? "preview" : confirmed ? "placed" : selected ? "proposal" : "reserve";
        const rack = position === "reserve";
        const rot = p.rot ?? 0;
        const vx = measured ? p.x / width : Math.min(0.84, Math.max(0.16, p.x / width));
        const vy = measured ? p.y / height : Math.min(0.84, Math.max(0.16, p.y / height));
        const style: CSSProperties | undefined = rack
          ? undefined
          : {
              left: "calc(50% + var(--room-span) * " + (vx - 0.5) + ")",
              top: 100 * vy + "%",
              ...(measured
                ? {
                    width: "calc(var(--room-span) * " + Math.min(1, p.w! / width) + ")",
                    height: Math.min(100, (p.h! * 100) / height) + "%",
                  }
                : {}),
              ...(rot ? { rotate: `${rot}deg` } : {}),
            };
        const state = conflict
          ? fr ? "Chevauchement" : "Overlap"
          : inHand
            ? fr ? "En déplacement" : "Moving"
            : confirmed
              ? fr ? "En place" : "Placed"
              : selected
                ? fr ? "Position proposée" : "Suggested position"
                : fr ? "En réserve" : "In reserve";
        const mark = <SymbolMark kind={kind} index={index} />;
        const slotContent = (
          <span className="fm-slot-inner">
            {mark}
            <span className="fm-slot-label" aria-hidden="true">
              {label}
            </span>
          </span>
        );
        const flipInner = rot > 90 && rot <= 270;
        const plotContent = (
          <span className="fm-plot-inner" style={flipInner ? { transform: "rotate(180deg)" } : undefined}>
            <span className="fm-plot-head">
              {mark}
              <span className="fm-plot-label" aria-hidden="true">
                {label}
              </span>
            </span>
            {measured && (
              <span className="fm-plot-dims" aria-hidden="true">
                {fmtDim(p.w!, fr)}×{fmtDim(p.h!, fr)}m
              </span>
            )}
          </span>
        );
        return (
          <Fragment key={id}>
            <button
              type="button"
              className={rack ? "fm-object fm-slot" : "fm-object fm-plot"}
              style={style}
              data-testid={"spatial-item-" + id}
              data-position={position}
              data-kind={kind}
              data-tint={tint}
              aria-label={label}
              aria-description={state}
              title={label}
              aria-pressed={selected}
              data-confirmed={confirmed}
              data-measured={measured}
              data-member={members.includes(id)}
              data-hit={conflict}
              data-x={p.x}
              data-y={p.y}
              data-rot={rot || undefined}
              {...actions(id, rack)}
            >
              {rack ? (
                <span className="fm-slot-bridge" data-testid={"spatial-card-" + id}>
                  {slotContent}
                </span>
              ) : (
                plotContent
              )}
            </button>
            {!rack && (
              <button
                type="button"
                className="fm-slot"
                data-testid={"spatial-card-" + id}
                data-kind={kind}
                data-tint={tint}
                aria-label={(fr ? "Choisir " : "Select ") + label}
                aria-description={state}
                title={label}
                aria-pressed={selected}
                data-confirmed={confirmed}
                data-hit={conflict}
                data-member={members.includes(id)}
                disabled={actions(id, true).disabled}
                {...actions(id, true)}
              >
                {slotContent}
              </button>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
