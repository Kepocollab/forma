import { ClipboardPaste, FileText, FileUp, Layers, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import type { ContextLang } from "@/context/types";
import { formatRelativeDate, getSourceCopy } from "./contextLabels";
import { PasteExcerptModal, type PasteExcerptModalProps } from "./PasteExcerptModal";

export { PasteExcerptModal };
export type { PasteExcerptModalProps };

export interface MentionWorkspaceItem {
  id: string;
  title: string;
  updatedAt?: number | string;
  revision?: number;
}

export interface SourceAttachButtonProps {
  lang: ContextLang;
  isHome?: boolean;
  disabled?: boolean;
  onAddFiles: (files: FileList) => void;
  onOpenPasteModal: () => void;
  onOpenWorkspaceMention: () => void;
  onTrySampleBrief?: () => void;
}

export function SourceAttachButton({
  lang,
  isHome = false,
  disabled = false,
  onAddFiles,
  onOpenPasteModal,
  onOpenWorkspaceMention,
  onTrySampleBrief,
}: SourceAttachButtonProps) {
  const copy = getSourceCopy(lang);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const syncPos = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const menuW = 224;
      const menuH = isHome && onTrySampleBrief ? 184 : 144;
      const placeAbove = r.top >= menuH + 16 || window.innerHeight - r.bottom < menuH + 16;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - menuW - 8));
      setPos(placeAbove ? { left, bottom: Math.max(8, window.innerHeight - r.top + 8) } : { left, top: Math.min(window.innerHeight - menuH - 8, r.bottom + 8) });
    };
    syncPos();
    window.addEventListener("resize", syncPos);
    window.addEventListener("scroll", syncPos, true);
    return () => {
      window.removeEventListener("resize", syncPos);
      window.removeEventListener("scroll", syncPos, true);
    };
  }, [open, isHome, onTrySampleBrief]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (rootRef.current?.contains(target) || menuRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = idx < 0 ? 0 : (idx + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const files = event.target.files;
    if (files && files.length > 0) onAddFiles(files);
    event.target.value = "";
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <input
        ref={fileRef}
        data-testid="source-file-input"
        type="file"
        accept=".txt,.md,.csv,.pdf,.png,.jpg,.jpeg"
        multiple
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
      />
      <button
        ref={buttonRef}
        type="button"
        data-testid="source-attach-btn"
        aria-label={copy.attachAria}
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="fc-attach-btn forma-press"
      >
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      {open && pos
        ? (() => {
            const menuNode = (
              <div
                ref={menuRef}
                role="menu"
                data-testid="source-attach-menu"
                data-forma-portal="attach-menu"
                className="fc-popover fc-attach-portal forma-glass-popover"
                style={{
                  position: "fixed",
                  zIndex: 88,
                  left: `${pos.left}px`,
                  ...(pos.bottom !== undefined ? { bottom: `${pos.bottom}px` } : { top: `${pos.top ?? 8}px` }),
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="source-attach-file"
                  onClick={() => { setOpen(false); fileRef.current?.click(); }}
                  className="fc-menu-item forma-press"
                >
                  <FileUp size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{copy.addFile}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="source-attach-paste"
                  onClick={() => { setOpen(false); onOpenPasteModal(); }}
                  className="fc-menu-item forma-press"
                >
                  <ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{copy.pasteExcerpt}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="source-attach-workspace"
                  onClick={() => { setOpen(false); onOpenWorkspaceMention(); }}
                  className="fc-menu-item forma-press"
                >
                  <Layers size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{copy.fromWorkspace}</span>
                </button>
                {isHome && onTrySampleBrief ? (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="source-attach-sample"
                    onClick={() => { setOpen(false); onTrySampleBrief(); }}
                    className="fc-menu-item forma-press"
                  >
                    <FileText size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>{copy.trySampleBrief}</span>
                  </button>
                ) : null}
              </div>
            );
            return typeof document !== "undefined" && document.body ? createPortal(menuNode, document.body) : menuNode;
          })()
        : null}
    </div>
  );
}

export interface WorkspaceMentionMenuProps {
  open: boolean;
  lang: ContextLang;
  workspaces: ReadonlyArray<MentionWorkspaceItem>;
  onSelect: (wsId: string) => void;
  onClose: () => void;
}

export function WorkspaceMentionMenu({ open, lang, workspaces, onSelect, onClose }: WorkspaceMentionMenuProps) {
  const copy = getSourceCopy(lang);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) setActiveIndex(0);
  }, [open, workspaces.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (workspaces.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((idx) => (idx + 1) % workspaces.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((idx) => (idx - 1 + workspaces.length) % workspaces.length);
      } else if (event.key === "Enter") {
        const chosen = workspaces[activeIndex];
        if (chosen) { event.preventDefault(); onSelect(chosen.id); }
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, workspaces, activeIndex, onSelect, onClose]);

  if (!open) return null;

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label={copy.workspacesTitle}
      data-testid="workspace-mention-menu"
      data-forma-portal="mention-menu"
      className="fc-popover fc-mention-menu forma-glass-popover"
    >
      <div className="px-2.5 py-1.5 text-[12px] font-medium text-[var(--fg-muted)]">
        {copy.workspacesTitle}
      </div>
      {workspaces.length === 0 ? (
        <p className="px-2.5 py-2 text-[12px] text-[var(--fg-muted)]">{copy.workspacesEmpty}</p>
      ) : (
        workspaces.map((ws, idx) => {
          const dateLabel = formatRelativeDate(ws.updatedAt, lang);
          const meta = [ws.revision !== undefined ? `v${ws.revision}` : "", dateLabel].filter(Boolean).join(" · ");
          return (
            <button
              key={ws.id}
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              data-active={idx === activeIndex}
              data-testid={`workspace-mention-item-${ws.id}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => onSelect(ws.id)}
              className="fc-menu-item fc-mention-row forma-press"
            >
              <Layers size={13} strokeWidth={1.75} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left font-medium text-[var(--fg)]">{ws.title}</span>
              {meta ? <span className="shrink-0 text-[12px] tabular-nums text-[var(--fg-muted)]">{meta}</span> : null}
            </button>
          );
        })
      )}
    </div>
  );
}
