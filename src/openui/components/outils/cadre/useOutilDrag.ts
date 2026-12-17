/* Positionnement libre GPU (translate) + z-index + fermeture individuelle pour les 20 outils. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { clamp } from "./outilKit";

export interface OutilDragPose { readonly x: number; readonly y: number; readonly z: number; }

const poses = new Map<string, OutilDragPose>();
let topZ = 10;

export function resetOutilDragPositions(): void { poses.clear(); topZ = 10; }
export function clearOutilDragPosition(toolId: string): void { poses.delete(toolId); }

/** Removes a single tool component from an OpenUI Surface program without touching sibling tools. */
export function removeOutilFromCode(code: string, componentName: string, titleHint?: string): string {
  const lines = code.split(/\r?\n/);
  const compRe = new RegExp(`^([A-Za-z_][\\w]*)\\s*=\\s*${componentName}\\s*\\(`);
  const matches: Array<{ index: number; id: string }> = [];
  lines.forEach((line, index) => { const m = compRe.exec(line.trim()); if (m?.[1]) matches.push({ index, id: m[1] }); });
  if (matches.length === 0) return code;
  const drop = new Set<number>();
  if (titleHint && matches.length > 1) {
    const needle = JSON.stringify(titleHint);
    const hit = [...matches].reverse().find(({ index }) => lines[index]!.includes(needle)) ?? matches[matches.length - 1]!;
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
    const refRe = new RegExp(`\\$${varName}(?![\\w])`);
    if (remaining.some((line) => !declRe.test(line.trim()) && refRe.test(line))) continue;
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      if (declRe.exec(remaining[i]!.trim())?.[1] === varName) remaining.splice(i, 1);
    }
  }
  let remainingIds = 0;
  const patched = remaining.map((line) => {
    const m = /^(\s*root\s*=\s*Surface\s*\(\s*\[)([^\]]*)(\]\s*\)\s*)$/.exec(line);
    if (!m) return line;
    const ids = m[2]!.split(",").map((s) => s.trim()).filter((id) => id && !droppedIds.has(id));
    remainingIds = ids.length;
    return `${m[1]}${ids.join(", ")}${m[3]}`;
  });
  return remainingIds === 0 ? "" : patched.join("\n").trim();
}

export function useOutilDrag(toolId: string, frameRef: RefObject<HTMLDivElement | null>) {
  const [pose, setPose] = useState<OutilDragPose>(() => poses.get(toolId) ?? { x: 0, y: 0, z: 1 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; rl: number; rt: number; rw: number; rh: number } | null>(null);
  const poseRef = useRef(pose);
  poseRef.current = pose;

  useEffect(() => {
    const saved = poses.get(toolId);
    if (saved) setPose(saved);
  }, [toolId]);

  const bringToFront = useCallback(() => {
    topZ += 1;
    const next: OutilDragPose = { x: poseRef.current.x, y: poseRef.current.y, z: topZ };
    poses.set(toolId, next);
    setPose(next);
  }, [toolId]);

  const onHeaderPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button, input, textarea, select, a, [role='slider'], [role='menuitem'], [role='switch'], [role='checkbox'], [contenteditable], [data-no-drag]")) return;
    e.preventDefault();
    topZ += 1;
    const cur = poseRef.current;
    const lifted: OutilDragPose = { x: cur.x, y: cur.y, z: topZ };
    poses.set(toolId, lifted);
    setPose(lifted);
    setDragging(true);
    const rect = frameRef.current?.getBoundingClientRect();
    dragRef.current = {
      id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: cur.x, oy: cur.y,
      rl: rect?.left ?? 0, rt: rect?.top ?? 0, rw: rect?.width ?? 0, rh: rect?.height ?? 0,
    };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
  }, [toolId, frameRef]);

  const onHeaderPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current, el = frameRef.current;
    if (!d || d.id !== e.pointerId) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const minVis = Math.min(120, d.rw * 0.6);
    const rawDx = e.clientX - d.sx, rawDy = e.clientY - d.sy;
    const clampedLeft = clamp(d.rl + rawDx, minVis - d.rw, vw - minVis);
    const clampedTop = clamp(d.rt + rawDy, 8, Math.max(8, vh - 76));
    const next: OutilDragPose = {
      x: Math.round(d.ox + (clampedLeft - d.rl)),
      y: Math.round(d.oy + (clampedTop - d.rt)),
      z: poseRef.current.z,
    };
    poseRef.current = next;
    poses.set(toolId, next);
    if (el) el.style.translate = next.x || next.y ? `${next.x}px ${next.y}px 0px` : "";
  }, [toolId, frameRef]);

  const finishDrag = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    const el = frameRef.current;
    if (!el || typeof window === "undefined") { setPose(poseRef.current); return; }
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const minVisible = Math.min(120, r.width * 0.6);
    const dx = clamp(r.left, minVisible - r.width, vw - minVisible) - r.left;
    const dy = clamp(r.top, 8, Math.max(8, vh - 76)) - r.top;
    const finalPose: OutilDragPose = dx || dy
      ? { x: Math.round(poseRef.current.x + dx), y: Math.round(poseRef.current.y + dy), z: poseRef.current.z }
      : poseRef.current;
    poses.set(toolId, finalPose);
    setPose(finalPose);
  }, [toolId, frameRef]);

  const onHeaderDoubleClick = useCallback((e: ReactPointerEvent<HTMLElement> | { target: EventTarget | null }) => {
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    const resetPose: OutilDragPose = { x: 0, y: 0, z: poseRef.current.z };
    poses.set(toolId, resetPose);
    setPose(resetPose);
  }, [toolId]);

  return { pose, dragging, bringToFront, onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp: finishDrag, onHeaderPointerCancel: finishDrag, onHeaderDoubleClick };
}
