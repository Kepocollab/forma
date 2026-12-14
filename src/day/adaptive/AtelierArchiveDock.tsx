import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DispatchResult, EntityAction, EntityGraph, LooseSheet, NotebookItem, NotebookPage, PaperStyle } from "@/entities/types";
import "@/styles/adaptiveNotebook.css";
import { clampLooseCoords, LooseSheetsLayer } from "./LooseSheetsLayer";

export interface AtelierArchiveDockProps {
  graph: EntityGraph;
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onNotify: (message: string, undoable?: boolean) => void;
  notebookRef: React.RefObject<HTMLDivElement | null>;
  onNotebookDropHighlight: (active: boolean) => void;
  pendingTear?: { pageId: string; clientX: number; clientY: number } | null;
  onClearPendingTear?: () => void;
}

type DragParams =
  | { source: "notebook"; pageId: string; page: NotebookPage; ruling: PaperStyle; startX: number; startY: number }
  | { source: "saved"; sheetId: string; page: NotebookPage; ruling: PaperStyle; startX: number; startY: number }
  | { source: "loose"; sheetId: string; page: NotebookPage; ruling: PaperStyle; looseEl: HTMLElement; originX: number; originY: number; startX: number; startY: number };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const hitTest = (el: HTMLElement | null, x: number, y: number, pad: number): boolean => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
};
const previewLines = (items: readonly NotebookItem[], g: EntityGraph, emptyLabel: string): string =>
  items.map((it) => {
    const label = it.kind === "task_ref" && it.entityId ? (g.tasks.find((t) => t.id === it.entityId)?.title ?? it.text) : it.text;
    return it.kind === "bullet" || it.kind === "task_ref" ? `• ${label || "…"}` : label;
  }).filter(Boolean).join("\n") || emptyLabel;

function createFloater(page: NotebookPage, ruling: PaperStyle, g: EntityGraph, emptyLabel: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "torn-floating-sheet";
  el.setAttribute("data-paper", ruling || "lined");
  const title = document.createElement("div"), body = document.createElement("div");
  title.className = "torn-mini-title"; title.textContent = page.title || "Page";
  body.className = "torn-mini-line"; body.textContent = previewLines(page.items, g, emptyLabel);
  el.append(title, body);
  return el;
}

function animateInto(node: HTMLElement | null, target: HTMLElement | null, onDone: () => void): void {
  if (!node || !target || reducedMotion() || typeof node.animate !== "function") { onDone(); return; }
  const t = target.getBoundingClientRect(), v = node.getBoundingClientRect();
  const tx = t.left + t.width / 2 - (v.left + v.width / 2), ty = t.top + t.height / 2 - (v.top + v.height / 2);
  const cur = node.style.transform || "";
  node.animate([{ transform: cur, opacity: 1 }, { transform: `${cur} translate3d(${tx}px,${ty}px,0) scale(0.28)`, opacity: 0.1 }],
    { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }).onfinish = onDone;
}

