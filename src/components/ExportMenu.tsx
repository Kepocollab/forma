import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Braces, Copy, Download, FileDown, Link2, Upload } from "lucide-react";
import { emitOpticalWave } from "@/hooks/useOpticalWave";

/** Export targets offered by the compact export menu. */
export type ExportKind = "copy" | "download-markdown" | "download-openui" | "copy-share-link";

export interface ExportMenuProps {
  onExport?: (kind: ExportKind) => void;
  onImportOpenUi?: (rawText: string, filename: string) => void;
}

const EXPORT_ITEMS: ReadonlyArray<{ kind: ExportKind; label: string; Icon: typeof Copy }> = [
  { kind: "copy-share-link", label: "Copy share link", Icon: Link2 },
  { kind: "copy", label: "Copy Markdown", Icon: Copy },
  { kind: "download-markdown", label: "Download .md", Icon: FileDown },
  { kind: "download-openui", label: "Download .openui", Icon: Braces },
];

const GHOST = "forma-press forma-ghost inline-flex h-8 items-center justify-center rounded-full text-[var(--fg-muted)]";
const ROW = "forma-row-hover forma-press relative z-10 flex h-8 w-full cursor-pointer items-center gap-2 rounded-[9px] px-2.5 text-left text-[12px] font-medium text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]";

/** Compact export menu: one gliding highlight pill, smart flip, rim-lit glass. */
export function ExportMenu({ onExport, onImportOpenUi }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [flipUp, setFlipUp] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [highlight, setHighlight] = useState({ y: 0, h: 0 });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const importRef = useRef<HTMLInputElement | null>(null);
  const rowCount = EXPORT_ITEMS.length + (onImportOpenUi ? 1 : 0);
  const importIndex = EXPORT_ITEMS.length;
  const uid = useId().replace(/:/g, "");
  const itemId = (index: number): string => `${uid}-export-option-${index}`;

  async function handleImportFile(file: File): Promise<void> {
    try {
      if (file.size > 180_000) { onImportOpenUi?.("", file.name); return; }
      onImportOpenUi?.(await file.text(), file.name);
    } catch { /* Unreadable file: leave the current workspace untouched. */ }
    finally { if (importRef.current) importRef.current.value = ""; }
  }

  function selectKind(kind: ExportKind): void {
    if (kind === "copy" || kind === "copy-share-link") emitOpticalWave(buttonRef.current, { tone: "positive" });
    setOpen(false); onExport?.(kind); buttonRef.current?.focus();
  }

  function activateIndex(index: number): void {
    if (index < EXPORT_ITEMS.length) { const kind = EXPORT_ITEMS[index]?.kind; if (kind) selectKind(kind); return; }
    setOpen(false); importRef.current?.click();
  }

  // Smart viewport flip, measured on the trigger before the menu paints.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setFlipUp(window.innerHeight - rect.bottom < 220 && rect.top > 220);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const element = itemRefs.current[highlighted];
    if (element) setHighlight({ y: element.offsetTop, h: element.offsetHeight });
  }, [open, highlighted, rowCount]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("pointerdown", onPointerDown); window.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (!open) {
      if (event.key === "ArrowDown") { event.preventDefault(); setHighlighted(0); setOpen(true); }
      else if (event.key === "ArrowUp") { event.preventDefault(); setHighlighted(rowCount - 1); setOpen(true); }
      return;
    }
    if (event.key === "ArrowDown") { event.preventDefault(); setHighlighted((i) => (rowCount === 0 ? 0 : (i + 1) % rowCount)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setHighlighted((i) => (rowCount === 0 ? 0 : (i - 1 + rowCount) % rowCount)); }
    else if (event.key === "Home") { event.preventDefault(); setHighlighted(0); }
    else if (event.key === "End") { event.preventDefault(); setHighlighted(rowCount - 1); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activateIndex(highlighted); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); buttonRef.current?.focus(); }
    else if (event.key === "Tab") setOpen(false);
  };

  const setItemRef = (index: number) => (element: HTMLButtonElement | null) => { itemRefs.current[index] = element; };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { setHighlighted(0); setOpen((value) => !value); }}
        onKeyDown={onTriggerKeyDown}
        aria-label="Export workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-activedescendant={open ? itemId(highlighted) : undefined}
        data-testid="forma-export-button"
        className={`${GHOST} relative gap-1.5 overflow-hidden px-2.5 text-[12px] font-medium ${open ? "bg-[var(--surface-alt)] text-[var(--fg)]" : ""}`}
      >
        <Download size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="hidden md:inline">Export</span>
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Export workspace"
          data-testid="forma-export-menu"
          data-up={flipUp ? "true" : "false"}
          className={`forma-select-menu forma-glass-popover absolute right-0 z-50 w-52 rounded-[14px] border border-[var(--line)] p-1 ${flipUp ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"}`}
        >
          <div className="relative">
            <span aria-hidden="true" className="forma-menu-highlight absolute inset-x-0 top-0" style={{ transform: `translate3d(0, ${highlight.y}px, 0)`, height: `${highlight.h}px` }} />
            {EXPORT_ITEMS.map((item, index) => (
              <button key={item.kind} id={itemId(index)} ref={setItemRef(index)} type="button" role="menuitem" tabIndex={-1} data-highlighted={index === highlighted ? "true" : "false"} onPointerEnter={() => setHighlighted(index)} onClick={() => selectKind(item.kind)} className={ROW}>
                <item.Icon size={13} strokeWidth={1.8} aria-hidden="true" />
                {item.label}
              </button>
            ))}
            {onImportOpenUi ? (
              <>
                <div aria-hidden="true" className="relative z-10 my-1 h-px bg-[var(--line)]" />
                <button id={itemId(importIndex)} ref={setItemRef(importIndex)} type="button" role="menuitem" tabIndex={-1} data-highlighted={importIndex === highlighted ? "true" : "false"} onPointerEnter={() => setHighlighted(importIndex)} onClick={() => activateIndex(importIndex)} className={ROW}>
                  <Upload size={13} strokeWidth={1.8} aria-hidden="true" />
                  Import .openui…
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {onImportOpenUi ? (
        <input ref={importRef} type="file" accept=".openui,.txt" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => { const file = event.currentTarget.files?.[0]; setOpen(false); if (file) void handleImportFile(file); }} />
      ) : null}
    </div>
  );
}
