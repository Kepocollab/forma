/** Desktop shortcuts: click selects, Ctrl/⌘ adds, drag moves freely, double-click or Enter opens. */
import { useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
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
): { readonly run: boolean; readonly select: boolean } {
  if (dragged) { state.lastTap = null; return { run: false, select: false }; }
  if (item.singleClick) {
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
  const draggedRef = useRef(false);
  const clickStateRef = useRef<IconClickState>({ lastTap: null, lastRunAt: 0 });
  const [offsets, setOffsets] = useState<Record<string, { x: number; y: number }>>({});

  const startDrag = (item: DesktopIconItem, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    pointer.current = true;
    draggedRef.current = false;
    const id = item.id;
    const btn = e.currentTarget;
    const startX = e.clientX, startY = e.clientY;
    const saved = offsets[id];
    const base = saved ?? { x: 0, y: 0 };
    const baseTransform = saved ? `translate3d(${base.x.toFixed(1)}px, ${base.y.toFixed(1)}px, 0)` : "";
    let moved = false;
    let curX = base.x, curY = base.y;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 8) return;
      if (!moved) { moved = true; draggedRef.current = true; btn.style.zIndex = "12"; }
      curX = base.x + dx; curY = base.y + dy;
      btn.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    };
    const finish = (ev: PointerEvent | null) => {
      btn.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (!moved) return;
      if (ev && item.fileId) {
        if (hitTest(TRASH_SELECTOR, ev.clientX, ev.clientY)) { btn.style.transform = baseTransform; onDropFileToTrash?.(item.fileId); return; }
        if (hitTest(ORB_SELECTOR, ev.clientX, ev.clientY)) { btn.style.transform = baseTransform; onDropFileToAvatar?.(item.fileId); return; }
      }
      setOffsets((prev) => ({ ...prev, [id]: { x: curX, y: curY } }));
    };
    const onUp = (ev: PointerEvent) => finish(ev);
    const onCancel = () => finish(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const onTrashDragOver = (e: ReactDragEvent<HTMLButtonElement>) => {
    if (!Array.from(e.dataTransfer.types ?? []).includes(DESKTOP_FILE_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onTrashDrop = (e: ReactDragEvent<HTMLButtonElement>) => {
    const fileId = e.dataTransfer.getData(DESKTOP_FILE_MIME);
    if (!fileId) return;
    e.preventDefault();
    onDropFileToTrash?.(fileId);
  };

  return (
    <div className="wd-icons" role="listbox" aria-label={label} aria-multiselectable="true">
      {items.map((item, index) => {
        const on = selected.has(item.id);
        const pos = offsets[item.id];
        const style: CSSProperties = {
          "--i": index,
          ...(pos ? { transform: `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)` } : {}),
        } as CSSProperties;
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
            data-single-click={item.singleClick ? "true" : undefined}
            style={style}
            onPointerDown={(e) => startDrag(item, e)}
            onDragOver={item.id === "trash" ? onTrashDragOver : undefined}
            onDrop={item.id === "trash" ? onTrashDrop : undefined}
            onPointerCancel={() => { pointer.current = false; }}
            onClick={(e) => {
              pointer.current = false;
              const decision = resolveDesktopIconClick(item, draggedRef.current, Date.now(), clickStateRef.current);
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
