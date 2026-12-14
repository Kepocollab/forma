import { Minus, Plus, Scan } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import { project } from "@/geography/projection";
import type { Atlas } from "@/geography/cityAtlas";
import { usePlaceViewport, type MapOwner } from "./usePlaceViewport";
import { nextZoomStep, placeLabels, placeLegBadge, revealMapPin } from "./mapCamera";
import { useMapCamera } from "./useMapCamera";

export { revealMapPin } from "./mapCamera";
export interface Pin { id: string; label: string; index: number; point: PointFeature }

/** Great-circle distance in kilometres between two [lon, lat] points. */
export function haversineKm([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function routeDistanceKm(pins: readonly Pin[]): number {
  let total = 0;
  for (let i = 1; i < pins.length; i += 1) total += haversineKm(pins[i - 1]!.point.xy, pins[i]!.point.xy);
  return total;
}

interface MapProps {
  source: GeoSource;
  pins: Pin[];
  selected: string;
  select: (id: string) => void;
  fr: boolean;
  owner?: MapOwner;
  focusRequest?: number;
}

export function PlaceMap({ source, pins, selected, select, fr, owner, focusRequest = 0 }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState({ width: 400, height: 300 });
  const [touched, setTouched] = useState(false);
  const positions = useMemo(() => pins.map((pin) => pin.point.xy), [pins]);
  const atlas = "atlas" in source ? (source as Atlas) : null;
  const mapPadding = size.width < 390 ? 20 : 88;
  const projection = useMemo(() => project(positions, source.lines, size.width, size.height, atlas?.land, mapPadding, atlas?.borders), [positions, source, size, atlas, mapPadding]);
  const activeIdx = pins.findIndex((pin) => pin.id === selected);
  const active = projection.points[activeIdx];
  const viewport = usePlaceViewport(owner, size, focusRequest, active);
  const { zoom, offset, camera, animate } = viewport;
  const zoomText = `${zoom.toFixed(1).replace(".", fr ? "," : ".")}×`;

  const routePath = useMemo(() => projection.points.length < 2 ? ""
    : projection.points.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(""), [projection.points]);
  const activeLeg = useMemo(() => {
    if (activeIdx < 0 || pins.length < 2) return null;
    const fromIdx = activeIdx > 0 ? activeIdx - 1 : 0;
    const toIdx = activeIdx > 0 ? activeIdx : 1;
    const fromPt = projection.points[fromIdx], toPt = projection.points[toIdx];
    if (!fromPt || !toPt) return null;
    const km = Math.round(haversineKm(pins[fromIdx]!.point.xy, pins[toIdx]!.point.xy));
    return {
      fromIdx, toIdx, fromPt, toPt,
      path: `M${fromPt.x.toFixed(2)} ${fromPt.y.toFixed(2)}L${toPt.x.toFixed(2)} ${toPt.y.toFixed(2)}`,
      label: `${km.toLocaleString(fr ? "fr-FR" : "en-US")} km`,
    };
  }, [activeIdx, pins, projection.points, fr]);

  const viewPoints = useMemo(() => projection.points.map((p) => ({ x: p.x * zoom - offset.x, y: p.y * zoom - offset.y })), [projection.points, zoom, offset]);
  const legBadge = useMemo(() => activeLeg
    ? placeLegBadge(viewPoints[activeLeg.fromIdx]!, viewPoints[activeLeg.toIdx]!, activeLeg.label, viewPoints, size)
    : null, [activeLeg, viewPoints, size]);
  const labels = useMemo(() => placeLabels(viewPoints, pins, selected, size, activeLeg?.toIdx ?? -1, legBadge),
    [viewPoints, pins, selected, size, activeLeg, legBadge]);

  const isDragging = useCallback(() => pan.current !== null, []);
  const domRefs = useMapCamera({
    viewRef: view, size, setSize, camera, animate, isDragging, zoom, zoomAt: viewport.zoomAt,
    paintData: { size, points: projection.points, pins, selected, longitudes: projection.longitude, latitudes: projection.latitude, activeLeg },
  });

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || zoom <= 1.001 || (e.target instanceof Element && e.target.closest("button"))) return;
    setTouched(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: offset.x, top: offset.y };
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const origin = pan.current;
    if (!origin || origin.id !== e.pointerId) return;
    viewport.pan({ x: origin.left + origin.x - e.clientX, y: origin.top + origin.y - e.clientY }, false);
  };
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const start = pan.current;
    if (!start || start.id !== event.pointerId) return;
    pan.current = null;
    if (event.type === "pointerup") viewport.pan({ x: start.left + start.x - event.clientX, y: start.top + start.y - event.clientY });
    else viewport.pan({ x: start.left, y: start.top }, false);
  };

  const handleSectionKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
    if (["+", "=", "-", "_", "0", "Home"].includes(event.key)) setTouched(true);
    if (event.key === "+" || event.key === "=") { event.preventDefault(); viewport.closer(); }
    else if (event.key === "-" || event.key === "_") { event.preventDefault(); viewport.farther(); }
    else if (event.key === "0" || event.key === "Home") { event.preventDefault(); viewport.fit(); }
  };

  return (
    <section className="geo-map" data-testid="place-map" onKeyDown={handleSectionKeyDown}>
      <div className="geo-top">
        <span>{atlas ? (fr ? "Carte des villes" : "City map") : (fr ? "Couche du fichier" : "File layer")}</span>
        <div className="geo-buttons">
          <button type="button" className="geo-icon forma-press" disabled={zoom <= 1.001}
            aria-label={fr ? "Dézoomer" : "Zoom out"} aria-keyshortcuts="-" title={fr ? "Dézoomer (-)" : "Zoom out (-)"}
            onClick={() => { setTouched(true); viewport.farther(); }}><Minus size={16} aria-hidden /></button>
          <button type="button" className="geo-icon forma-press" disabled={zoom <= 1.001}
            aria-label={fr ? "Tout cadrer" : "Fit all"} aria-keyshortcuts="0 Home" title={fr ? "Tout cadrer (0)" : "Fit all (0)"}
            onClick={() => { setTouched(true); viewport.fit(); }}><Scan size={16} aria-hidden /></button>
          <button type="button" className="geo-icon forma-press" disabled={zoom >= 16}
            aria-label={fr ? "Zoomer" : "Zoom in"} aria-keyshortcuts="+ =" title={fr ? "Zoomer (+)" : "Zoom in (+)"}
            onClick={() => { setTouched(true); viewport.closer(); }}><Plus size={16} aria-hidden /></button>
          {zoom > 1.05 && <button type="button" className="geo-action tabular-nums" data-testid="geo-zoom-readout"
            aria-label={fr ? `Zoom ${zoomText}, revenir au cadrage complet` : `Zoom ${zoomText}, return to full view`}
            title={fr ? "Revenir à 1,0×" : "Return to 1.0×"}
            onClick={() => { setTouched(true); viewport.fit(); }}>{zoomText}</button>}
        </div>
      </div>
      <div className="geo-viewport" ref={view} tabIndex={0} role="region"
        data-zoom={Number(zoom.toFixed(2))} data-pan-x={Math.round(offset.x)} data-pan-y={Math.round(offset.y)}
        aria-label={fr ? "Carte, molette ou + et − pour zoomer, flèches pour naviguer, 0 pour réinitialiser" : "Map, scroll or + and − to zoom, pan with arrow keys, 0 to reset"}
        onWheel={(event) => { if (zoom > 1.001 || event.deltaY < 0) setTouched(true); }}
        onPointerDown={down} onPointerMove={drag} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onDoubleClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button")) return;
          setTouched(true);
          const rect = event.currentTarget.getBoundingClientRect();
          viewport.zoomAt(nextZoomStep(zoom, event.shiftKey ? -1 : 1), { x: event.clientX - rect.left, y: event.clientY - rect.top });
        }}
        onKeyDown={(event) => {
          const isViewportOrPin = event.target === event.currentTarget || (event.target instanceof Element && event.target.classList.contains("geo-pin"));
          if (!isViewportOrPin || zoom <= 1.001) return;
          const directions: Record<string, [number, number]> = { ArrowRight: [36, 0], ArrowLeft: [-36, 0], ArrowUp: [0, -36], ArrowDown: [0, 36] };
          const distance = directions[event.key];
          if (!distance) return;
          event.preventDefault();
          viewport.pan({ x: offset.x + distance[0], y: offset.y + distance[1] });
        }}>
        <div ref={(el) => { domRefs.current.layer = el; }} className="geo-layer"
          style={{ width: zoom * size.width, height: zoom * size.height, transform: `translate3d(${-offset.x}px, ${-offset.y}px, 0)` }}>
          <svg width="100%" height="100%" aria-hidden>
            <g ref={(el) => { domRefs.current.scaleGroup = el; }} transform={`scale(${zoom})`}>
              {projection.backdrop && <path d={projection.backdrop} className="geo-atlas-land" vectorEffect="non-scaling-stroke" />}
              {projection.references && <path d={projection.references} className="geo-atlas-lines" vectorEffect="non-scaling-stroke" />}
              {projection.path && <path d={projection.path} className="geo-file-geometry" fill="none" strokeWidth={1.35} vectorEffect="non-scaling-stroke" />}
              {routePath && <path d={routePath} className="geo-route-line" fill="none" vectorEffect="non-scaling-stroke" />}
              {activeLeg && <path d={activeLeg.path} className="geo-route-active" fill="none" vectorEffect="non-scaling-stroke" />}
            </g>
            {projection.longitude.map(({ at, text }, i) => <g key={text}>
              <line ref={(el) => { domRefs.current.lonLines[i] = el; }} x1={at * zoom} x2={at * zoom} y1={0} y2="100%" />
              <text ref={(el) => { domRefs.current.lonTexts[i] = el; }} x={at * zoom} y={17} textAnchor="middle">{text}</text>
            </g>)}
            {projection.latitude.map(({ at, text }, i) => <g key={text}>
              <line ref={(el) => { domRefs.current.latLines[i] = el; }} x1={0} x2="100%" y1={at * zoom} y2={at * zoom} />
              <text ref={(el) => { domRefs.current.latTexts[i] = el; }} x={8} y={at * zoom - 5}>{text}</text>
            </g>)}
          </svg>
          {pins.map((pin, index) => {
            const position = projection.points[index]!;
            return (
              <button key={pin.id} ref={(el) => { domRefs.current.pins[index] = el; }} type="button" data-testid="place-pin"
                aria-label={pin.label} className="geo-pin" aria-pressed={selected === pin.id} onClick={() => select(pin.id)}
                onFocus={(event) => {
                  if (zoom > 1.001 && event.currentTarget.matches(":focus-visible")) {
                    viewport.pan(revealMapPin(position, zoom, size, offset));
                  }
                }}
                style={{ transform: `translate3d(${position.x * zoom}px, ${position.y * zoom}px, 0) translate(-50%, -50%)` }}>
                <span>{pin.index}</span>
              </button>
            );
          })}
        </div>
        {pins.map((pin, index) => {
          const box = labels.get(pin.id);
          return (
            <span key={pin.id} ref={(el) => { domRefs.current.labels[index] = el; }} aria-hidden="true"
              className="geo-pin-label" data-testid={box ? "place-label" : undefined}
              style={{ maxWidth: box?.w ?? 156, transform: box ? `translate3d(${box.x}px, ${box.y}px, 0)` : undefined, opacity: box ? 1 : 0, visibility: box ? "visible" : "hidden" }}>
              {pin.label}
            </span>
          );
        })}
        {activeLeg && (
          <span ref={(el) => { domRefs.current.legBadge = el; }} aria-hidden="true" className="geo-leg-badge"
            data-testid={legBadge ? "place-leg-badge" : undefined}
            style={{ transform: legBadge ? `translate3d(${legBadge.cx}px, ${legBadge.cy}px, 0) translate(-50%, -50%)` : undefined, opacity: legBadge ? 1 : 0, visibility: legBadge ? "visible" : "hidden" }}>
            {activeLeg.label}
          </span>
        )}
      </div>
      <small data-testid="geo-gesture-hint" aria-hidden={touched || undefined}
        className="motion-safe:transition-opacity motion-safe:duration-200 motion-safe:ease-[var(--ease-morph)]"
        style={{ fontSize: 12, color: "var(--fg-muted)", opacity: touched ? 0 : 1, pointerEvents: touched ? "none" : undefined }}>
        {fr ? "Molette ou +/− pour zoomer · Clic sur un repère pour centrer" : "Scroll or +/− to zoom · Click any pin to focus"}
      </small>
      {atlas && <small className="geo-atlas-credit">Natural Earth · {fr ? "Centre indicatif" : "Approximate centre"}</small>}
    </section>
  );
}
