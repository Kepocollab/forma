/* Debloated squarified treemap pane with breadcrumbs, GPU WAAPI FLIP & macOS TCC notice card. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { DiskNode } from "@/engine/systemBridgeClient";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { prefersReduced } from "../cadre/outilKit";
import { BrandAppLogo, LockIcon } from "./brandLogos";
import { captureTileBoxes, formatDiskGb, playTileFlip, squarifyNodes } from "./diskMapLayout";

interface Props {
  readonly loading?: boolean;
  readonly trail: readonly DiskNode[];
  readonly pathIds: readonly string[];
  readonly usedGb: number;
  readonly mode?: "native" | "demo";
  readonly tccLocked: boolean;
  readonly flipToken: number;
  readonly fr: boolean;
  readonly captureRef: MutableRefObject<() => void>;
  readonly onNavigate: (nextPath: string[]) => void;
  readonly onPurgeId: (purgeId: string, tileEl: HTMLElement) => void;
}

export function DiskTreemapPane({
  loading = false, trail, pathIds, usedGb, mode, tccLocked, flipToken, fr, captureRef, onNavigate, onPurgeId,
}: Props) {
  const [hovered, setHovered] = useState<DiskNode | null>(null);
  const [tccDismissed, setTccDismissed] = useState(false);
  const [tccClosing, setTccClosing] = useState(false);
  const [mapBox, setMapBox] = useState({ w: 344, h: 244 });
  const mapRef = useRef<HTMLDivElement | null>(null);
  const prevTilesRef = useRef<Map<string, DOMRect>>(new Map());
  const mountedRef = useRef(false);
  const tccTimerRef = useRef<number>(0);
  const showTcc = mode === "native" && tccLocked;

  useEffect(() => () => {
    if (tccTimerRef.current) {
      window.clearTimeout(tccTimerRef.current);
      tccTimerRef.current = 0;
    }
  }, []);

  captureRef.current = () => {
    prevTilesRef.current = captureTileBoxes(mapRef.current);
  };

  useEffect(() => {
    const el = mapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 40 && h > 40) {
        setMapBox((prev) => (Math.abs(prev.w - w) < 1 && Math.abs(prev.h - h) < 1 ? prev : { w, h }));
      }
    };
    const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(measure); });
    ro.observe(el);
    raf = requestAnimationFrame(measure);
    return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);

  const currentNode = trail[trail.length - 1];
  const activePathIds = useMemo(() => trail.slice(1).map((n) => n.id), [trail]);
  const tiles = useMemo(() => squarifyNodes(currentNode?.children ?? [], mapBox.w, mapBox.h, 5), [currentNode, mapBox.w, mapBox.h]);

  useLayoutEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    if (prevTilesRef.current.size > 0) {
      playTileFlip(mapRef.current, prevTilesRef.current);
      prevTilesRef.current = new Map();
    }
  }, [pathIds, flipToken]);

  const navigate = (next: string[]) => {
    prevTilesRef.current = captureTileBoxes(mapRef.current);
    setHovered(null);
    onNavigate(next);
  };

  const dismissTcc = () => {
    if (prefersReduced()) { setTccDismissed(true); return; }
    if (tccTimerRef.current) window.clearTimeout(tccTimerRef.current);
    setTccClosing(true);
    tccTimerRef.current = window.setTimeout(() => {
      tccTimerRef.current = 0;
      setTccDismissed(true);
      setTccClosing(false);
    }, 200);
  };

  return (
    <section className="dsk-map-col" aria-label={fr ? "Carte de stockage" : "Storage treemap"}>
      <div className="dsk-crumbs">
        <nav className="dsk-crumb-list" aria-label={fr ? "Chemin" : "Path"}>
          {loading ? <span className="dsk-skel-crumb forma-shimmer" aria-hidden="true" /> : trail.map((node, idx) => (
            <span key={node.id} className="dsk-crumb-wrap">
              {idx > 0 ? <span className="dsk-crumb-sep" aria-hidden="true">/</span> : null}
              <button type="button" className="dsk-crumb" disabled={idx === trail.length - 1} data-no-drag=""
                onClick={() => navigate(activePathIds.slice(0, idx))}>
                {node.name}
              </button>
            </span>
          ))}
        </nav>
        <span className="dsk-hover-read">
          {loading ? "—" : hovered
            ? <>{hovered.name} · <LiquidValue text={formatDiskGb(hovered.gb, fr)} /></>
            : <LiquidValue text={formatDiskGb(currentNode?.gb ?? usedGb, fr)} />}
        </span>
      </div>

      <div className="dsk-treemap" data-sk="1" ref={mapRef} data-no-drag="" aria-busy={loading || undefined}>
        {loading ? (
          <div className="dsk-treemap-skel" aria-hidden="true">
            <span className="dsk-tile-skel forma-shimmer" style={{ gridArea: "a" }} />
            <span className="dsk-tile-skel forma-shimmer" style={{ gridArea: "b" }} />
            <span className="dsk-tile-skel forma-shimmer" style={{ gridArea: "c" }} />
            <span className="dsk-tile-skel forma-shimmer" style={{ gridArea: "d" }} />
          </div>
        ) : tiles.map((t) => {
          const drillable = Boolean(t.node.children && t.node.children.length > 0);
          const purgeable = !drillable && Boolean(t.node.purgeId);
          const short = t.h < 60 || t.w < 74;
          const tiny = t.w < 50 || t.h < 34;
          return (
            <button key={t.node.id} type="button" className="dsk-tile" data-tile-id={t.node.id}
              data-tone={t.node.tone} data-drill={drillable ? "true" : undefined}
              data-purgeable={purgeable ? "true" : undefined} data-locked={showTcc && t.node.locked ? "true" : undefined}
              data-short={short ? "true" : undefined}
              title={`${t.node.name} · ${formatDiskGb(t.node.gb, fr)}${purgeable ? (fr ? " · Cliquer pour purger" : " · Click to purge") : ""}`}
              style={{ left: `${t.x.toFixed(1)}px`, top: `${t.y.toFixed(1)}px`, width: `${t.w.toFixed(1)}px`, height: `${t.h.toFixed(1)}px` }}
              onPointerEnter={() => setHovered(t.node)} onPointerLeave={() => setHovered((cur) => (cur?.id === t.node.id ? null : cur))}
              onFocus={() => setHovered(t.node)}
              onClick={(e) => {
                if (drillable) navigate([...activePathIds, t.node.id]);
                else if (purgeable && t.node.purgeId) onPurgeId(t.node.purgeId, e.currentTarget);
                else if (showTcc && t.node.locked) {
                  if (tccTimerRef.current) { window.clearTimeout(tccTimerRef.current); tccTimerRef.current = 0; }
                  setTccClosing(false);
                  setTccDismissed(false);
                }
              }}>
              {tiny ? (
                <span className="dsk-tile-gb">{formatDiskGb(t.node.gb, fr)}</span>
              ) : short ? (
                <span className="dsk-tile-inline">
                  <BrandAppLogo brand={t.node.brand} name={t.node.name} size={16} iconKey={t.node.iconKey} />
                  <span className="dsk-tile-inline-copy">
                    <span className="dsk-tile-name">{t.node.name}</span>
                    <span className="dsk-tile-gb">{formatDiskGb(t.node.gb, fr)}</span>
                  </span>
                  {drillable ? <span className="dsk-tile-arrow" aria-hidden="true">›</span> : null}
                </span>
              ) : (
                <>
                  <span className="dsk-tile-top">
                    <BrandAppLogo brand={t.node.brand} name={t.node.name} size={20} iconKey={t.node.iconKey} />
                    {drillable ? <span className="dsk-tile-arrow" aria-hidden="true">›</span> : null}
                    {showTcc && t.node.locked ? <span className="dsk-tile-lock" aria-label="TCC"><LockIcon size={13} /></span> : null}
                  </span>
                  <span className="dsk-tile-foot">
                    <span className="dsk-tile-name">{t.node.name}</span>
                    <span className="dsk-tile-gb">{formatDiskGb(t.node.gb, fr)}</span>
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {showTcc && !tccDismissed ? (
        <div className="dsk-tcc" data-closing={tccClosing ? "true" : undefined} role="status">
          <span className="dsk-tcc-text">
            {fr ? "Accès complet au disque requis pour Mail et Messages (macOS)." : "Full Disk Access needed for Mail & Messages (macOS)."}
          </span>
          <button type="button" className="dsk-tcc-close" aria-label={fr ? "Fermer" : "Dismiss"} data-no-drag="" onClick={dismissTcc}>×</button>
        </div>
      ) : null}
    </section>
  );
}
