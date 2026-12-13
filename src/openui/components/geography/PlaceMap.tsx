import { Minus, Plus, Scan } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import { project } from "@/geography/projection";
import { usePlaceViewport, type MapOwner } from "./usePlaceViewport";
import type { Atlas } from "@/geography/cityAtlas";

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
  for (let i = 1; i < pins.length; i++) total += haversineKm(pins[i - 1]!.point.xy, pins[i]!.point.xy);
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

function clipOffset(zoom: number, size: { width: number; height: number }, x: number, y: number) {
  return { x: Math.max(0, Math.min(size.width * (zoom - 1), x)), y: Math.max(0, Math.min(size.height * (zoom - 1), y)) };
}

type Position = {x:number;y:number};

/** Reveal a focused 44px target and its outline without changing map scale. */
export function revealMapPin(point:Position,zoom:number,size:{width:number;height:number},offset:Position):Position {
  const reveal=(at:number,origin:number,span:number)=>{
    const pad=Math.min(24,span/2);
    return Math.min(Math.max(origin,at*zoom-span+pad),at*zoom-pad);
  };
  const next=clipOffset(zoom,size,reveal(point.x,offset.x,size.width),reveal(point.y,offset.y,size.height));
  return next.x===offset.x && next.y===offset.y ? offset : next;
}
type Box = { x: number; y: number; w: number; h: number };

function hitsSegment(b: Box, a: Position, c: Position): boolean {
  let t0 = 0, t1 = 1;
  const dx = c.x - a.x, dy = c.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x - (b.x - 3)], [dx, b.x + b.w + 3 - a.x],
    [-dy, a.y - (b.y - 3)], [dy, b.y + b.h + 3 - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return false; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return t0 <= t1;
}

function placeLabels(
  points: Position[], pins: Pin[], selected: string, size: { width: number; height: number }, activeLegToIdx: number, obstacle?: Box | null,
) {
  const visible=(p:Position)=>p.x>=0 && p.y>=0 && p.x<=size.width && p.y<=size.height;
  const pinBoxes:Box[]=points.filter(visible).map(p=>({x:p.x-22,y:p.y-22,w:44,h:44}));
  const labelBoxes:Box[]=obstacle ? [obstacle] : [];
  const segments:[Position,Position,boolean][]=[];
  for (let i=1;i<points.length;i++) segments.push([points[i-1]!,points[i]!,i===activeLegToIdx]);
  const labels=new Map<string,Box>();
  const order=pins.map((pin,i)=>({pin,point:points[i]!})).sort((a,b)=>Number(b.pin.id===selected)-Number(a.pin.id===selected));
  for (const {pin,point} of order) {
    if(!visible(point)) continue;
    const w=Math.min(size.width-12,Math.min(156,Math.max(52,16+pin.label.length*7.6))), h=23;
    const centre=Math.max(4,Math.min(size.width-w-4,point.x-w/2));
    const pad=25, diag=20, wide=34;
    const candidates=[
      {x:point.x+pad,y:point.y-h/2,bias:0},{x:point.x-w-pad,y:point.y-h/2,bias:1},
      {x:centre,y:point.y+pad,bias:2},{x:centre,y:point.y-h-pad,bias:3},
      {x:point.x+diag,y:point.y-h-diag,bias:5},{x:point.x-w-diag,y:point.y-h-diag,bias:6},
      {x:point.x+diag,y:point.y+diag,bias:7},{x:point.x-w-diag,y:point.y+diag,bias:8},
      {x:point.x+wide,y:point.y-h/2,bias:12},{x:point.x-w-wide,y:point.y-h/2,bias:13},
      {x:centre,y:point.y+wide,bias:14},{x:centre,y:point.y-h-wide,bias:15},
    ];
    let best:{x:number;y:number;score:number}|undefined;
    for (const c of candidates) {
      if (c.x<4 || c.y<4 || c.x+w>size.width-4 || c.y+h>size.height-4) continue;
      if (pinBoxes.some(b=>b.x<c.x+w && b.x+b.w>c.x && b.y<c.y+h && b.y+b.h>c.y)) continue;
      if (labelBoxes.some(b=>b.x<c.x+w+4 && b.x+b.w+4>c.x && b.y<c.y+h+4 && b.y+b.h+4>c.y)) continue;
      const cross=segments.reduce((n,[a,b,act])=>n+(hitsSegment({x:c.x,y:c.y,w,h},a,b)?(act?2000:1000):0),0);
      const score=cross+c.bias;
      if (!best || score<best.score) best={x:c.x,y:c.y,score};
    }
    if(!best) continue;
    const box={x:best.x,y:best.y,w,h};
    labels.set(pin.id,box);labelBoxes.push(box);
  }
  return labels;
}

