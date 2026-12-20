/* Process ledger list for SystemMonitor: honest shimmer loading, roving pill, GPU bars, liquid metrics & smooth empty exit. */
import type { MutableRefObject } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { SystemMetric } from "@/engine/systemOutilsIntent";
import type { SystemProcess } from "@/engine/systemBridgeClient";
import { clamp } from "../cadre/outilKit";
import { BrandAppLogo } from "./brandLogos";
import { formatMetricVal, localizeProcessHint } from "./systemMonitorHelpers";

const SKEL_ROWS = [0, 1, 2, 3, 4] as const;

interface Props {
  readonly loading: boolean;
  readonly metric: SystemMetric;
  readonly processes: readonly SystemProcess[];
  readonly maxVal: number;
  readonly burningIds: Readonly<Record<string, boolean>>;
  readonly fr: boolean;
  readonly listRef: MutableRefObject<HTMLDivElement | null>;
  readonly rowRefs: MutableRefObject<Map<string, HTMLDivElement>>;
  readonly onBurn: (proc: SystemProcess) => void;
}

export function SystemProcessList({
  loading, metric, processes, maxVal, burningIds, fr, listRef, rowRefs, onBurn,
}: Props) {
  const rowRoving = useRovingHighlight(".sys-row");
  const visible = processes.slice(0, 6);
  const emptyOpen = !loading && visible.length === 0;
  const emptyPresent = usePanelPresence(emptyOpen, 200);

  return (
    <div className="sys-list forma-roving-host" aria-busy={loading || undefined}
      ref={(node) => { listRef.current = node; rowRoving.containerRef.current = node; }}
      onPointerMove={rowRoving.onPointerMove} onPointerLeave={rowRoving.onPointerLeave}
      onFocusCapture={rowRoving.onFocusCapture} onBlurCapture={rowRoving.onBlurCapture}>
      <RovingPill style={rowRoving.pillStyle} />
      {loading ? SKEL_ROWS.map((idx) => (
        <div key={`skel-${idx}`} className="sys-row-skel" aria-hidden="true">
          <span className="sys-skel-ico forma-shimmer" />
          <span className="sys-skel-copy">
            <span className="sys-skel-bar forma-shimmer" style={{ width: idx % 2 === 0 ? "46%" : "36%" }} />
          </span>
          <span className="sys-skel-meter forma-shimmer" />
          <span className="sys-skel-val forma-shimmer" />
        </div>
      )) : visible.map((proc) => {
        const burning = Boolean(burningIds[proc.id]);
        const rawVal = metric === "ram" ? proc.ramGb : metric === "cpu" ? proc.cpuPct : proc.gpuPct;
        const barPct = clamp(Math.round((rawVal / maxVal) * 100), 6, 100);
        const hint = localizeProcessHint(proc, fr);
        return (
          <div key={proc.id} className="sys-row-slot" data-proc-id={proc.id} data-burning={burning ? "true" : undefined}
            ref={(el) => { if (el) rowRefs.current.set(proc.id, el); else rowRefs.current.delete(proc.id); }}>
            <div className="sys-row-clip">
              <div className="sys-row" data-protected={proc.protected ? "true" : undefined}>
                <BrandAppLogo brand={proc.brand} name={proc.name} size={22} iconKey={proc.iconKey} />
                <div className="sys-row-copy">
                  <span className="sys-row-name">{proc.name}</span>
                  {hint ? <span className="sys-row-hint">{hint}</span> : null}
                </div>
                <span className="sys-row-meter" aria-hidden="true">
                  <span className="sys-row-meter-fill" style={{ transform: `scaleX(${(barPct / 100).toFixed(3)})` }} />
                </span>
                <span className="sys-row-val"><LiquidValue text={formatMetricVal(proc, metric, fr)} /></span>
                {proc.protected ? (
                  <span className="sys-lock-tag" aria-label={fr ? "Protégé" : "Protected"}>{fr ? "Système" : "System"}</span>
                ) : (
                  <button type="button" className="sys-close-btn" disabled={burning} data-no-drag="" onClick={() => onBurn(proc)}>
                    {fr ? "Fermer" : "Close"}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {emptyPresent ? (
        <div className="sys-empty-slot" data-closing={!emptyOpen || undefined}>
          <div className="sys-empty-clip">
            <p className="sys-empty">{fr ? "Aucun processus actif à afficher." : "No active processes to display."}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
