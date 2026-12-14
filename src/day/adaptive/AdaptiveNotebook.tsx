import { Check } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { clock } from "@/day/clock";
import { taskTimeBlocks } from "@/entities/dispatcher";
import type { DispatchResult, EntityAction, EntityGraph, NotebookItem, PaperStyle } from "@/entities/types";
import "@/styles/adaptiveNotebook.css";

export interface AdaptiveNotebookProps {
  graph: EntityGraph;
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onNotify: (message: string, undoable?: boolean) => void;
  onBeginSheetTear: (pageId: string, clientX: number, clientY: number) => void;
  dropHighlighted?: boolean;
  notebookRef?: React.RefObject<HTMLDivElement | null>;
}

const PAPER_ORDER: readonly PaperStyle[] = ["lined", "grid", "dotted", "blank"];
const PAPER_LABELS: Record<"fr" | "en", Record<PaperStyle, string>> = {
  fr: { lined: "Ligné", grid: "Quadrillé", dotted: "Pointillé", blank: "Vierge" },
  en: { lined: "Lined", grid: "Grid", dotted: "Dotted", blank: "Blank" },
};
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const autoSize = (el: HTMLTextAreaElement | null) => { if (el) { el.style.height = "auto"; el.style.height = `${Math.max(1, Math.ceil(el.scrollHeight / 28)) * 28}px`; } };
function mixHex(hex: string, target: string, w: number): string {
  const rgb = (s: string): [number, number, number] => { const c = s.replace("#", "").trim(); return /^[0-9a-f]{6}$/i.test(c) ? [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)] : [158, 150, 137]; };
  const [r1, g1, b1] = rgb(hex), [r2, g2, b2] = rgb(target), ch = (a: number, b: number) => Math.max(0, Math.min(255, Math.round(a + (b - a) * w))).toString(16).padStart(2, "0");
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`;
}
function runPageTurn(paper: HTMLDivElement | null, body: HTMLDivElement | null, nextStyle: PaperStyle): void {
  if (!paper || !body || reducedMotion() || typeof paper.animate !== "function") return;
  paper.querySelectorAll(".notebook-turn-sheen").forEach((el) => el.remove());
  const layer = document.createElement("div"), sheen = document.createElement("div"), ease = "cubic-bezier(0.22, 1, 0.36, 1)";
  layer.className = "notebook-ruling-layer"; layer.setAttribute("data-paper", nextStyle); layer.setAttribute("aria-hidden", "true");
  sheen.className = "notebook-turn-sheen"; sheen.setAttribute("aria-hidden", "true");
  body.prepend(layer); paper.appendChild(sheen);
  const hinge = paper.animate([{ transform: "perspective(1000px) rotateY(-3.5deg)" }, { transform: "perspective(1000px) rotateY(0deg)" }], { duration: 380, easing: ease });
  sheen.animate([{ transform: "translate3d(100%,0,0)", opacity: 0 }, { transform: "translate3d(15%,0,0)", opacity: 0.95, offset: 0.45 }, { transform: "translate3d(-100%,0,0)", opacity: 0 }], { duration: 380, easing: ease, fill: "forwards" });
  layer.animate([{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0 0 0 0%)" }], { duration: 380, easing: ease, fill: "forwards" }).onfinish = () => { layer.remove(); sheen.remove(); hinge.cancel(); };
}
function applyCurl(paper: HTMLDivElement | null, perf: HTMLDivElement | null, crease: HTMLDivElement | null, under: HTMLDivElement | null, p: number, dx: number): void {
  const c = Math.max(0, Math.min(1, p));
  if (perf) { perf.style.opacity = c > 0.02 ? "1" : "0"; perf.style.transform = `scaleY(${Math.min(1, c * 1.45).toFixed(3)})`; }
  if (crease) { crease.style.opacity = (c * 0.92).toFixed(2); crease.style.transform = `translate3d(${(-10 + c * 24).toFixed(1)}%,${(c * 8).toFixed(1)}%,0) rotate(${(-4 + c * 8).toFixed(1)}deg)`; }
  if (under) under.style.opacity = (c * 0.72).toFixed(2);
  if (paper) paper.style.transform = `perspective(1200px) translate3d(${(c * 30 + dx * 0.14).toFixed(1)}px,${(c * 44).toFixed(1)}px,${(c * 22).toFixed(1)}px) rotateX(${(-c * 15).toFixed(2)}deg) rotateY(${(c * 20).toFixed(2)}deg) rotateZ(${(c * 5.8).toFixed(2)}deg)`;
}
function resetCurl(paper: HTMLDivElement | null, perf: HTMLDivElement | null, crease: HTMLDivElement | null, under: HTMLDivElement | null): void {
  if (paper) { paper.style.transform = ""; paper.style.opacity = "1"; }
  if (perf) { perf.style.opacity = "0"; perf.style.transform = "scaleY(0)"; }
  if (crease) { crease.style.opacity = "0"; crease.style.transform = ""; }
  if (under) under.style.opacity = "0";
}
function findFreeSlot(graph: EntityGraph, duration = 30): number {
  const occ = graph.timeBlocks.filter((b) => b.date === graph.visuals.calendar.selectedDate).map((b) => [b.startMin, b.endMin] as const);
  for (let s = 540; s + duration <= 1440; s += 15) if (!occ.some(([a, b]) => s < b && a < s + duration)) return s;
  return 540;
}

export function AdaptiveNotebook({ graph, lang, dispatch, onNotify, onBeginSheetTear, dropHighlighted, notebookRef }: AdaptiveNotebookProps) {
  const nb = graph.visuals.notebook, pages = graph.notebookPages, fr = lang === "fr";
  const activeIdx = Math.max(0, pages.findIndex((p) => p.id === nb.activePageId)), activePage = pages[activeIdx] ?? pages[0]!;
  const stackEdges = pages.map((p, idx) => ({ p, idx })).filter(({ idx }) => idx !== activeIdx).slice(0, 5);
  const wireUid = useId().replace(/:/g, ""), wireColor = nb.spiralColor || "#9E9689";
  const wireHi = mixHex(wireColor, "#FFFFFF", 0.62), wireLo = mixHex(wireColor, "#1C1916", 0.45);
  const shellRef = useRef<HTMLDivElement | null>(null), paperRef = useRef<HTMLDivElement | null>(null), bodyRef = useRef<HTMLDivElement | null>(null);
  const perfRef = useRef<HTMLDivElement | null>(null), creaseRef = useRef<HTMLDivElement | null>(null), underRef = useRef<HTMLDivElement | null>(null);
  const focusRef = useRef<{ id: string; caret?: number } | null>(null);
  const [dragHover, setDragHover] = useState(false), [inkKeys, setInkKeys] = useState<Record<string, boolean>>({});
  const setShell = useCallback((el: HTMLDivElement | null) => { shellRef.current = el; if (notebookRef) notebookRef.current = el; }, [notebookRef]);
  const markInk = useCallback((k: string) => {
    setInkKeys((p) => ({ ...p, [k]: true }));
    window.setTimeout(() => setInkKeys((p) => { const n = { ...p }; delete n[k]; return n; }), 480);
  }, []);

  useLayoutEffect(() => {
    bodyRef.current?.querySelectorAll<HTMLTextAreaElement>(".nb-sec-textarea").forEach(autoSize);
    const req = focusRef.current;
    if (!req) return;
    focusRef.current = null;
    const el = bodyRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-nb-item-id="${req.id}"]`);
    if (el) { el.focus({ preventScroll: true }); if (req.caret !== undefined && "setSelectionRange" in el) el.setSelectionRange(req.caret, req.caret); }
  });
  useEffect(() => { resetCurl(paperRef.current, perfRef.current, creaseRef.current, underRef.current); }, [activePage.id]);
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const onReset = () => { el.removeAttribute("data-tear-pending"); el.removeAttribute("data-tear-released"); resetCurl(paperRef.current, perfRef.current, creaseRef.current, underRef.current); };
    const onTurn = () => runPageTurn(paperRef.current, bodyRef.current, nb.paperStyle);
    el.addEventListener("forma:tear-cancel", onReset); el.addEventListener("forma:tear-commit", onReset); el.addEventListener("forma:page-turn", onTurn);
    return () => { el.removeEventListener("forma:tear-cancel", onReset); el.removeEventListener("forma:tear-commit", onReset); el.removeEventListener("forma:page-turn", onTurn); };
  }, [nb.paperStyle]);

  const upItem = (itemId: string, text: string) => dispatch({ type: "update_notebook_item", pageId: activePage.id, itemId, text });
  const delBtn = (item: NotebookItem, label: string) => <button type="button" className="nb-micro-btn" aria-label={label} onClick={() => removeItem(item)}>×</button>;
  const switchPage = (id: string) => { if (id !== activePage.id) { dispatch({ type: "select_notebook_page", pageId: id }); runPageTurn(paperRef.current, bodyRef.current, nb.paperStyle); } };
  const addNewPage = () => { if (dispatch({ type: "add_notebook_page", title: `Page ${pages.length + 1}`, switchTo: true }).applied) runPageTurn(paperRef.current, bodyRef.current, nb.paperStyle); };
  const addItem = (kind: "section" | "bullet" | "text", text = "", caret?: number) => {
    const id = `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    markInk(id); focusRef.current = { id, caret };
    dispatch({ type: "add_notebook_item", pageId: activePage.id, item: { id, kind, text } });
  };
  const removeItem = (item: NotebookItem) => {
    dispatch({ type: "remove_notebook_item", pageId: activePage.id, itemId: item.id });
    if (item.kind === "note_ref" && item.entityId && !pages.some((p) => p.items.some((it) => it.id !== item.id && it.kind === "note_ref" && it.entityId === item.entityId)))
      dispatch({ type: "update_note", noteId: item.entityId, inNotebook: false });
  };
  const transformItem = (item: NotebookItem, schedule: boolean) => {
    if (!item.text.trim()) return;
    const res = dispatch({ type: "transform_entity", kind: "notebook_item", entityId: item.id, pageId: activePage.id, toKind: "task" });
    if (!res.applied) return;
    if (!schedule) { onNotify(fr ? "Converti en tâche liée." : "Converted to linked task.", true); return; }
    const taskId = res.graph.notebookPages.find((p) => p.id === activePage.id)?.items.find((it) => it.id === item.id)?.entityId;
    if (!taskId) return;
    const startMin = findFreeSlot(res.graph, 30);
    dispatch({ type: "schedule_task", taskId, date: res.graph.visuals.calendar.selectedDate, startMin, endMin: startMin + 30 });
    onNotify(fr ? `Planifié à ${clock(startMin)}.` : `Scheduled at ${clock(startMin)}.`, true);
  };
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const raw = e.dataTransfer.getData("application/x-forma-entity");
    if (!raw) return;
    e.preventDefault(); setDragHover(false);
    try {
      const { kind, id } = JSON.parse(raw) as { kind?: string; id?: string };
      if (!id) return;
      if (kind === "task") {
        const dup = activePage.items.some((it) => it.kind === "task_ref" && it.entityId === id);
        if (dispatch({ type: "link_entity", sourceKind: "task", sourceId: id, targetKind: "notebook", pageId: activePage.id }).applied)
          onNotify(fr ? (dup ? "Tâche déjà sur cette page." : "Tâche liée au carnet.") : (dup ? "Task already on page." : "Task linked to notebook."), !dup);
      } else if (kind === "note") {
        if (dispatch({ type: "link_entity", sourceKind: "note", sourceId: id, targetKind: "notebook", pageId: activePage.id }).applied) { onNotify(fr ? "Note liée au carnet." : "Note linked to notebook.", true); return; }
        if (activePage.items.some((it) => it.kind === "note_ref" && it.entityId === id)) { onNotify(fr ? "Note déjà liée ici." : "Note already linked here."); return; }
        const note = graph.notes.find((n) => n.id === id);
        if (!note) return;
        dispatch({ type: "add_notebook_item", pageId: activePage.id, item: { kind: "note_ref", text: note.title, entityId: note.id } });
        dispatch({ type: "update_note", noteId: note.id, inNotebook: true });
        onNotify(fr ? "Note liée au carnet." : "Note linked to notebook.", true);
      }
    } catch { /* ignore invalid payload */ }
  };
  const startPeel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    let targetP = 0, dispP = 0, lx = sx, ly = sy, dispDx = 0, detached = false, releasing = false, raf = 0;
    const tick = () => {
      if (detached) { raf = 0; return; }
      const snap = reducedMotion();
      dispP = snap ? targetP : dispP + (targetP - dispP) * 0.45;
      dispDx = snap ? (releasing ? 0 : lx - sx) : dispDx + ((releasing ? 0 : lx - sx) - dispDx) * 0.45;
      if (!snap) applyCurl(paperRef.current, perfRef.current, creaseRef.current, underRef.current, dispP, dispDx);
      if (!releasing && dispP >= 0.55) {
        detached = true; raf = 0;
        if (paperRef.current) paperRef.current.style.opacity = "0.08";
        window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp);
        const shell = shellRef.current;
        if (shell) {
          shell.setAttribute("data-tear-pending", "true");
          const onEarlyUp = (ev: PointerEvent) => { if (shell.hasAttribute("data-tear-pending")) shell.setAttribute("data-tear-released", `${ev.clientX},${ev.clientY}`); };
          window.addEventListener("pointerup", onEarlyUp, { once: true }); window.addEventListener("pointercancel", onEarlyUp, { once: true });
        }
        onBeginSheetTear(activePage.id, lx, ly); return;
      }
      if (releasing && dispP <= 0.008) { raf = 0; resetCurl(paperRef.current, perfRef.current, creaseRef.current, underRef.current); return; }
      raf = requestAnimationFrame(tick);
    };
    const ensure = () => { if (!raf && !detached) raf = requestAnimationFrame(tick); };
    const onMove = (ev: PointerEvent) => { lx = ev.clientX; ly = ev.clientY; targetP = Math.min(1, Math.max(0, ly - sy) / 195); ensure(); };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); if (!detached) { releasing = true; targetP = 0; ensure(); } };
    window.addEventListener("pointermove", onMove, { passive: true }); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onUp);
    ensure();
  };

  return (
    <article ref={setShell} data-testid="adaptive-notebook" className={`notebook-shell ${dropHighlighted || dragHover ? "is-drop-target" : ""}`}
      style={{ backgroundColor: nb.coverColor || "#231C17", ["--nb-stack-pad" as string]: `${stackEdges.length * 7}px` }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-forma-entity")) { e.preventDefault(); e.dataTransfer.dropEffect = "link"; setDragHover(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragHover(false); }} onDrop={handleDrop}>
      <div className="notebook-cover-rim" aria-hidden="true" />
      {stackEdges.length > 0 && (
        <div className="notebook-page-stack" aria-label={fr ? "Pages du carnet" : "Notebook pages"}>
          {stackEdges.map(({ p, idx }, slot) => (
            <button key={p.id} type="button" className="nb-stack-edge" style={{ right: `${(stackEdges.length - 1 - slot) * 7}px`, zIndex: stackEdges.length - slot }}
              title={p.title || `Page ${idx + 1}`} aria-label={`${fr ? "Aller à la page" : "Go to page"} ${idx + 1}`} onClick={() => switchPage(p.id)}>
              <span className="nb-stack-edge-num">{idx + 1}</span>
            </button>
          ))}
        </div>
      )}
      <div className="notebook-under-paper" aria-hidden="true"><div className="notebook-under-ruling notebook-ruling-layer" data-paper={nb.paperStyle} /><div ref={underRef} className="tear-under-shadow" /></div>
      <div className="notebook-spine" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => (
          <div key={i} className="twin-wire-unit"><svg className="twin-wire-svg" viewBox="0 0 34 22">
            <defs><linearGradient id={`${wireUid}-${i}`} x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stopColor={wireHi} /><stop offset="32%" stopColor={wireColor} /><stop offset="75%" stopColor={wireLo} /><stop offset="100%" stopColor={wireColor} /></linearGradient></defs>
            <rect className="nb-wire-hole" x="22" y="6" width="8" height="10" rx="2.5" /><rect x="22" y="6" width="8" height="10" rx="2.5" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.7" />
            {[7.2, 11.4].map((y) => (<g key={y}><path d={`M 2.5 ${y + 2.5} C 1.5 ${y - 2.2}, 25.5 ${y - 2.2}, 26.5 ${y + 1.2}`} fill="none" stroke={`url(#${wireUid}-${i})`} strokeWidth="2.7" strokeLinecap="round" /><path d={`M 5 ${y + 0.6} C 8 ${y - 1.3}, 21 ${y - 1.3}, 24.5 ${y + 0.4}`} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.8" strokeLinecap="round" /></g>))}
          </svg></div>
        ))}
      </div>
      <div ref={paperRef} className="notebook-paper" data-paper={nb.paperStyle}>
        <div ref={perfRef} className="tear-perf-line" aria-hidden="true" /><div ref={creaseRef} className="tear-crease" aria-hidden="true" />
        <button type="button" className="tear-corner-zone" title={fr ? "Tirer vers le bas pour arracher cette page" : "Pull down to tear out this page"}
          aria-label={fr ? "Arracher cette page" : "Tear out this page"} onPointerDown={startPeel}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dispatch({ type: "tear_off_page", pageId: activePage.id, saveSheet: true, looseSheet: false }); onNotify(fr ? "Page enregistrée." : "Page saved.", true); } }}><span className="tear-corner-curl" /></button>
        <div className="notebook-head">
          <input className="notebook-title" type="text" value={activePage.title} aria-label={fr ? "Titre de la page" : "Page title"} onChange={(e) => dispatch({ type: "update_notebook_page", pageId: activePage.id, title: e.target.value })} />
          <button type="button" className="notebook-ruling-btn" title={fr ? "Changer la réglure du papier" : "Switch paper ruling"}
            onClick={() => { const next = PAPER_ORDER[(PAPER_ORDER.indexOf(nb.paperStyle) + 1) % PAPER_ORDER.length]!; dispatch({ type: "update_notebook_visuals", paperStyle: next }); runPageTurn(paperRef.current, bodyRef.current, next); }}>{PAPER_LABELS[lang][nb.paperStyle]}</button>
        </div>
        <div ref={bodyRef} className="notebook-sheet-body" onClick={(e) => {
          if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("nb-sheet-content")) return;
          const last = activePage.items[activePage.items.length - 1];
          if (last && (last.kind === "text" || last.kind === "bullet") && !last.text.trim()) bodyRef.current?.querySelector<HTMLElement>(`[data-nb-item-id="${last.id}"]`)?.focus();
          else if (activePage.items.length > 0) addItem("text", "", 0);
        }}>
          <div className="notebook-ruling-layer" data-paper={nb.paperStyle} aria-hidden="true" />
          <div className="nb-sheet-content">
            {activePage.items.length === 0 && <textarea className="nb-sec-textarea" rows={3} value="" placeholder={fr ? "Écrire librement ici…" : "Write freely here…"} aria-label={fr ? "Écrire dans le carnet" : "Write in notebook"} onChange={(e) => addItem("text", e.target.value, e.target.selectionStart ?? e.target.value.length)} />}
            {activePage.items.map((item) => {
              const inkCls = inkKeys[item.id] ? "ink-write" : "";
              if (item.kind === "task_ref") {
                const task = graph.tasks.find((t) => t.id === item.entityId), blocks = task ? taskTimeBlocks(graph, task.id) : [], done = task?.status === "done";
                return (
                  <div key={item.id} className={`nb-item-row nb-task-row ${done ? "is-done" : ""} ${inkCls}`}>
                    <button type="button" role="checkbox" aria-checked={done} className={`nb-check ${done ? "checked" : ""}`} aria-label={done ? (fr ? "Décocher" : "Uncheck") : (fr ? "Cocher" : "Check")} onClick={() => { if (task) dispatch({ type: "toggle_task", taskId: task.id }); }}>{done && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}</button>
                    <input className="nb-line-input" data-nb-item-id={item.id} value={task?.title ?? item.text} aria-label={task?.title ?? item.text} onChange={(e) => (task ? dispatch({ type: "update_task", taskId: task.id, title: e.target.value }) : upItem(item.id, e.target.value))} />
                    {blocks[0] && <span className="nb-badge">{clock(blocks[0].startMin)}</span>}
                    <div className="nb-inline-actions">{delBtn(item, fr ? "Retirer du carnet" : "Unlink from notebook")}</div>
                  </div>
                );
              }
              if (item.kind === "note_ref") {
                const note = graph.notes.find((n) => n.id === item.entityId);
                return (<div key={item.id} className={`nb-item-row ${inkCls}`}><div className="nb-note-chip"><span className="truncate">{note?.title ?? item.text}</span></div><div className="nb-inline-actions">{delBtn(item, fr ? "Retirer du carnet" : "Unlink note")}</div></div>);
              }
              if (item.kind === "section") {
                return (<div key={item.id} className={`nb-item-row ${inkCls}`}><input className="nb-sec-title" data-nb-item-id={item.id} value={item.text} placeholder="Section" onChange={(e) => upItem(item.id, e.target.value)} /><div className="nb-inline-actions">{delBtn(item, fr ? "Supprimer" : "Remove")}</div></div>);
              }
              const isBullet = item.kind === "bullet";
              return (
                <div key={item.id} className={`nb-item-row ${inkCls}`}>
                  {isBullet && <span className="nb-bullet-dot" aria-hidden="true" />}
                  {isBullet ? (
                    <input className="nb-line-input" data-nb-item-id={item.id} value={item.text} placeholder={fr ? "Idée…" : "Idea…"} onChange={(e) => upItem(item.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem("bullet", "", 0); } }} />
                  ) : (
                    <textarea className="nb-sec-textarea" data-nb-item-id={item.id} rows={1} value={item.text} placeholder={fr ? "Écrire librement ici…" : "Write freely here…"} onChange={(e) => { autoSize(e.target); upItem(item.id, e.target.value); }} />
                  )}
                  <div className="nb-inline-actions">
                    {item.text.trim() && (<><button type="button" className="nb-micro-btn" onClick={() => transformItem(item, false)}>{fr ? "→ Tâche" : "→ Task"}</button>
                      <button type="button" className="nb-micro-btn" onClick={() => transformItem(item, true)}>{fr ? "→ Planifier" : "→ Schedule"}</button></>)}
                    {delBtn(item, fr ? "Supprimer" : "Remove")}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="notebook-footer">
          <div className="nb-foot-actions">
            <button type="button" className="nb-mini-btn" onClick={() => addItem("section", fr ? "Nouvelle section" : "New section", 0)}>+ Section</button>
            <button type="button" className="nb-mini-btn" onClick={() => addItem("bullet", "", 0)}>{fr ? "+ Puce" : "+ Bullet"}</button>
          </div>
          <div className="nb-page-nav">
            {activeIdx > 0 && <button type="button" className="nb-mini-btn" aria-label={fr ? "Page précédente" : "Previous page"} onClick={() => switchPage(pages[activeIdx - 1]!.id)}>‹</button>}
            <span className="nb-page-label">{pages.length > 1 ? `Page ${activeIdx + 1}/${pages.length}` : "Page 1"}</span>
            <button type="button" className="nb-mini-btn" aria-label={activeIdx < pages.length - 1 ? (fr ? "Page suivante" : "Next page") : (fr ? "Nouvelle page" : "New page")}
              onClick={() => (activeIdx < pages.length - 1 ? switchPage(pages[activeIdx + 1]!.id) : addNewPage())}>{activeIdx < pages.length - 1 ? "›" : "+"}</button>
          </div>
        </div>
      </div>
    </article>
  );
}
