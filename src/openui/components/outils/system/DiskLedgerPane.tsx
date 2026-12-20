/* Right-hand reclaimable ledger pane for DiskMap: honest shimmer loading, roving pill, smooth empty/restore exits. */
import type { MutableRefObject } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { DiskStatus, ReclaimItem } from "@/engine/systemBridgeClient";
import { BrandAppLogo } from "./brandLogos";
import { formatDiskGb } from "./diskMapLayout";

const SKEL_ROWS = [0, 1, 2, 3] as const;

interface Props {
  readonly loading: boolean;
  readonly mode: DiskStatus["mode"] | undefined;
  readonly reclaimable: readonly ReclaimItem[];
  readonly reclaimTotalGb: number;
  readonly freedGb: number;
  readonly purgedCount: number;
  readonly burningIds: Readonly<Record<string, boolean>>;
  readonly fr: boolean;
  readonly rowRefs: MutableRefObject<Map<string, HTMLDivElement>>;
  readonly onBurn: (item: ReclaimItem) => void;
  readonly onRestore: () => void;
  readonly onPurgeAll: () => void;
}

export function DiskLedgerPane({
  loading, mode, reclaimable, reclaimTotalGb, freedGb, purgedCount,
  burningIds, fr, rowRefs, onBurn, onRestore, onPurgeAll,
}: Props) {
  const rowRoving = useRovingHighlight(".dsk-row");
  const emptyOpen = !loading && reclaimable.length === 0;
  const emptyPresent = usePanelPresence(emptyOpen, 200);
  const showRestore = !loading && mode === "demo" && purgedCount > 0;
  const restorePresent = usePanelPresence(showRestore, 190);
  const itemLabel = reclaimable.length <= 1 ? (fr ? "élément" : "item") : (fr ? "éléments" : "items");

  return (
    <section className="dsk-ledger-col" aria-label={fr ? "À récupérer" : "Reclaimable"}>
      <div className="dsk-ledger-head">
        <span className="dsk-ledger-title">{fr ? "À récupérer" : "Reclaimable"}</span>
        <span className="dsk-ledger-sum">
          {loading ? "—" : reclaimTotalGb > 0
            ? <LiquidValue text={`+${formatDiskGb(reclaimTotalGb, fr)}`} />
            : (fr ? "Propre" : "Clean")}
        </span>
      </div>

      <div className="dsk-list forma-roving-host" ref={rowRoving.containerRef} aria-busy={loading || undefined}
        onPointerMove={rowRoving.onPointerMove} onPointerLeave={rowRoving.onPointerLeave}
        onFocusCapture={rowRoving.onFocusCapture} onBlurCapture={rowRoving.onBlurCapture}>
        <RovingPill style={rowRoving.pillStyle} />
        {loading ? SKEL_ROWS.map((idx) => (
          <div key={`skel-${idx}`} className="dsk-row-skel" aria-hidden="true">
            <span className="dsk-skel-ico forma-shimmer" />
            <span className="dsk-skel-copy">
              <span className="dsk-skel-bar forma-shimmer" style={{ width: idx % 2 === 0 ? "62%" : "48%" }} />
              <span className="dsk-skel-sub forma-shimmer" style={{ width: idx % 2 === 0 ? "78%" : "58%" }} />
            </span>
            <span className="dsk-skel-gb forma-shimmer" />
          </div>
        )) : reclaimable.map((item) => {
          const burning = Boolean(burningIds[item.id]);
          return (
            <div key={item.id} className="dsk-row-slot" data-burning={burning ? "true" : undefined}
              ref={(el) => { if (el) rowRefs.current.set(item.id, el); else rowRefs.current.delete(item.id); }}>
              <div className="dsk-row-clip"><div className="dsk-row">
                <BrandAppLogo brand={item.brand} name={item.name} size={20} />
                <div className="dsk-row-copy">
                  <span className="dsk-row-name">{item.name}</span>
                  <span className="dsk-row-path">{item.path}</span>
                </div>
                <span className="dsk-row-gb"><LiquidValue text={formatDiskGb(item.gb, fr)} /></span>
                <button type="button" className="dsk-burn-btn" disabled={burning} data-no-drag="" onClick={() => onBurn(item)}>
                  {fr ? "Brûler" : "Burn"}
                </button>
              </div></div>
            </div>
          );
        })}
        {emptyPresent ? (
          <div className="dsk-empty-slot" data-closing={!emptyOpen || undefined}>
            <div className="dsk-empty-clip">
              <p className="dsk-empty">
                {freedGb > 0
                  ? <LiquidValue text={fr ? `+${formatDiskGb(freedGb, fr)} libérés.` : `+${formatDiskGb(freedGb, fr)} freed.`} />
                  : (fr ? "Aucun cache volumineux." : "No large caches found.")}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      <footer className="dsk-foot">
        <span className="dsk-foot-stat">
          {loading
            ? (fr ? "Analyse…" : "Scanning…")
            : freedGb > 0
              ? <LiquidValue text={fr ? `+${formatDiskGb(freedGb, fr)} libérés` : `+${formatDiskGb(freedGb, fr)} freed`} />
              : <LiquidValue text={`${reclaimable.length} ${itemLabel}`} />}
        </span>
        <div className="dsk-foot-actions">
          {restorePresent ? (
            <button type="button" className="dsk-ghost-btn" data-no-drag=""
              data-closing={!showRestore || undefined} disabled={!showRestore} onClick={onRestore}>
              {fr ? "Rétablir" : "Restore"}
            </button>
          ) : null}
          <button type="button" className="dsk-cta-btn" disabled={loading || reclaimable.length === 0} data-no-drag="" onClick={onPurgeAll}>
            {fr ? "Purger caches" : "Purge caches"}
          </button>
        </div>
      </footer>
    </section>
  );
}
