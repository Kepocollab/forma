/** Desktop shortcuts: click selects, Ctrl/⌘ adds, drag moves freely, double-click or Enter opens. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { DESKTOP_FILE_MIME } from "./desktopTools";

export interface DesktopIconItem {
  id: string;
  label: string;
  icon: ReactNode;
  run: (from: DOMRect) => void;
  fileId?: string;
  singleClick?: boolean;
}

export interface IconClickState {
  lastTap: { id: string; time: number } | null;
  lastRunAt: number;
}

export function resolveDesktopIconClick(
  item: Pick<DesktopIconItem, "id" | "singleClick">,
  dragged: boolean,
  now: number,
  state: IconClickState,
  coarse = false,
): { readonly run: boolean; readonly select: boolean } {
  if (dragged) { state.lastTap = null; return { run: false, select: false }; }
  if (item.singleClick || coarse) {
    if (now - state.lastRunAt < 450) return { run: false, select: false };
    state.lastTap = null;
    state.lastRunAt = now;
    return { run: true, select: true };
  }
  const prev = state.lastTap;
  if (prev && prev.id === item.id && now - prev.time <= 380) {
    state.lastTap = null;
    state.lastRunAt = now;
    return { run: true, select: false };
  }
  state.lastTap = { id: item.id, time: now };
  return { run: false, select: true };
}

export interface DesktopIconsProps {
  items: readonly DesktopIconItem[];
  selected: ReadonlySet<string>;
  label: string;
  onSelect: (id: string, additive: boolean) => void;
  onDropFileToTrash?: (fileId: string) => void;
  onDropFileToAvatar?: (fileId: string) => void;
}

const TRASH_SELECTOR = '[data-testid="desktop-icon-trash"]';
const ORB_SELECTOR = '[data-testid="desktop-companion-orb"]';

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(pointer: coarse)").matches;
}

function clampIconOffset(
  originLeft: number, originTop: number, width: number, height: number, rawX: number, rawY: number,
): { x: number; y: number } {
  if (typeof window === "undefined") return { x: rawX, y: rawY };
  const bottomInset = typeof document !== "undefined" && document.documentElement.dataset.shell === "native" ? 0 : 48;
  const minLeft = 8, maxLeft = Math.max(minLeft, window.innerWidth - width - 8);
  const minTop = 8, maxTop = Math.max(minTop, window.innerHeight - bottomInset - height - 8);
  const clampedLeft = Math.max(minLeft, Math.min(maxLeft, originLeft + rawX));
  const clampedTop = Math.max(minTop, Math.min(maxTop, originTop + rawY));
  return { x: clampedLeft - originLeft, y: clampedTop - originTop };
}

function hitTest(selector: string, x: number, y: number): boolean {
  const rect = document.querySelector(selector)?.getBoundingClientRect();
  return Boolean(rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
}

function step(e: ReactKeyboardEvent<HTMLButtonElement>, delta: number) {
  const list = Array.from(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(".wd-icon") ?? []);
  const next = list[list.indexOf(e.currentTarget) + delta];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

export function DesktopIcons({ items, selected, label, onSelect, onDropFileToTrash, onDropFileToAvatar }: DesktopIconsProps) {
  const pointer = useRef(false);
  const lastTouchRef = useRef(false);
  const draggedRef = useRef(false);
  const clickStateRef = useRef<IconClickState>({ lastTap: null, lastRunAt: 0 });
  const listRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevIdsRef = useRef<string | null>(null);
  const flipAnimsRef = useRef<Animation[]>([]);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [offsets, setOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [trashDragOver, setTrashDragOver] = useState(false);
  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;
  const itemIdsKey = items.map((item) => item.id).join("|");

  useEffect(() => () => {
    dragCleanupRef.current?.();
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
  }, []);

  useLayoutEffect(() => {
    const host = listRef.current;
    if (!host) return;
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
    const listChanged = prevIdsRef.current !== null && prevIdsRef.current !== itemIdsKey;
    const prevRects = prevRectsRef.current;
    const nextRects = new Map<string, DOMRect>();
    const reduced = isReducedMotion();
    for (const el of host.querySelectorAll<HTMLElement>(".wd-icon[data-id]")) {
      const id = el.dataset.id;
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      nextRects.set(id, rect);
      if (!listChanged || reduced || typeof el.animate !== "function") continue;
      const pos = offsetsRef.current[id];
      const bx = pos ? pos.x : 0;
      const by = pos ? pos.y : 0;
      const prev = prevRects.get(id);
      if (!prev) {
        flipAnimsRef.current.push(el.animate(
          [
            { opacity: 0, transform: `translate3d(${bx.toFixed(1)}px, ${(by + 6).toFixed(1)}px, 0) scale(0.95)` },
            { opacity: 1, transform: `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0) scale(1)` },
          ],
          { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        ));
      } else {
        const dx = prev.left - rect.left;
        const dy = prev.top - rect.top;
        if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
          flipAnimsRef.current.push(el.animate(
            [
              { transform: `translate3d(${(bx + dx).toFixed(1)}px, ${(by + dy).toFixed(1)}px, 0)` },
              { transform: `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)` },
            ],
            { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          ));
        }
      }
    }
    prevRectsRef.current = nextRects;
    prevIdsRef.current = itemIdsKey;
  }, [itemIdsKey]);

  const startDrag = (item: DesktopIconItem, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    dragCleanupRef.current?.();
    pointer.current = true;
    lastTouchRef.current = e.pointerType === "touch";
    draggedRef.current = false;
    const id = item.id;
    const btn = e.currentTarget;
    const startX = e.clientX, startY = e.clientY;
    const saved = offsets[id];
    const base = saved ?? { x: 0, y: 0 };
    const initRect = btn.getBoundingClientRect();
    const originLeft = initRect.left - base.x, originTop = initRect.top - base.y;
    const iconW = initRect.width || 76, iconH = initRect.height || 82;
    const baseTransform = saved ? `translate3d(${base.x.toFixed(1)}px, ${base.y.toFixed(1)}px, 0)` : "";
    const trashRect = item.fileId ? document.querySelector(TRASH_SELECTOR)?.getBoundingClientRect() ?? null : null;
    let moved = false, lastOver = false, curX = base.x, curY = base.y, raf = 0;
    const applyTransform = () => {
      raf = 0;
      btn.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    };
    const cleanup = () => {
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
      btn.style.zIndex = "";
      btn.removeAttribute("data-dragging");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 8) return;
      if (!moved) {
        moved = true;
        draggedRef.current = true;
        btn.style.zIndex = "12";
        btn.setAttribute("data-dragging", "true");
      }
      const clamped = clampIconOffset(originLeft, originTop, iconW, iconH, base.x + dx, base.y + dy);
      curX = clamped.x; curY = clamped.y;
      if (trashRect) {
        const over = ev.clientX >= trashRect.left && ev.clientX <= trashRect.right && ev.clientY >= trashRect.top && ev.clientY <= trashRect.bottom;
        if (over !== lastOver) { lastOver = over; setTrashDragOver(over); }
      }
      if (!raf) raf = window.requestAnimationFrame(applyTransform);
    };
    const finish = (ev: PointerEvent | null) => {
      cleanup();
      if (lastOver) { lastOver = false; setTrashDragOver(false); }
      if (!moved) return;
      if (ev && item.fileId) {
        if (hitTest(TRASH_SELECTOR, ev.clientX, ev.clientY)) { btn.style.transform = baseTransform; onDropFileToTrash?.(item.fileId); return; }
        if (hitTest(ORB_SELECTOR, ev.clientX, ev.clientY)) { btn.style.transform = baseTransform; onDropFileToAvatar?.(item.fileId); return; }
      }
      btn.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
      setOffsets((prev) => ({ ...prev, [id]: { x: curX, y: curY } }));
    };
    const onUp = (ev: PointerEvent) => finish(ev);
    const onCancel = () => finish(null);
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
  };

  const onTrashDragOver = (e: ReactDragEvent<HTMLButtonElement>) => {
    if (!Array.from(e.dataTransfer.types ?? []).includes(DESKTOP_FILE_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!trashDragOver) setTrashDragOver(true);
  };
  const onTrashDragLeave = () => { if (trashDragOver) setTrashDragOver(false); };
  const onTrashDrop = (e: ReactDragEvent<HTMLButtonElement>) => {
    setTrashDragOver(false);
    const fileId = e.dataTransfer.getData(DESKTOP_FILE_MIME);
    if (!fileId) return;
    e.preventDefault();
    onDropFileToTrash?.(fileId);
  };

  return (
    <div ref={listRef} className="wd-icons" role="listbox" aria-label={label} aria-multiselectable="true">
      {items.map((item) => {
        const on = selected.has(item.id);
        const pos = offsets[item.id];
        const style: CSSProperties | undefined = pos
          ? { transform: `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)` }
          : undefined;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={on}
            className="wd-icon"
            data-id={item.id}
            data-testid={`desktop-icon-${item.id}`}
            data-selected={on ? "true" : "false"}
            data-drag-over={item.id === "trash" && trashDragOver ? "true" : undefined}
            data-single-click={item.singleClick ? "true" : undefined}
            style={style}
            onPointerDown={(e) => startDrag(item, e)}
            onDragOver={item.id === "trash" ? onTrashDragOver : undefined}
            onDragLeave={item.id === "trash" ? onTrashDragLeave : undefined}
            onDrop={item.id === "trash" ? onTrashDrop : undefined}
            onPointerCancel={() => { pointer.current = false; }}
            onClick={(e) => {
              pointer.current = false;
              const coarse = lastTouchRef.current || isCoarsePointer();
              lastTouchRef.current = false;
              const decision = resolveDesktopIconClick(item, draggedRef.current, Date.now(), clickStateRef.current, coarse);
              draggedRef.current = false;
              if (decision.select) onSelect(item.id, e.ctrlKey || e.metaKey);
              if (decision.run) item.run(e.currentTarget.getBoundingClientRect());
            }}
            onDoubleClick={(e) => {
              if (item.singleClick) return;
              const now = Date.now();
              if (now - clickStateRef.current.lastRunAt < 450) return;
              clickStateRef.current.lastRunAt = now;
              item.run(e.currentTarget.getBoundingClientRect());
            }}
            onFocus={() => { if (!pointer.current && !on) onSelect(item.id, false); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                item.run(e.currentTarget.getBoundingClientRect());
              } else if (e.key === "ArrowDown" || e.key === "ArrowRight") step(e, 1);
              else if (e.key === "ArrowUp" || e.key === "ArrowLeft") step(e, -1);
            }}
          >
            <span className="wd-icon-art">{item.icon}</span>
            <span className="wd-icon-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
