import { Minus, Plus, Scan } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import { project } from "@/geography/projection";
import type { Atlas } from "@/geography/cityAtlas";

export interface Pin { id: string; label: string; index: number; point: PointFeature }
interface MapProps {
  source: GeoSource;
  pins: Pin[];
  selected: string;
  select: (id: string) => void;
  fr: boolean;
}

function clipOffset(zoom: number, size: { width: number; height: number }, x: number, y: number) {
  return { x: Math.max(0, Math.min(size.width * (zoom - 1), x)), y: Math.max(0, Math.min(size.height * (zoom - 1), y)) };
}

export function PlaceMap({ source, pins, selected, select, fr }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState({ width: 400, height: 300 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const positions = useMemo(() => pins.map(pin => pin.point.xy), [pins]);
  const atlas = "atlas" in source ? source as Atlas : null;
  const projection = useMemo(() => project(positions, source.lines, size.width, size.height, atlas?.land), [positions, source, size, atlas]);
  const active = projection.points[pins.findIndex(pin => pin.id === selected)];

  useLayoutEffect(() => {
    const node = view.current;
    if (!node) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = node;
      if (width > 0 && height > 0) setSize(old => old.height === height && old.width === width ? old : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    setOffset(clipOffset(zoom, size, zoom * (active?.x ?? size.width / 2) - size.width / 2,
      zoom * (active?.y ?? size.height / 2) - size.height / 2));
  }, [zoom, size.width, size.height, selected, active?.x, active?.y]);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || zoom === 1 ||
      (e.target instanceof Element && e.target.closest("button"))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: offset.x, top: offset.y };
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const origin = pan.current;
    if (!origin || origin.id !== e.pointerId) return;
    setOffset(clipOffset(zoom, size, origin.left + origin.x - e.clientX, origin.top + origin.y - e.clientY));
  };

  return <section className="geo-map" data-testid="place-map">
    <div className="geo-top">
      <span>{atlas ? fr ? "Carte des villes" : "City map" : fr ? "Couche du fichier" : "File layer"}</span>
      <div className="geo-buttons">
        <button type="button" className="geo-icon forma-press" disabled={zoom === 1} aria-label={fr ? "Dézoomer" : "Zoom out"}
          onClick={() => setZoom(value => Math.max(1, value / 2))}><Minus size={16} aria-hidden /></button>
        <button type="button" className="geo-icon forma-press" aria-label={fr ? "Tout cadrer" : "Fit all"}
          disabled={zoom === 1} onClick={() => setZoom(1)}><Scan size={16} aria-hidden /></button>
        <button type="button" className="geo-icon forma-press" disabled={zoom === 16} aria-label={fr ? "Zoomer" : "Zoom in"}
          onClick={() => setZoom(value => Math.min(16, 2 * value))}><Plus size={16} aria-hidden /></button>
      </div>
    </div>
    <div className="geo-viewport" ref={view} tabIndex={0} role="region" data-zoom={zoom}
      aria-label={fr ? "Carte hors ligne, flèches pour naviguer" : "Offline map, pan with arrow keys"}
      data-pan-x={Math.round(offset.x)} data-pan-y={Math.round(offset.y)}
      onPointerDown={down} onPointerMove={drag} onLostPointerCapture={() => { pan.current = null; }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || zoom === 1) return;
        const directions: Record<string, [number, number]> = { ArrowRight: [36, 0], ArrowLeft: [-36, 0], ArrowUp: [0, -36], ArrowDown: [0, 36] };
        const distance = directions[event.key];
        if (!distance) return;
        event.preventDefault();
        setOffset(current => clipOffset(zoom, size, current.x + distance[0], current.y + distance[1]));
      }}>
      <div className="geo-layer" style={{ width: zoom * size.width, height: zoom * size.height, transform: `translate3d(${-offset.x}px, ${-offset.y}px, 0)` }}>
        <svg width="100%" height="100%" aria-hidden>
          {projection.backdrop && <path d={projection.backdrop} transform={"scale(" + zoom + ")"} className="geo-atlas-land" vectorEffect="non-scaling-stroke" />}
          {projection.longitude.map(({ at, text }) => <g key={text}>
            <line x1={at * zoom} x2={at * zoom} y1={0} y2="100%" />
            <text x={at * zoom} y={17} textAnchor="middle">{text}</text>
          </g>)}
          {projection.latitude.map(({ at, text }) => <g key={text}>
            <line x1={0} x2="100%" y1={at * zoom} y2={at * zoom} />
            <text x={8} y={at * zoom - 5}>{text}</text>
          </g>)}
          {projection.path && <path d={projection.path} transform={"scale(" + zoom + ")"}
            fill="none" stroke="var(--fg-muted)" strokeWidth={1.35} vectorEffect="non-scaling-stroke" />}
        </svg>
        {pins.map((pin, index) => {
          const position = projection.points[index]!;
          return <button key={pin.id} type="button" data-testid="place-pin" aria-label={pin.label}
            className="geo-pin" aria-pressed={selected === pin.id} onClick={() => select(pin.id)}
            style={{ left: position.x * zoom, top: position.y * zoom }}>
            <span>{pin.index}</span>
          </button>;
        })}
      </div>
    </div>
    {atlas && <small className="geo-atlas-credit">Natural Earth · {fr ? "Centre indicatif" : "Approximate centre"}</small>}
  </section>;
}
