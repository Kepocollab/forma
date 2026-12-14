import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import {
  cameraErrorPx,
  clampZoom,
  createEmptyMapDomRefs,
  paintMapCamera,
  prefersReducedMotion,
  stepCamera,
  type CameraFrame,
  type MapDomRefs,
  type Position,
  type Size,
} from "./mapCamera";

interface MapCameraLoopArgs {
  viewRef: RefObject<HTMLDivElement | null>;
  size: Size;
  setSize: (fn: (old: Size) => Size) => void;
  camera: CameraFrame;
  animate: boolean;
  isDragging: () => boolean;
  zoom: number;
  zoomAt: (nextZoom: number, focal: Position) => void;
  paintData: {
    size: Size;
    points: readonly Position[];
    pins: readonly { id: string; label: string }[];
    selected: string;
    longitudes: readonly { at: number }[];
    latitudes: readonly { at: number }[];
    activeLeg: { fromIdx: number; toIdx: number; label: string } | null;
  };
}

/** 120Hz rAF camera damping + ResizeObserver + non-passive wheel zoom toward pointer. */
export function useMapCamera({
  viewRef, size, setSize, camera, animate, isDragging, zoom, zoomAt, paintData,
}: MapCameraLoopArgs) {
  const domRefs = useRef<MapDomRefs>(createEmptyMapDomRefs());
  const animRef = useRef<{ current: CameraFrame; target: CameraFrame; rafId: number | null; lastTs: number; size: Size } | null>(null);
  const paintDataRef = useRef(paintData);
  paintDataRef.current = paintData;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  useLayoutEffect(() => {
    const node = viewRef.current;
    if (!node) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = node;
      if (width > 0 && height > 0) setSize((old) => (old.height === height && old.width === width ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [viewRef, setSize]);

  useEffect(() => {
    const node = viewRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const raw = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * sizeRef.current.height : event.deltaY;
      const dy = event.ctrlKey ? raw * 2.4 : raw;
      if (!Number.isFinite(dy) || dy === 0) return;
      const nextZoom = clampZoom(zoomRef.current * Math.exp(-dy * 0.0024));
      const snapped = nextZoom < 1.03 && dy > 0 ? 1 : nextZoom;
      if (zoomRef.current <= 1.001 && snapped <= 1.001) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      zoomAtRef.current(snapped, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [viewRef]);

  useLayoutEffect(() => {
    const prev = animRef.current;
    const target: CameraFrame = { cx: camera.cx, cy: camera.cy, zoom: camera.zoom };
    if (!prev || prev.size.width !== size.width || prev.size.height !== size.height) {
      if (prev?.rafId != null) cancelAnimationFrame(prev.rafId);
      const snap = { current: { ...target }, target, rafId: null, lastTs: 0, size };
      animRef.current = snap;
      paintMapCamera(domRefs.current, snap.current, paintDataRef.current);
      return;
    }
    if (!animate || isDragging() || prefersReducedMotion() || cameraErrorPx(prev.current, target, size) < 0.05) {
      if (prev.rafId !== null) cancelAnimationFrame(prev.rafId);
      prev.current = { ...target };
      prev.target = target;
      prev.rafId = null;
      prev.lastTs = 0;
      paintMapCamera(domRefs.current, prev.current, paintDataRef.current);
      return;
    }
    prev.target = target;
    paintMapCamera(domRefs.current, prev.current, paintDataRef.current);
    if (prev.rafId !== null) return;
    prev.lastTs = 0;
    const tick = (ts: number) => {
      const st = animRef.current;
      if (!st) return;
      const dt = st.lastTs === 0 ? 16.7 : ts - st.lastTs;
      st.lastTs = ts;
      const settled = stepCamera(st.current, st.target, dt, st.size);
      paintMapCamera(domRefs.current, st.current, paintDataRef.current);
      if (settled) { st.rafId = null; return; }
      st.rafId = requestAnimationFrame(tick);
    };
    prev.rafId = requestAnimationFrame(tick);
  }, [camera.cx, camera.cy, camera.zoom, animate, size, isDragging, paintData.points, paintData.pins, paintData.selected, paintData.activeLeg]);

  useLayoutEffect(() => {
    const st = animRef.current;
    if (st && st.rafId !== null) paintMapCamera(domRefs.current, st.current, paintDataRef.current);
  });

  useEffect(() => () => {
    if (animRef.current?.rafId != null) cancelAnimationFrame(animRef.current.rafId);
  }, []);

  return domRefs;
}
