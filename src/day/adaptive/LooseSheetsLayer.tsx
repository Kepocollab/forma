import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DispatchResult, EntityAction, LooseSheet, NotebookItem, NotebookPage, TaskEntity } from "@/entities/types";
import "@/styles/adaptiveNotebook.css";

export interface LooseSheetsLayerProps {
  sheets: readonly LooseSheet[];
  tasks: readonly TaskEntity[];
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onStartSheetDrag: (sheet: LooseSheet, el: HTMLElement, startX: number, startY: number) => void;
}

export function clampLooseCoords(x: number, y: number, width = 276, height = 240): { x: number; y: number } {
  if (typeof window === "undefined") return { x: Math.round(x), y: Math.round(y) };
  const maxX = Math.max(12, window.innerWidth - width - 12);
  const maxY = Math.max(58, window.innerHeight - height - 24);
  return { x: Math.round(Math.max(12, Math.min(maxX, x))), y: Math.round(Math.max(58, Math.min(maxY, y))) };
}

const autoSize = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(1, Math.ceil(el.scrollHeight / 28)) * 28}px`;
};

export function LooseSheetsLayer({ sheets, tasks, lang, dispatch, onStartSheetDrag }: LooseSheetsLayerProps) {
  const fr = lang === "fr";
  const [drafts, setDrafts] = useState<Record<string, NotebookPage>>({});
  const sheetRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    setDrafts((prev) => {
      const ids = new Set(sheets.map((s) => s.id));
      const next: Record<string, NotebookPage> = {};
      for (const [k, v] of Object.entries(prev)) if (ids.has(k)) next[k] = v;
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [sheets]);

  useLayoutEffect(() => {
    Object.values(sheetRefs.current).forEach((el) => el?.querySelectorAll<HTMLTextAreaElement>(".nb-sec-textarea").forEach(autoSize));
  });

  const maxZ = sheets.reduce((m, s) => Math.max(m, s.z || 48), 48);
  const getPage = (s: LooseSheet): NotebookPage => drafts[s.id] ?? s.page;
  const patchPage = (s: LooseSheet, fn: (p: NotebookPage) => NotebookPage) => setDrafts((prev) => ({ ...prev, [s.id]: fn(prev[s.id] ?? s.page) }));
  const patchItem = (s: LooseSheet, itemId: string, text: string) =>
    patchPage(s, (p) => ({ ...p, items: p.items.map((it) => (it.id === itemId ? { ...it, text } : it)) }));

  const handleHeadPointerDown = (e: React.PointerEvent<HTMLDivElement>, sheet: LooseSheet) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement, titleInp = e.currentTarget.querySelector<HTMLInputElement>(".loose-title-input");
    if (target === titleInp && document.activeElement === titleInp) return;
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startY = e.clientY, node = sheetRefs.current[sheet.id];
    if (!node) return;
    let dragged = false;
    const onMove = (ev: PointerEvent) => {
      if (!dragged && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 4) {
        dragged = true; window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp);
        if (titleInp && document.activeElement === titleInp) titleInp.blur();
        onStartSheetDrag({ ...sheet, page: getPage(sheet) }, node, startX, startY);
      }
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); if (!dragged && target === titleInp) titleInp?.focus(); };
    window.addEventListener("pointermove", onMove, { passive: true }); window.addEventListener("pointerup", onUp);
  };

  return (
    <div className="loose-layer" aria-label={fr ? "Feuilles libres posées sur le bureau" : "Loose sheets on desk"}>
      {sheets.map((sheet) => {
        const page = getPage(sheet), pos = clampLooseCoords(sheet.x || 180, sheet.y || 140);
        return (
          <article key={sheet.id} ref={(el) => { sheetRefs.current[sheet.id] = el; }} className="loose-sheet" data-loose-id={sheet.id}
            style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`, zIndex: Math.max(48, sheet.z || 48) }}
            onPointerDown={() => { if ((sheet.z || 48) < maxZ) dispatch({ type: "move_loose_sheet", sheetId: sheet.id, x: pos.x, y: pos.y, z: maxZ + 1 }); }}>
            <div className="loose-head" title={fr ? "Glisser sur le bureau, le carnet, le dossier ou la corbeille" : "Drag onto desk, notebook, folio, or trash"}
              onPointerDown={(e) => handleHeadPointerDown(e, sheet)}>
              <input className="loose-title-input" type="text" value={page.title} aria-label={fr ? "Titre de la feuille libre" : "Loose sheet title"}
                onChange={(e) => patchPage(sheet, (p) => ({ ...p, title: e.target.value }))} />
              <span className="loose-grip" aria-hidden="true">⋮⋮</span>
            </div>
            <div className="loose-body">
              <div className="loose-ruling" data-paper={sheet.ruling || "lined"} aria-hidden="true" />
              <div className="loose-content">
                {page.items.length === 0 && (
                  <textarea className="nb-sec-textarea" rows={3} value="" placeholder={fr ? "Écrire ici…" : "Write here…"}
                    aria-label={fr ? "Contenu de la feuille libre" : "Loose sheet content"}
                    onChange={(e) => { const item: NotebookItem = { id: `ls-${Date.now().toString(36)}`, kind: "text", text: e.target.value }; patchPage(sheet, (p) => ({ ...p, items: [item] })); }} />
                )}
                {page.items.map((item) => {
                  if (item.kind === "task_ref") {
                    const task = tasks.find((t) => t.id === item.entityId), done = task?.status === "done";
                    return (
                      <div key={item.id} className={`nb-item-row nb-task-row ${done ? "is-done" : ""}`}>
                        <button type="button" className={`nb-check ${done ? "checked" : ""}`} aria-label={done ? (fr ? "Décocher" : "Uncheck") : (fr ? "Cocher" : "Check")}
                          onClick={() => { if (task) dispatch({ type: "toggle_task", taskId: task.id }); }}>{done && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}</button>
                        <input className="nb-line-input" value={task?.title ?? item.text} aria-label={task?.title ?? item.text}
                          onChange={(e) => task ? dispatch({ type: "update_task", taskId: task.id, title: e.target.value }) : patchItem(sheet, item.id, e.target.value)} />
                      </div>
                    );
                  }
                  if (item.kind === "note_ref") {
                    return <div key={item.id} className="nb-item-row"><div className="nb-note-chip"><span className="truncate">{item.text}</span></div></div>;
                  }
                  if (item.kind === "section") {
                    return <div key={item.id} className="nb-item-row"><input className="nb-sec-title" value={item.text} placeholder="Section" onChange={(e) => patchItem(sheet, item.id, e.target.value)} /></div>;
                  }
                  if (item.kind === "bullet") {
                    return <div key={item.id} className="nb-item-row"><span className="nb-bullet-dot" aria-hidden="true" /><input className="nb-line-input" value={item.text} placeholder="…" onChange={(e) => patchItem(sheet, item.id, e.target.value)} /></div>;
                  }
                  return (
                    <div key={item.id} className="nb-item-row">
                      <textarea className="nb-sec-textarea" rows={1} value={item.text} placeholder={fr ? "Écrire ici…" : "Write here…"}
                        onChange={(e) => { autoSize(e.target); patchItem(sheet, item.id, e.target.value); }} />
                    </div>
                  );
                })}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
