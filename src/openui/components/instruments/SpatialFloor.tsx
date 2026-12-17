import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { movePiece, pieceHalfExtents, type Item, type Pieces } from "./spatialModel";
import { measureClearances, snapPieceToGuides, type ClearanceTick, type GuideLine } from "./spatialGuides";
import { doorGeometry } from "./spatialPlacement";
import { SpatialTray } from "./SpatialTray";
import "./spatialGuides.css";

type Props = {
  width: number; height: number; items: Item[]; current: string; members: string[]; fr: boolean;
  pieces: Pieces; base: Pieces; clashes: [string, string][]; door?: Pick<Item, "kind">; locked: boolean; link: boolean;
  select: (id: string) => void; save: (next: Pieces, key: string) => void;
  onPreview: (next: { pieces: Pieces; id: string } | undefined) => void; children: ReactNode;
};
type Drag = {
  pointer: number; id: string; x: number; y: number; ox: number; oy: number;
  rack: boolean; moved: boolean; target: HTMLButtonElement;
};
type GuideOverlay = { width: number; height: number; guides: GuideLine[]; clearances: ClearanceTick[]; measured: boolean };
type PoseSnap = { relCx: number; relCy: number; x: number; y: number; rot: number; pos: string };
type MotionTrail = { id: string; x1: number; y1: number; x2: number; y2: number; w: number; h: number; jump: boolean };

