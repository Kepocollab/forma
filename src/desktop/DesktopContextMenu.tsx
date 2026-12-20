/** Right-click menu on the bare desktop: acrylic sheet that unfolds from the pointer. */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "@/components/studio/Popup";

export interface DesktopMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  run: () => void;
  separated?: boolean;
}

export interface DesktopContextMenuProps {
  at: { x: number; y: number } | null;
  items: readonly DesktopMenuItem[];
  label: string;
  onClose: () => void;
}

const MENU_W = 248;

export function DesktopContextMenu({ at, items, label, onClose }: DesktopContextMenuProps) {
  const present = usePanelPresence(at !== null, 200);
  const [pos, setPos] = useState(at);
  if (at && at !== pos) setPos(at);
  const roving = useRovingHighlight(".wd-menu-item");
  const listRef = roving.containerRef;

  useEffect(() => {
    if (!at) return;
    listRef.current?.querySelector<HTMLButtonElement>(".wd-menu-item")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (!e.isComposing && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } };
    const onDown = (e: PointerEvent) => { if (!(e.target as Element).closest(".wd-menu")) onClose(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [at, onClose, listRef]);

  if (!present || !pos) return null;
  const height = items.length * 36 + 14;
  const left = Math.max(8, Math.min(pos.x, window.innerWidth - MENU_W - 8));
  const top = Math.max(8, Math.min(pos.y, window.innerHeight - 56 - height));
  const style = {
    left,
    top,
    width: MENU_W,
    transformOrigin: `${pos.x - left}px ${pos.y - top}px`,
  } as CSSProperties;

  return (
    <div className="wd-menu" role="menu" aria-label={label} data-closing={at ? "false" : "true"} inert={!at || undefined} style={style}>
      <div
        ref={roving.containerRef}
        className="wd-menu-list forma-roving-host"
        onPointerMove={roving.onPointerMove}
        onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture}
        onBlurCapture={roving.onBlurCapture}
      >
        <RovingPill style={roving.pillStyle} className="wd-menu-pill" />
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className="wd-menu-item"
            data-separated={item.separated ? "true" : "false"}
            onClick={() => { onClose(); item.run(); }}
          >
            <span className="wd-menu-icon" aria-hidden="true">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