function placeLegBadge(
  a: Position, b: Position, label: string, points: Position[], size: { width: number; height: number },
): (Box & { cx: number; cy: number; label: string }) | null {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  if (mx < -8 || mx > size.width + 8 || my < -8 || my > size.height + 8) return null;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (len < 6) return null;
  const nx = -dy / len, ny = dx / len;
  const w = Math.min(size.width - 12, Math.max(54, 18 + label.length * 7.2)), h = 22;
  const pinBoxes = points.filter(p => p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height)
    .map(p => ({ x: p.x - 22, y: p.y - 22, w: 44, h: 44 }));
  for (const off of [0, 16, -16, 26, -26]) {
    const cx = mx + nx * off, cy = my + ny * off;
    const x = cx - w / 2, y = cy - h / 2;
    if (x < 4 || y < 4 || x + w > size.width - 4 || y + h > size.height - 4) continue;
    if (pinBoxes.some(pb => pb.x < x + w && pb.x + pb.w > x && pb.y < y + h && pb.y + pb.h > y)) continue;
    return { x, y, w, h, cx, cy, label };
  }
  const cx = Math.max(w / 2 + 4, Math.min(size.width - w / 2 - 4, mx + nx * 18));
  const cy = Math.max(h / 2 + 4, Math.min(size.height - h / 2 - 4, my + ny * 18));
  return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy, label };
}

