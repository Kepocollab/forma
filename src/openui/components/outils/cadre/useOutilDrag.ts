/* Positionnement libre GPU (translate) + z-index + fermeture individuelle pour les outils. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { clamp } from "./outilKit";

export interface OutilDragPose { readonly x: number; readonly y: number; readonly z: number; }

const NO_DRAG_SELECTOR = "button, input, textarea, select, a, [role='slider'], [role='menuitem'], [role='switch'], [role='checkbox'], [contenteditable], [data-no-drag]";
const MAX_TOP_Z = 1_000_000;
const poses = new Map<string, OutilDragPose>();
let topZ = 10;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function nextTopZ(): number {
  if (topZ >= MAX_TOP_Z) {
    const ordered = Array.from(poses.entries()).sort((a, b) => a[1].z - b[1].z);
    topZ = 10;
    for (const [id, p] of ordered) { topZ += 1; poses.set(id, { ...p, z: topZ }); }
  }
  topZ += 1;
  return topZ;
}

function clampDelta(rect: DOMRect, vw: number, vh: number): { dx: number; dy: number } {
  const minVisible = Math.min(120, rect.width * 0.6);
  return {
    dx: clamp(rect.left, minVisible - rect.width, vw - minVisible) - rect.left,
    dy: clamp(rect.top, 8, Math.max(8, vh - 76)) - rect.top,
  };
}

export function resetOutilDragPositions(): void { poses.clear(); topZ = 10; }
export function clearOutilDragPosition(toolId: string): void { poses.delete(toolId); }

/** Removes a single tool component from an OpenUI Surface program without touching sibling tools. */
export function removeOutilFromCode(code: string, componentName: string, titleHint?: string): string {
  const lines = code.split(/\r?\n/);
  const compRe = new RegExp(`^([A-Za-z_][\\w]*)\\s*=\\s*${escapeRegExp(componentName)}\\s*\\(`);
  const matches: Array<{ index: number; id: string }> = [];
  lines.forEach((line, index) => { const m = compRe.exec(line.trim()); if (m?.[1]) matches.push({ index, id: m[1] }); });
  if (matches.length === 0) return code;
  const drop = new Set<number>();
  if (titleHint && matches.length > 1) {
    const jsonNeedle = JSON.stringify(titleHint);
    const hit = [...matches].reverse().find(({ index }) => lines[index]!.includes(jsonNeedle) || lines[index]!.includes(`"${titleHint}"`)) ?? matches[matches.length - 1]!;
    drop.add(hit.index);
  } else matches.forEach(({ index }) => drop.add(index));
  const droppedIds = new Set<string>(), droppedVars = new Set<string>();
  for (const { index, id } of matches) {
    if (!drop.has(index)) continue;
    droppedIds.add(id);
    for (const vm of lines[index]!.matchAll(/\$([A-Za-z_][\w]*)/g)) if (vm[1]) droppedVars.add(vm[1]);
  }
  const declRe = /^\$([A-Za-z_][\w]*)\s*=/;
  const remaining = lines.filter((_, index) => !drop.has(index));
  for (const varName of droppedVars) {
    const refRe = new RegExp(`\\$${escapeRegExp(varName)}(?![\\w])`);
    if (remaining.some((line) => !declRe.test(line.trim()) && refRe.test(line))) continue;
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      if (declRe.exec(remaining[i]!.trim())?.[1] === varName) remaining.splice(i, 1);
    }
  }
  const joined = remaining.join("\n");
  const rootRe = /(^|\n)([ \t]*root\s*=\s*Surface\s*\(\s*\[)([\s\S]*?)(\]\s*\)[ \t]*)(?=$|\n)/;
  const rm = rootRe.exec(joined);
  if (!rm) return code;
  const ids = rm[3]!.split(",").map((s) => s.trim()).filter((id) => id && !droppedIds.has(id));
  if (ids.length === 0) return "";
  const rebuilt = `${joined.slice(0, rm.index)}${rm[1]}${rm[2]}${ids.join(", ")}${rm[4]}${joined.slice(rm.index + rm[0].length)}`;
  return rebuilt.trim();
}