export function AtelierArchiveDock({
  graph, lang, dispatch, onNotify, notebookRef, onNotebookDropHighlight, pendingTear, onClearPendingTear,
}: AtelierArchiveDockProps) {
  const fr = lang === "fr", saved = [...graph.savedSheets].reverse();
  const folderRef = useRef<HTMLButtonElement | null>(null), trashRef = useRef<HTMLDivElement | null>(null), drawerRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null), isDraggingRef = useRef(false), graphRef = useRef(graph);
  graphRef.current = graph;
  const [isDragging, setIsDragging] = useState(false), [hotTarget, setHotTarget] = useState<"folder" | "trash" | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false), [drawerPresent, setDrawerPresent] = useState(false), [drawerShown, setDrawerShown] = useState(false);

  useEffect(() => {
    if (drawerOpen && saved.length > 0) {
      setDrawerPresent(true);
      const id = requestAnimationFrame(() => setDrawerShown(true));
      return () => cancelAnimationFrame(id);
    }
    setDrawerShown(false);
    if (!drawerPresent) return;
    if (reducedMotion()) { setDrawerPresent(false); return; }
    const t = window.setTimeout(() => setDrawerPresent(false), 140);
    return () => window.clearTimeout(t);
  }, [drawerOpen, drawerPresent, saved.length]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onOut = (e: PointerEvent) => { const t = e.target as Node | null; if (!drawerRef.current?.contains(t) && !folderRef.current?.contains(t)) setDrawerOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setDrawerOpen(false); folderRef.current?.focus({ preventScroll: true }); } };
    document.addEventListener("pointerdown", onOut, true); document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("pointerdown", onOut, true); document.removeEventListener("keydown", onKey, true); };
  }, [drawerOpen]);

  const startDrag = useCallback((params: DragParams, released?: { x: number; y: number } | null) => {
    dragCleanupRef.current?.();
    isDraggingRef.current = true; setIsDragging(true); document.body.style.userSelect = "none";
    const floater = params.source !== "loose" ? createFloater(params.page, params.ruling, graphRef.current, fr ? "(Page vierge)" : "(Blank page)") : null;
    if (floater) {
      floater.style.left = `${params.startX}px`; floater.style.top = `${params.startY}px`; floater.style.transform = "scale(0.92) rotate(-3deg)";
      document.body.appendChild(floater);
    } else if (params.source === "loose") {
      params.looseEl.classList.add("is-dragging");
      params.looseEl.style.zIndex = String(graphRef.current.looseSheets.reduce((m, s) => Math.max(m, s.z || 48), 48) + 1);
    }

    let latestX = params.startX, latestY = params.startY, dispX = latestX, dispY = latestY, raf = 0;
    const tick = () => {
      const snap = reducedMotion();
      dispX = snap ? latestX : dispX + (latestX - dispX) * 0.42;
      dispY = snap ? latestY : dispY + (latestY - dispY) * 0.42;
      const dx = dispX - params.startX, dy = dispY - params.startY;
      if (floater) {
        floater.style.left = `${dispX}px`; floater.style.top = `${dispY}px`;
        floater.style.transform = `scale(0.88) rotate(${Math.max(-9, Math.min(9, dx * 0.04)).toFixed(1)}deg)`;
      } else if (params.source === "loose") {
        const pos = clampLooseCoords(params.originX + dx, params.originY + dy, params.looseEl.offsetWidth || 276, params.looseEl.offsetHeight || 240);
        params.looseEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) rotate(${Math.max(-4, Math.min(4, (latestX - dispX) * 0.14)).toFixed(1)}deg)`;
      }
      const overF = hitTest(folderRef.current, latestX, latestY, 34), overT = hitTest(trashRef.current, latestX, latestY, 30);
      const overN = params.source !== "notebook" && !overF && !overT && hitTest(notebookRef.current, latestX, latestY, 8);
      setHotTarget(overF ? "folder" : overT ? "trash" : null);
      onNotebookDropHighlight(overN);
      if (!snap && (Math.abs(latestX - dispX) > 0.3 || Math.abs(latestY - dispY) > 0.3)) raf = requestAnimationFrame(tick); else raf = 0;
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp);
      if (raf) cancelAnimationFrame(raf);
      floater?.remove();
      if (params.source === "loose") params.looseEl.classList.remove("is-dragging");
      setHotTarget(null); setIsDragging(false); isDraggingRef.current = false; onNotebookDropHighlight(false); document.body.style.userSelect = "";
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;

    const finishDrop = (cx: number, cy: number) => {
      const overF = hitTest(folderRef.current, cx, cy, 34), overT = hitTest(trashRef.current, cx, cy, 30);
      const overN = !overF && !overT && hitTest(notebookRef.current, cx, cy, 8), g = graphRef.current;
      const visualNode = floater || (params.source === "loose" ? params.looseEl : null);
      if (params.source === "notebook" && overN) { cleanup(); notebookRef.current?.dispatchEvent(new CustomEvent("forma:tear-cancel")); onClearPendingTear?.(); return; }
      if (overF) {
        if (params.source === "saved") { cleanup(); return; }
        animateInto(visualNode, folderRef.current, () => {
          cleanup();
          if (params.source === "notebook") {
            dispatch({ type: "tear_off_page", pageId: params.pageId, saveSheet: true, looseSheet: false });
            notebookRef.current?.dispatchEvent(new CustomEvent("forma:tear-commit")); onClearPendingTear?.();
          } else {
            const prevId = g.visuals.notebook.activePageId, r1 = dispatch({ type: "drop_sheet_to_notebook", sheetId: params.sheetId, source: "loose" });
            if (r1.applied) { const dId = r1.graph.visuals.notebook.activePageId; dispatch({ type: "tear_off_page", pageId: dId, saveSheet: true, looseSheet: false }); if (prevId !== dId) dispatch({ type: "select_notebook_page", pageId: prevId }); }
          }
          onNotify(fr ? "Note sauvegardée." : "Sheet saved.", true);
        });
        return;
      }
      if (overT) {
        animateInto(visualNode, trashRef.current, () => {
          cleanup();
          if (params.source === "notebook") { dispatch({ type: "tear_off_page", pageId: params.pageId, saveSheet: false, looseSheet: false }); notebookRef.current?.dispatchEvent(new CustomEvent("forma:tear-commit")); onClearPendingTear?.(); }
          else if (params.source === "saved") dispatch({ type: "remove_saved_sheet", sheetId: params.sheetId });
          else dispatch({ type: "remove_loose_sheet", sheetId: params.sheetId });
          onNotify(fr ? "Page jetée." : "Sheet discarded.", true);
        });
        return;
      }
      if (overN && params.source !== "notebook") {
        const src = params.source;
        animateInto(visualNode, notebookRef.current, () => {
          cleanup(); dispatch({ type: "drop_sheet_to_notebook", sheetId: params.sheetId, source: src });
          notebookRef.current?.dispatchEvent(new CustomEvent("forma:page-turn")); onNotify(fr ? "Feuille ajoutée au carnet." : "Sheet added to notebook.", true);
        });
        return;
      }
      const pos = clampLooseCoords(cx - 44, cy - 24);
      if (params.source === "notebook") {
        cleanup(); dispatch({ type: "tear_off_page", pageId: params.pageId, saveSheet: false, looseSheet: true, x: pos.x, y: pos.y });
        notebookRef.current?.dispatchEvent(new CustomEvent("forma:tear-commit")); onClearPendingTear?.();
        onNotify(fr ? "Feuille libre posée sur le bureau." : "Loose sheet pinned to desk.", true);
      } else if (params.source === "saved") {
        cleanup();
        const prevId = g.visuals.notebook.activePageId, r1 = dispatch({ type: "drop_sheet_to_notebook", sheetId: params.sheetId, source: "saved" });
        if (r1.applied) {
          const tId = r1.graph.visuals.notebook.activePageId;
          dispatch({ type: "tear_off_page", pageId: tId, saveSheet: false, looseSheet: true, x: pos.x, y: pos.y });
          dispatch({ type: "remove_saved_sheet", sheetId: params.sheetId });
          if (prevId !== tId) dispatch({ type: "select_notebook_page", pageId: prevId });
        }
        onNotify(fr ? "Feuille posée sur le bureau." : "Sheet pinned to desk.", true);
      } else {
        const np = clampLooseCoords(params.originX + (cx - params.startX), params.originY + (cy - params.startY), params.looseEl.offsetWidth || 276, params.looseEl.offsetHeight || 240);
        params.looseEl.style.transform = `translate3d(${np.x}px, ${np.y}px, 0)`; cleanup();
        if (Math.hypot(cx - params.startX, cy - params.startY) > 3) dispatch({ type: "move_loose_sheet", sheetId: params.sheetId, x: np.x, y: np.y, z: g.looseSheets.reduce((m, s) => Math.max(m, s.z || 48), 48) + 1 });
      }
    };

    const onMove = (ev: PointerEvent) => { latestX = ev.clientX; latestY = ev.clientY; if (!raf) raf = requestAnimationFrame(tick); };
    const onUp = (ev: PointerEvent) => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); if (raf) cancelAnimationFrame(raf); finishDrop(ev.clientX, ev.clientY); };
    if (released) { finishDrop(released.x, released.y); return; }
    window.addEventListener("pointermove", onMove, { passive: true }); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onUp);
  }, [dispatch, fr, notebookRef, onClearPendingTear, onNotebookDropHighlight, onNotify]);

  useLayoutEffect(() => {
    if (!pendingTear || isDraggingRef.current) return;
    const shell = notebookRef.current;
    const relRaw = shell?.getAttribute("data-tear-released");
    shell?.removeAttribute("data-tear-pending"); shell?.removeAttribute("data-tear-released");
    const parts = relRaw ? relRaw.split(",").map(Number) : null;
    const released = parts && parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) ? { x: parts[0]!, y: parts[1]! } : null;
    const page = graphRef.current.notebookPages.find((p) => p.id === pendingTear.pageId);
    if (!page) { onClearPendingTear?.(); return; }
    startDrag({ source: "notebook", pageId: page.id, page, ruling: graphRef.current.visuals.notebook.paperStyle, startX: pendingTear.clientX, startY: pendingTear.clientY }, released);
  }, [pendingTear, notebookRef, onClearPendingTear, startDrag]);

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  const grabSaved = (e: React.PointerEvent<HTMLDivElement>, sheetId: string, page: NotebookPage, ruling: PaperStyle) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY; let grabbed = false;
    const onMove = (ev: PointerEvent) => {
      if (!grabbed && Math.hypot(ev.clientX - sx, ev.clientY - sy) >= 4) {
        grabbed = true; window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp);
        setDrawerOpen(false); startDrag({ source: "saved", sheetId, page, ruling, startX: ev.clientX, startY: ev.clientY });
      }
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); if (!grabbed) onNotify(fr ? "Glisse une feuille sur le bureau, le carnet ou la corbeille." : "Drag a sheet onto the desk, notebook, or trash."); };
    window.addEventListener("pointermove", onMove, { passive: true }); window.addEventListener("pointerup", onUp);
  };

  const fmtDate = (ts: number) => new Intl.DateTimeFormat(fr ? "fr-FR" : "en-US", { month: "short", day: "numeric" }).format(ts);

  return (
    <>
      <LooseSheetsLayer sheets={graph.looseSheets} tasks={graph.tasks} lang={lang} dispatch={dispatch}
        onStartSheetDrag={(sheet: LooseSheet, looseEl, startX, startY) => {
          const pos = clampLooseCoords(sheet.x || 180, sheet.y || 140);
          startDrag({ source: "loose", sheetId: sheet.id, page: sheet.page, ruling: sheet.ruling, looseEl, originX: pos.x, originY: pos.y, startX, startY });
        }} />
      <div className={`archive-dock ${isDragging ? "is-dragging" : ""} ${saved.length > 0 ? "has-items" : ""}`}
        aria-label={fr ? "Corbeille et dossier Notes sauvegardées" : "Trash and Saved notes folio"}>
        <div ref={trashRef} className={`trash-target ${hotTarget === "trash" ? "is-hot" : ""}`} role="region" aria-label={fr ? "Corbeille" : "Trash"}>
          <div className="trash-vessel" aria-hidden="true"><span className="trash-vessel-lid" /><span className="trash-vessel-body"><span className="trash-flute" /><span className="trash-flute" /><span className="trash-flute" /><span className="trash-flute" /></span></div>
          <span className="trash-label">{fr ? "Jeter" : "Trash"}</span>
        </div>
        <button ref={folderRef} type="button" className={`folder-target ${hotTarget === "folder" ? "is-hot" : ""} ${drawerOpen ? "is-open-flap" : ""}`}
          aria-label={fr ? "Ouvrir le dossier Notes sauvegardées" : "Open saved notes folio"} aria-expanded={drawerOpen}
          onClick={(e) => { e.stopPropagation(); if (saved.length > 0) setDrawerOpen((v) => !v); }}>
          <span className="folder-3d">
            <span className="folder-back" />
            <span className="folder-peek-slot">
              {saved.slice(0, 3).map((entry, idx) => (
                <div key={entry.id} className={`folder-peek-sheet fan-${idx}`} data-paper={entry.ruling || "lined"}>
                  <div className="folder-peek-title">{entry.page.title || "Page"}</div>
                  <div className="folder-peek-lines">{previewLines(entry.page.items, graph, fr ? "Note sauvegardée" : "Saved note")}</div>
                </div>
              ))}
            </span>
            <span className="folder-front"><span className="folder-clasp" aria-hidden="true" /><span className="folder-label">Notes</span><span className="folder-count">{saved.length}</span></span>
          </span>
        </button>
      </div>
      {drawerPresent && saved.length > 0 && createPortal(
        <div ref={drawerRef} className={`archive-drawer ${drawerShown ? "is-open" : "is-closing"}`} role="dialog"
          aria-label={fr ? "Notes sauvegardées" : "Saved notes"} onClick={(e) => e.stopPropagation()}>
          <div className="archive-drawer-head"><span>{fr ? `Notes sauvegardées (${saved.length})` : `Saved notes (${saved.length})`}</span><button type="button" className="nb-mini-btn" aria-label={fr ? "Fermer" : "Close"} onClick={() => setDrawerOpen(false)}>×</button></div>
          <div className="archive-drawer-list">
            {saved.map((entry) => (
              <div key={entry.id} className="saved-mini-sheet" data-paper={entry.ruling || "lined"} tabIndex={0}
                title={fr ? "Attraper et glisser sur le bureau, le carnet ou la corbeille" : "Grab and drag onto desk, notebook, or trash"}
                onPointerDown={(e) => grabSaved(e, entry.id, entry.page, entry.ruling)}>
                <div className="saved-mini-head"><span className="saved-mini-title">{entry.page.title || "Page"}</span><span className="saved-mini-date">{fmtDate(entry.savedAt)}</span></div>
                <div className="saved-mini-body">{previewLines(entry.page.items, graph, fr ? "(Page vierge)" : "(Blank page)")}</div>
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