export function PlaceMap({ source, pins, selected, select, fr, owner, focusRequest=0 }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState({ width: 400, height: 300 });
  const positions = useMemo(() => pins.map(pin => pin.point.xy), [pins]);
  const atlas = "atlas" in source ? source as Atlas : null;
  const projection = useMemo(() => project(positions, source.lines, size.width, size.height, atlas?.land, 96, atlas?.borders), [positions, source, size, atlas]);
  const activeIdx = pins.findIndex(pin => pin.id === selected);
  const active = projection.points[activeIdx];
  const viewport=usePlaceViewport(owner,size,focusRequest,active);
  const {zoom,offset}=viewport;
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
  const viewPoints = useMemo(() => projection.points.map(p => ({ x: p.x * zoom - offset.x, y: p.y * zoom - offset.y })), [projection.points, zoom, offset]);
  const legBadge = useMemo(() => activeLeg
    ? placeLegBadge(viewPoints[activeLeg.fromIdx]!, viewPoints[activeLeg.toIdx]!, activeLeg.label, viewPoints, size)
    : null, [activeLeg, viewPoints, size]);
  const labels = useMemo(() => placeLabels(viewPoints, pins, selected, size, activeLeg?.toIdx ?? -1, legBadge),
    [viewPoints, pins, selected, size, activeLeg, legBadge]);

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

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || zoom === 1 ||
      (e.target instanceof Element && e.target.closest("button"))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: offset.x, top: offset.y };
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const origin = pan.current;
    if (!origin || origin.id !== e.pointerId) return;
    viewport.pan({x:origin.left + origin.x - e.clientX, y:origin.top + origin.y - e.clientY},false);
  };
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const start=pan.current;
    if (!start || start.id!==event.pointerId) return;
    pan.current=null;
    if (event.type==="pointerup") viewport.pan({x:start.left+start.x-event.clientX,y:start.top+start.y-event.clientY});
    else viewport.pan({x:start.left,y:start.top},false);
  };

  return <section className="geo-map" data-testid="place-map">
    <div className="geo-top">
      <span>{atlas ? fr ? "Carte des villes" : "City map" : fr ? "Couche du fichier" : "File layer"}</span>
      <div className="geo-buttons">
        <button type="button" className="geo-icon forma-press" disabled={zoom === 1} aria-label={fr ? "Dézoomer" : "Zoom out"}
          onClick={viewport.farther}><Minus size={16} aria-hidden /></button>
        <button type="button" className="geo-icon forma-press" aria-label={fr ? "Tout cadrer" : "Fit all"}
          disabled={zoom === 1} onClick={viewport.fit}><Scan size={16} aria-hidden /></button>
        <button type="button" className="geo-icon forma-press" disabled={zoom === 16} aria-label={fr ? "Zoomer" : "Zoom in"}
          onClick={viewport.closer}><Plus size={16} aria-hidden /></button>
      </div>
    </div>
    <div className="geo-viewport" ref={view} tabIndex={0} role="region" data-zoom={zoom}
      aria-label={fr ? "Carte, flèches pour naviguer" : "Map, pan with arrow keys"}
      data-pan-x={Math.round(offset.x)} data-pan-y={Math.round(offset.y)}
      onPointerDown={down} onPointerMove={drag} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || zoom === 1) return;
        const directions: Record<string, [number, number]> = { ArrowRight: [36, 0], ArrowLeft: [-36, 0], ArrowUp: [0, -36], ArrowDown: [0, 36] };
        const distance = directions[event.key];
        if (!distance) return;
        event.preventDefault();
        viewport.pan({x:offset.x+distance[0],y:offset.y+distance[1]});
      }}>
      <div className="geo-layer" style={{ width: zoom * size.width, height: zoom * size.height, transform: `translate3d(${-offset.x}px, ${-offset.y}px, 0)` }}>
        <svg width="100%" height="100%" aria-hidden>
          {projection.backdrop && <path d={projection.backdrop} transform={"scale(" + zoom + ")"} className="geo-atlas-land" vectorEffect="non-scaling-stroke" />}
          {projection.references && <path d={projection.references} transform={"scale(" + zoom + ")"} className="geo-atlas-lines" vectorEffect="non-scaling-stroke" />}
          {projection.longitude.map(({ at, text }) => <g key={text}>
            <line x1={at * zoom} x2={at * zoom} y1={0} y2="100%" />
            <text x={at * zoom} y={17} textAnchor="middle">{text}</text>
          </g>)}
          {projection.latitude.map(({ at, text }) => <g key={text}>
            <line x1={0} x2="100%" y1={at * zoom} y2={at * zoom} />
            <text x={8} y={at * zoom - 5}>{text}</text>
          </g>)}
          {projection.path && <path d={projection.path} transform={"scale(" + zoom + ")"}
            className="geo-file-geometry" fill="none" strokeWidth={1.35} vectorEffect="non-scaling-stroke" />}
          {routePath && <path d={routePath} transform={"scale(" + zoom + ")"}
            className="geo-route-line" fill="none" vectorEffect="non-scaling-stroke" />}
          {activeLeg && <path d={activeLeg.path} transform={"scale(" + zoom + ")"}
            className="geo-route-active" fill="none" vectorEffect="non-scaling-stroke" />}
        </svg>
        {pins.map((pin, index) => {
          const position = projection.points[index]!;
          return <button key={pin.id} type="button" data-testid="place-pin" aria-label={pin.label}
            className="geo-pin" aria-pressed={selected === pin.id} onClick={() => select(pin.id)}
            onFocus={event=>{
              // A pointer press must keep its own target. Keyboard focus may
              // reveal a pin without selecting it or editing the workspace.
              if (zoom>1 && event.currentTarget.matches(":focus-visible")) {
                viewport.pan(revealMapPin(position,zoom,size,offset));
              }
            }}
            style={{ left: position.x * zoom, top: position.y * zoom }}>
            <span>{pin.index}</span>
          </button>;
        })}
      </div>
      {pins.map(pin=>{
        const box=labels.get(pin.id);
        return box ? <span key={pin.id} aria-hidden="true" className="geo-pin-label" data-testid="place-label"
          style={{left:box.x,top:box.y,maxWidth:box.w}}>{pin.label}</span>:null;
      })}
      {legBadge && <span aria-hidden="true" className="geo-leg-badge" data-testid="place-leg-badge"
        style={{ left: legBadge.cx, top: legBadge.cy }}>{legBadge.label}</span>}
    </div>
    {atlas && <small className="geo-atlas-credit">Natural Earth · {fr ? "Centre indicatif" : "Approximate centre"}</small>}
  </section>;
}