export function useOutilDrag(toolId: string, frameRef: RefObject<HTMLDivElement | null>) {
  const [pose, setPose] = useState<OutilDragPose>(() => poses.get(toolId) ?? { x: 0, y: 0, z: 1 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; rl: number; rt: number; rw: number; rh: number; captured: boolean } | null>(null);
  const poseRef = useRef(pose);
  poseRef.current = pose;

  useEffect(() => {
    const saved = poses.get(toolId);
    if (saved) setPose(saved);
  }, [toolId]);

  const bringToFront = useCallback(() => {
    const cur = poseRef.current;
    if (cur.z >= topZ && topZ > 10) return;
    const next: OutilDragPose = { x: cur.x, y: cur.y, z: nextTopZ() };
    poseRef.current = next;
    poses.set(toolId, next);
    setPose(next);
  }, [toolId]);

  const applyClampedMove = useCallback((clientX: number, clientY: number) => {
    const d = dragRef.current, el = frameRef.current;
    if (!d || typeof window === "undefined") return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const minVis = Math.min(120, d.rw * 0.6);
    const clampedLeft = clamp(d.rl + (clientX - d.sx), minVis - d.rw, vw - minVis);
    const clampedTop = clamp(d.rt + (clientY - d.sy), 8, Math.max(8, vh - 76));
    const next: OutilDragPose = { x: Math.round(d.ox + (clampedLeft - d.rl)), y: Math.round(d.oy + (clampedTop - d.rt)), z: poseRef.current.z };
    poseRef.current = next;
    poses.set(toolId, next);
    if (el) el.style.translate = next.x || next.y ? `${next.x}px ${next.y}px 0px` : "";
  }, [toolId, frameRef]);

  const stopActiveDrag = useCallback((pointerId?: number, targetEl?: HTMLElement | null) => {
    const d = dragRef.current;
    if (!d || (pointerId !== undefined && d.id !== pointerId)) return;
    dragRef.current = null;
    setDragging(false);
    const releaseTarget = targetEl ?? frameRef.current;
    if (d.captured && releaseTarget) {
      try { releaseTarget.releasePointerCapture(d.id); } catch { /* noop */ }
    }
    const el = frameRef.current;
    if (!el || typeof window === "undefined") { setPose(poseRef.current); return; }
    const { dx, dy } = clampDelta(el.getBoundingClientRect(), window.innerWidth, window.innerHeight);
    const finalPose: OutilDragPose = dx || dy
      ? { x: Math.round(poseRef.current.x + dx), y: Math.round(poseRef.current.y + dy), z: poseRef.current.z }
      : poseRef.current;
    poseRef.current = finalPose;
    poses.set(toolId, finalPose);
    setPose(finalPose);
  }, [toolId, frameRef]);

  useEffect(() => {
    if (!dragging || typeof window === "undefined") return;
    const onWinMove = (e: PointerEvent) => { if (dragRef.current?.id === e.pointerId) applyClampedMove(e.clientX, e.clientY); };
    const onWinEnd = (e: PointerEvent) => stopActiveDrag(e.pointerId);
    const onBlur = () => stopActiveDrag();
    window.addEventListener("pointermove", onWinMove);
    window.addEventListener("pointerup", onWinEnd);
    window.addEventListener("pointercancel", onWinEnd);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onWinMove);
      window.removeEventListener("pointerup", onWinEnd);
      window.removeEventListener("pointercancel", onWinEnd);
      window.removeEventListener("blur", onBlur);
    };
  }, [dragging, applyClampedMove, stopActiveDrag]);

  useEffect(() => () => { dragRef.current = null; }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let raf = 0;
    const clampOnResize = () => {
      raf = 0;
      const el = frameRef.current;
      if (!el || dragRef.current) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const { dx, dy } = clampDelta(rect, window.innerWidth, window.innerHeight);
      if (!dx && !dy) return;
      const next: OutilDragPose = { x: Math.round(poseRef.current.x + dx), y: Math.round(poseRef.current.y + dy), z: poseRef.current.z };
      poseRef.current = next;
      poses.set(toolId, next);
      el.style.translate = next.x || next.y ? `${next.x}px ${next.y}px 0px` : "";
      setPose(next);
    };
    const onResize = () => { if (!raf) raf = window.requestAnimationFrame(clampOnResize); };
    window.addEventListener("resize", onResize);
    return () => { if (raf) window.cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
  }, [toolId, frameRef]);

  const onHeaderPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button === 0 || e.button === 2) bringToFront();
    if (e.button !== 0) return;
    if ((e.target as Element | null)?.closest(NO_DRAG_SELECTOR)) return;
    e.preventDefault();
    const cur = poseRef.current;
    setDragging(true);
    const rect = frameRef.current?.getBoundingClientRect();
    let captured = false;
    try { e.currentTarget.setPointerCapture(e.pointerId); captured = true; } catch { /* window listeners cover fallback */ }
    dragRef.current = {
      id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: cur.x, oy: cur.y,
      rl: rect?.left ?? 0, rt: rect?.top ?? 0, rw: rect?.width ?? 0, rh: rect?.height ?? 0, captured,
    };
  }, [bringToFront, frameRef]);

  const onHeaderPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.id === e.pointerId) applyClampedMove(e.clientX, e.clientY);
  }, [applyClampedMove]);

  const onHeaderPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => stopActiveDrag(e.pointerId, e.currentTarget), [stopActiveDrag]);
  const onHeaderPointerCancel = onHeaderPointerUp;
  const onHeaderLostPointerCapture = useCallback((e: ReactPointerEvent<HTMLElement>) => stopActiveDrag(e.pointerId), [stopActiveDrag]);

  const onHeaderDoubleClick = useCallback((e: ReactPointerEvent<HTMLElement> | { target: EventTarget | null }) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest(NO_DRAG_SELECTOR)) return;
    const resetPose: OutilDragPose = { x: 0, y: 0, z: poseRef.current.z };
    poseRef.current = resetPose;
    poses.set(toolId, resetPose);
    setPose(resetPose);
  }, [toolId]);

  return {
    pose, dragging, bringToFront,
    onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp, onHeaderPointerCancel, onHeaderLostPointerCapture, onHeaderDoubleClick,
  };
}