const clamp = (n: number, min: number, max: number) => (min > max ? (min + max) / 2 : Math.max(min, Math.min(max, n)));
const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const MORPH = "cubic-bezier(0.45, 0, 0.15, 1)";
const reducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function SpatialGuidesSvg({ overlay, roomWidth, roomHeight }: { overlay: GuideOverlay; roomWidth: number; roomHeight: number }) {
  const sx = overlay.width / roomWidth, sy = overlay.height / roomHeight;
  return (
    <svg className="fm-guides" data-testid="spatial-guides" viewBox={`0 0 ${overlay.width} ${overlay.height}`} aria-hidden="true">
      {overlay.guides.map((g, i) => g.axis === "x"
        ? <line key={`g-${i}`} className="fm-guide-line" data-kind={g.kind} x1={g.pos * sx} y1={g.from * sy} x2={g.pos * sx} y2={g.to * sy} />
        : <line key={`g-${i}`} className="fm-guide-line" data-kind={g.kind} x1={g.from * sx} y1={g.pos * sy} x2={g.to * sx} y2={g.pos * sy} />)}
      {overlay.clearances.map((t) => {
        const x1 = t.x1 * sx, y1 = t.y1 * sy, x2 = t.x2 * sx, y2 = t.y2 * sy, horiz = t.side === "left" || t.side === "right";
        const pillW = Math.max(40, t.label.length * 7.2 + 14), pillH = 20;
        const u = overlay.measured ? 0.5 : (t.side === "left" || t.side === "top" ? 0.35 : 0.65);
        const cx = clamp(x1 + (x2 - x1) * u, pillW / 2 + 4, overlay.width - pillW / 2 - 4);
        const cy = clamp(y1 + (y2 - y1) * u, pillH / 2 + 4, overlay.height - pillH / 2 - 4);
        return (
          <g key={t.side}>
            <line className="fm-guide-clear" x1={x1} y1={y1} x2={x2} y2={y2} />
            <line className="fm-guide-clear" x1={horiz ? x1 : x1 - 3} y1={horiz ? y1 - 3 : y1} x2={horiz ? x1 : x1 + 3} y2={horiz ? y1 + 3 : y1} />
            <line className="fm-guide-clear" x1={horiz ? x2 : x2 - 3} y1={horiz ? y2 - 3 : y2} x2={horiz ? x2 : x2 + 3} y2={horiz ? y2 + 3 : y2} />
            {Math.hypot(x2 - x1, y2 - y1) >= (overlay.measured ? 26 : 64) && (
              <g className="fm-guide-pill" transform={`translate(${cx}, ${cy})`}>
                <rect x={-pillW / 2} y={-pillH / 2} width={pillW} height={pillH} rx={6} />
                <text textAnchor="middle" dominantBaseline="central">{t.label}</text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function entrance(door: Props["door"], fr: boolean) {
  const pos = door?.kind.split("-")[1] ?? "";
  const labels: Record<string, string> = fr
    ? { east: "Est", west: "Ouest", north: "Nord", south: "Sud" }
    : { east: "East", west: "West", north: "North", south: "South" };
  return labels[pos] ? <span className="fm-entry" data-side={pos}>{fr ? "Entrée · " : "Entry · "}{labels[pos]}</span> : null;
}

export function SpatialFloor({ width, height, items, current, members, fr, pieces, base, clashes, door, locked, link, select, onPreview, save, children }: Props) {
  const floorRef = useRef<HTMLDivElement>(null), plane = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null);
  const skipClick = useRef(false);
  const prevPoses = useRef(new Map<string, PoseSnap>());
  const anims = useRef(new Map<string, Animation>());
  const localGesture = useRef<{ kind: "drag" | "key"; at: number; ids: string[] }>({ kind: "drag", at: 0, ids: [] });
  const keyGuideTimer = useRef(0), trailTimer = useRef(0);
  const [guideOverlay, setGuideOverlay] = useState<GuideOverlay | null>(null);
  const [trails, setTrails] = useState<MotionTrail[]>([]);
  const marker = useId(), grid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const selected = pieces[current]!, step = Math.min(0.1, Math.min(width, height) / 10);
  const format = (n: number) => n.toLocaleString(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 });
  const span = Math.min(960, (590 * width) / height), unit = Math.max(1, Math.ceil(Math.max(width, height) / 20));
  const doorSide = door?.kind.slice(5) ?? "", doorArc = doorSide ? doorGeometry(doorSide, width, height) : null;

  useEffect(() => () => {
    window.clearTimeout(keyGuideTimer.current); window.clearTimeout(trailTimer.current);
    anims.current.forEach((a) => a.cancel()); anims.current.clear();
  }, []);

  useLayoutEffect(() => {
    const floor = floorRef.current, pEl = plane.current;
    if (!floor || !pEl) return;
    const pr = pEl.getBoundingClientRect();
    if (!pr.width || !pr.height) return;
    const reduce = reducedMotion(), dragging = drag.current !== null;
    const recent = performance.now() - localGesture.current.at < 140 ? localGesture.current : null;
    const nextMap = new Map<string, PoseSnap>();
    const moves: Array<{ id: string; el: HTMLButtonElement; dx: number; dy: number; rot: number; dRot: number; prev: PoseSnap; cur: PoseSnap }> = [];
    for (const el of floor.querySelectorAll<HTMLButtonElement>('[data-testid^="spatial-item-"]')) {
      const id = el.dataset.testid?.slice("spatial-item-".length);
      if (!id) continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const cur: PoseSnap = {
        relCx: r.left + r.width / 2 - pr.left,
        relCy: r.top + r.height / 2 - pr.top,
        x: Number(el.dataset.x ?? "0") || 0,
        y: Number(el.dataset.y ?? "0") || 0,
        rot: Number(el.dataset.rot ?? "0") || 0,
        pos: el.dataset.position ?? "",
      };
      nextMap.set(id, cur);
      if (reduce || dragging || recent?.ids.includes(id)) continue;
      const prev = prevPoses.current.get(id);
      if (!prev) continue;
      const dx = prev.relCx - cur.relCx, dy = prev.relCy - cur.relCy, dRot = ((prev.rot - cur.rot + 540) % 360) - 180;
      const coordMoved = Math.abs(prev.x - cur.x) > 1e-4 || Math.abs(prev.y - cur.y) > 1e-4 || Math.abs(dRot) >= 1;
      if (coordMoved && (Math.hypot(dx, dy) >= 2 || Math.abs(dRot) >= 1)) moves.push({ id, el, dx, dy, rot: cur.rot, dRot, prev, cur });
    }
    prevPoses.current = nextMap;
    if (reduce || dragging || moves.length === 0) return;
    const nextTrails: MotionTrail[] = [];
    for (const { id, el, dx, dy, rot, dRot, prev, cur } of moves) {
      if (typeof el.animate !== "function") continue;
      anims.current.get(id)?.cancel();
      try {
        const frames: Keyframe[] = cur.pos === "reserve"
          ? [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }]
          : [{ translate: `calc(-50% + ${dx}px) calc(-50% + ${dy}px) 0`, rotate: `${rot + dRot}deg` }, { translate: "-50% -50% 0", rotate: `${rot}deg` }];
        const anim = el.animate(frames, { duration: 480, easing: MORPH });
        anims.current.set(id, anim);
        anim.onfinish = () => { if (anims.current.get(id) === anim) anims.current.delete(id); };
      } catch { /* Ignore unsupported keyframes in JSDOM. */ }
      if (cur.pos !== "reserve" && (Math.hypot(dx, dy) >= 12 || Math.abs(dRot) >= 1)) {
        nextTrails.push({ id, x1: prev.relCx, y1: prev.relCy, x2: cur.relCx, y2: cur.relCy, w: pr.width, h: pr.height, jump: prev.pos !== "reserve" && Math.hypot(dx, dy) >= 12 });
      }
    }
    if (nextTrails.length > 0) {
      setTrails(nextTrails);
      window.clearTimeout(trailTimer.current);
      trailTimer.current = window.setTimeout(() => setTrails([]), 540);
    }
  }, [pieces, base, items, width, height]);

  function begin(e: PointerEvent<HTMLButtonElement>, id: string, rack: boolean) {
    if (e.button !== 0 || !e.isPrimary || drag.current || locked || link || !plane.current) return;
    anims.current.get(id)?.cancel();
    anims.current.delete(id);
    skipClick.current = false;
    const rect = plane.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    e.currentTarget.focus({ preventScroll: true });
    const box = e.currentTarget.getBoundingClientRect();
    drag.current = {
      id, rack, pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false, target: e.currentTarget,
      ox: ((e.clientX - box.left - box.width / 2) * width) / rect.width,
      oy: ((e.clientY - box.top - box.height / 2) * height) / rect.height,
    };
  }

  function stop(pointer?: number, releaseCapture = false) {
    const d = drag.current;
    if (!d || (pointer !== undefined && d.pointer !== pointer)) return;
    drag.current = null;
    if (releaseCapture) {
      try { if (d.target.hasPointerCapture(d.pointer)) d.target.releasePointerCapture(d.pointer); } catch { /* noop */ }
    }
    d.target.style.removeProperty("--rack-travel");
    skipClick.current = d.moved; setGuideOverlay(null); onPreview(undefined);
  }

  function showOverlay(next: Pieces, id: string, guides: GuideLine[], rect: DOMRect) {
    const mp = next[id], { hw, hh } = mp ? pieceHalfExtents(mp) : { hw: 0, hh: 0 };
    const filtered = guides.filter((g) => g.axis === "x"
      ? [0, -hw, hw].some((off) => Math.abs((mp?.x ?? 0) + off - g.pos) <= 1e-3)
      : [0, -hh, hh].some((off) => Math.abs((mp?.y ?? 0) + off - g.pos) <= 1e-3));
    setGuideOverlay({
      width: rect.width, height: rect.height, guides: filtered,
      clearances: measureClearances(next, id, width, height, fr),
      measured: Boolean(mp && mp.w !== null && mp.h !== null),
    });
  }

  function move(e: PointerEvent<HTMLButtonElement>, finish = false) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer || e.currentTarget !== d.target) return;
    if (locked || link || !plane.current || !base[d.id]) return stop();
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) { if (finish) stop(); return; }
    d.moved = true;
    const r = plane.current.getBoundingClientRect();
    if (!r.width || !r.height) return stop();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (d.rack) {
      d.target.style.setProperty("--rack-travel", "translate3d(" + dx + "px," + dy + "px,0)");
      if (x < 0 || x > 1 || y < 0 || y > 1) { if (finish) return stop(); setGuideOverlay(null); onPreview(undefined); return; }
    }
    const snapped = snapPieceToGuides(base, d.id, x * width - d.ox, y * height - d.oy, width, height, { disabled: e.altKey });
    const next = movePiece(base, d.id, snapped.x, snapped.y, width, height);
    if (finish) { localGesture.current = { kind: "drag", at: performance.now(), ids: members }; stop(); save(next, d.id); }
    else { showOverlay(next, d.id, snapped.guides, r); onPreview({ pieces: next, id: d.id }); }
  }

  function actions(id: string, rack: boolean): ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      disabled: locked, "aria-describedby": marker,
      onClick: (e) => { e.stopPropagation(); if (!locked && (!skipClick.current || e.detail === 0 || link)) select(id); skipClick.current = false; },
      onPointerDown: (e) => begin(e, id, rack), onPointerMove: (e) => move(e), onPointerUp: (e) => move(e, true),
      onLostPointerCapture: (e) => move(e, true), onPointerCancel: (e) => stop(e.pointerId),
      onBlur: (e) => { if (drag.current?.target === e.currentTarget) stop(); },
      onKeyDown: (e) => {
        if (e.key === "Escape" && drag.current) { e.preventDefault(); e.stopPropagation(); stop(drag.current.pointer, true); return; }
        if (locked || link || drag.current) return;
        const p = base[id]!;
        if (e.key === "Enter" && !rack) { e.preventDefault(); save(movePiece(base, id, p.x, p.y, width, height), id); return; }
        const delta = arrows[e.key];
        if (!delta) return;
        e.preventDefault(); e.stopPropagation();
        const unitStep = e.shiftKey ? step * 5 : step;
        const next = movePiece(base, id, p.x + unitStep * delta[0], p.y + unitStep * delta[1], width, height);
        localGesture.current = { kind: "key", at: performance.now(), ids: members };
        save(next, id);
        if (plane.current && next[id]) {
          const r = plane.current.getBoundingClientRect();
          if (r.width && r.height) {
            showOverlay(next, id, snapPieceToGuides(next, id, next[id]!.x, next[id]!.y, width, height, { threshold: 0.015 }).guides, r);
            window.clearTimeout(keyGuideTimer.current);
            keyGuideTimer.current = window.setTimeout(() => setGuideOverlay(null), 680);
          }
        }
      },
    };
  }

  return (
    <div className="fm-floor-mat">
      <div ref={floorRef} className="fm-floor" data-testid="spatial-floor" style={{ "--room-span": "min(100%, " + span + "px)" } as CSSProperties}>
        <div className="fm-stage" style={{ aspectRatio: width + "/" + height }}>
          <div className="fm-plane" data-testid="spatial-plane" ref={plane} data-door={doorSide || undefined}
            onClick={(e) => {
              if (e.target !== e.currentTarget || locked || link || drag.current) return;
              const r = e.currentTarget.getBoundingClientRect();
              if (r.width && r.height) save(movePiece(base, current, ((e.clientX - r.left) * width) / r.width, ((e.clientY - r.top) * height) / r.height, width, height), current);
            }}>
            <svg className="fm-plan-drawing" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <pattern id={`${grid}-sub`} width={unit / 2} height={unit / 2} patternUnits="userSpaceOnUse"><path className="fm-grid-sub" d={`M ${unit / 2} 0 H 0 V ${unit / 2}`} vectorEffect="non-scaling-stroke" /></pattern>
                <pattern id={grid} width={unit} height={unit} patternUnits="userSpaceOnUse"><rect width={unit} height={unit} fill={`url(#${grid}-sub)`} /><path className="fm-grid-major" d={`M ${unit} 0 H 0 V ${unit}`} vectorEffect="non-scaling-stroke" /></pattern>
              </defs>
              <rect width={width} height={height} fill={`url(#${grid})`} />
              <path className="fm-crosshair" d={`M0 ${selected.y}H${width} M${selected.x} 0V${height}`} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
              {doorArc && <g className="fm-door-group"><path className="fm-door-swing" d={doorArc.arc} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /><path className="fm-door-leaf" d={doorArc.leaf} vectorEffect="non-scaling-stroke" /><path className="fm-door-jamb" d={doorArc.jamb} vectorEffect="non-scaling-stroke" /></g>}
            </svg>
            {trails.length > 0 && (
              <svg className="fm-guides" viewBox={`0 0 ${trails[0]!.w} ${trails[0]!.h}`} aria-hidden="true">
                {trails.map((t) => <g key={t.id}>{t.jump && <line className="fm-motion-trail" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} pathLength={1} />}<circle className="fm-arrival-halo" cx={t.x2} cy={t.y2} r={16} /></g>)}
              </svg>
            )}
            {guideOverlay && (pieces !== base || trails.length === 0) && <SpatialGuidesSvg overlay={guideOverlay} roomWidth={width} roomHeight={height} />}
          </div>
          <span className="fm-floor-width">{format(width)} m</span>
          <span className="fm-floor-height">{format(height)} m</span>
          {entrance(door, fr)}
        </div>
        <span id={marker} className="sr-only">{fr ? "Flèches : déplacer. Entrée : sélectionner, puis placer." : "Arrow keys: move. Enter: select, then place."}</span>
        {children}
        <SpatialTray {...{ items, pieces, base, members, clashes, current, fr, width, height, actions }} />
      </div>
    </div>
  );
}
